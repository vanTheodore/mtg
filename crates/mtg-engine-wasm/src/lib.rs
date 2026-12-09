//! Raw JSON bridge to the Phase rules engine. No React, no wasm-bindgen glue.
//! The engine remains the sole authority for rules, legality and visibility.
use engine::database::CardDatabase;
use engine::database::combo_table::ComboTable;
use engine::game::deck_loading::{resolve_deck_list, DeckList};
use engine::game::derived_views::derive_filtered_views;
use engine::game::engine::{apply_with_rejection, start_game_with_starting_player};
use engine::game::interaction::{bind_interaction_authority, derive_viewer_interaction, submit_interaction_with_rejection};
use engine::types::interaction::{InteractionSessionId, InteractionSubmission};
use engine::game::visibility::filter_state_for_viewer;
use engine::game::{load_and_hydrate_decks, turn_control};
use engine::types::format::FormatConfig;
use engine::types::game_state::GameState;
use engine::types::identifiers::ObjectId;
use engine::types::player::PlayerId;
use engine::types::{GameAction, ActionResult};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::sync::Arc;

pub const PROTOCOL_VERSION: u32 = 2;

#[cfg(target_arch = "wasm32")]
mod wasm_random {
    // getrandom 0.3's custom backend calls this extern symbol. Game randomness
    // remains GameState's seeded ChaCha20 stream. This host import only supplies
    // OS-equivalent entropy for non-game requests (hash seeds, session ids).
    // Production uses crypto.getRandomValues; there is no deterministic fallback.
    extern "C" { fn mesa_random(dest: *mut u8, len: usize) -> u32; }

    #[no_mangle]
    pub extern "Rust" fn __getrandom_v03_custom(dest: *mut u8, len: usize) -> Result<(), getrandom::Error> {
        let code = unsafe { mesa_random(dest, len) };
        if code == 0 { Ok(()) } else { Err(getrandom::Error::UNSUPPORTED) }
    }
}

struct Session {
    state: GameState,
    seed: u64,
    actions: u64,
    /// UX-TARGETING 1.1 · evidence-only seat override (`e2e-scenarios` builds).
    ///
    /// Phase's viewer is the authorized submitter, so a fixture that stops on
    /// another seat's announcement is always projected for THAT seat. The privacy
    /// regression needs the opposite: the same real window, seen by a seat it
    /// does not belong to. It has to last for the whole session, not one reply —
    /// the app's first preference sync is already a round-trip, and a one-shot pin
    /// would silently turn the viewer into the authorized seat mid-test. Never set
    /// outside the `e2e-scenarios` initializer.
    viewer_override: Option<PlayerId>,
}

#[cfg(target_arch = "wasm32")]
extern "C" {
    fn mesa_now_ms() -> f64;
}

fn now_ms() -> f64 {
    #[cfg(target_arch = "wasm32")]
    unsafe { mesa_now_ms() }
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs_f64() * 1000.0)
            .unwrap_or(0.0)
    }
}

thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

#[derive(Deserialize)]
struct InitRequest {
    #[serde(default)]
    protocol_version: Option<u32>,
    catalog: serde_json::Value,
    decks: DeckList,
    seed: u64,
    #[serde(default)]
    first_player: Option<u8>,
}

#[derive(Deserialize)]
struct ActionRequest {
    actor: u8,
    action: GameAction,
    #[serde(default)]
    expected_revision: Option<u64>,
    /// Phase's opaque, window-bound pass offer, when published by the engine.
    #[serde(default)]
    pass_submission: Option<InteractionSubmission>,
    /// A distinct engine-issued Pass turn offer; never an arbitrary interaction.
    #[serde(default)]
    pass_turn_submission: Option<InteractionSubmission>,
}

#[derive(Serialize)]
struct ErrorReply {
    ok: bool,
    error: String,
}

fn err(msg: impl Into<String>) -> Vec<u8> {
    serde_json::to_vec(&ErrorReply { ok: false, error: msg.into() }).unwrap()
}

#[cfg(feature = "e2e-scenarios")]
#[derive(Deserialize)]
struct ScenarioInitRequest {
    id: String,
    seed: u64,
    state: GameState,
    /// UX-TARGETING 1.1 · evidence-only seat override.
    ///
    /// Phase's own viewer is the authorized submitter (`current_viewer`), so a
    /// fixture that stops on another seat's announcement is always projected for
    /// THAT seat. The privacy regression needs the opposite: the same real
    /// window, seen by a seat it does not belong to. This field pins the seat for
    /// the whole session (see `Session::viewer_override`), and it exists only in
    /// the `e2e-scenarios` build, never on the production ABI.
    #[serde(default)]
    viewer: Option<u8>,
}

// Match the original Phase WASM: every fresh install, including a restored
// test scenario, receives a new opaque interaction namespace. Reusing a saved
// namespace could resurrect an offer from an abandoned game or timeline.
fn bind_fresh_interaction_session(state: &mut GameState) -> Result<(), String> {
    let mut random = [0u8; 16];
    getrandom::fill(&mut random).map_err(|error| format!("interaction entropy: {error}"))?;
    let id = random.iter().map(|byte| format!("{byte:02x}")).collect::<String>();
    bind_interaction_authority(state, InteractionSessionId(format!("mesa-{id}")))
        .map_err(|error| format!("interaction authority: {error:?}"))
}

#[cfg(feature = "e2e-scenarios")]
fn initialize_scenario(input: &[u8]) -> Vec<u8> {
    let mut req: ScenarioInitRequest = match serde_json::from_slice(input) {
        Ok(value) => value,
        Err(error) => return err(format!("scenario payload: {error}")),
    };
    if req.state.players.len() != 2 {
        return err(format!("scenario {} must contain exactly two players", req.id));
    }
    let viewer = match req.viewer {
        Some(seat) if usize::from(seat) < req.state.players.len() => Some(PlayerId(seat)),
        Some(seat) => {
            return err(format!(
                "scenario {}: viewer {seat} is not one of the {} seats",
                req.id,
                req.state.players.len()
            ))
        }
        None => None,
    };
    if let Err(error) = bind_fresh_interaction_session(&mut req.state) { return err(error); }
    let waiting = req.state.waiting_for.clone();
    SESSION.with(|session| {
        *session.borrow_mut() = Some(Session {
            state: req.state,
            seed: req.seed,
            actions: 0,
            viewer_override: viewer,
        });
    });
    snapshot_reply(ActionResult::applied(vec![], waiting), 0.0, 0.0)
}

fn initialize(input: &[u8]) -> Vec<u8> {
    let req: InitRequest = match serde_json::from_slice(input) {
        Ok(v) => v,
        Err(e) => return err(format!("init payload: {e}")),
    };
    if let Some(version) = req.protocol_version {
        if version != PROTOCOL_VERSION { return err(format!("unsupported protocol version {version}; expected {PROTOCOL_VERSION}")); }
    }
    let catalog_text = match serde_json::to_string(&req.catalog) {
        Ok(v) => v,
        Err(e) => return err(format!("catalog encode: {e}")),
    };
    let db = match CardDatabase::from_json_str(&catalog_text) {
        Ok(v) => Arc::new(v),
        Err(e) => return err(format!("catalog load: {e}")),
    };
    let integrity = db.export_integrity_errors();
    if !integrity.is_empty() {
        return err(format!("catalog integrity: {}", integrity.join("; ")));
    }
    let format = FormatConfig::limited();
    let mut state = GameState::new(format, 2, req.seed);
    // CR 903.1: Phase resolves a deck list with a combo table for the Commander
    // bracket estimator. Mesa does not estimate brackets, so the empty table is the
    // honest argument — it is the same default upstream uses when it has none.
    let payload = resolve_deck_list(&db, &ComboTable::default(), &req.decks);
    load_and_hydrate_decks(&mut state, &payload, Some(&db));
    let first = PlayerId(req.first_player.unwrap_or(0));
    let result = start_game_with_starting_player(&mut state, first);
    if let Err(error) = bind_fresh_interaction_session(&mut state) { return err(error); }
    let session = Session { state, seed: req.seed, actions: 0, viewer_override: None };
    SESSION.with(|s| *s.borrow_mut() = Some(session));
    snapshot_reply(result, 0.0, 0.0)
}

fn submit(input: &[u8]) -> Vec<u8> {
    let req: ActionRequest = match serde_json::from_slice(input) {
        Ok(v) => v,
        Err(e) => return err(format!("action payload: {e}")),
    };
    // Drop the mutable borrow before projecting a snapshot; snapshot_reply
    // takes its own immutable borrow of the same thread-local session.
    let outcome = SESSION.with(|s| -> Result<(ActionResult, f64), Vec<u8>> {
        let mut borrow = s.borrow_mut();
        let session = match borrow.as_mut() {
            Some(v) => v,
            None => return Err(err("engine not initialized")),
        };
        if let Some(expected) = req.expected_revision {
            if expected != session.actions {
                return Err(serde_json::to_vec(&serde_json::json!({
                    "ok": false, "rejected": true, "code": "stale_action",
                    "error": "La partida cambió. Vuelve a seleccionar una acción.",
                    "revision": session.actions, "expected_revision": expected
                })).unwrap());
            }
        }
        let started = now_ms();
        let actor = PlayerId(req.actor);
        if req.pass_submission.is_some() && req.pass_turn_submission.is_some() {
            return Err(err("conflicting pass submissions"));
        }
        let applied = if let Some(submission) = req.pass_turn_submission {
            // The current pinned engine predates this field. Reading its
            // serialized projection lets the same bridge reject on that engine
            // and validate the exact candidate offer without accepting any
            // arbitrary interaction or reinterpreting its contents.
            let filtered = filter_state_for_viewer(&session.state, actor);
            let derived = match serde_json::to_value(derive_filtered_views(&session.state, &filtered, Some(actor))) {
                Ok(value) => value,
                Err(_) => return Err(err("cannot serialize derived views")),
            };
            let offered = derived.get("pass_turn_submission");
            let submitted = serde_json::to_value(&submission).ok();
            let action = serde_json::to_value(&req.action).ok();
            let expected_action = serde_json::json!({"type":"SetAutoPass", "data": {"mode": {
                "type":"UntilTurnBoundary", "until":"EndOfCurrentTurn"
            }}});
            if action.as_ref() != Some(&expected_action) || offered.is_none()
                || offered == Some(&serde_json::Value::Null) || offered != submitted.as_ref() {
                return Err(serde_json::to_vec(&serde_json::json!({
                    "ok": false, "rejected": true, "code": "stale_action",
                    "error": "La oferta de pasar turno cambió. Vuelve a elegir.",
                    "revision": session.actions
                })).unwrap());
            }
            submit_interaction_with_rejection(&mut session.state, actor, submission).map(|applied| applied.result)
        } else if let Some(submission) = req.pass_submission {
            // Only the exact pass Phase currently offers to this actor can use
            // this path. An arbitrary interaction response is not a pass.
            let filtered = filter_state_for_viewer(&session.state, actor);
            let offered = derive_filtered_views(&session.state, &filtered, Some(actor)).pass_submission;
            if !matches!(req.action, GameAction::PassPriority) || offered.as_ref() != Some(&submission) {
                return Err(serde_json::to_vec(&serde_json::json!({
                    "ok": false, "rejected": true, "code": "stale_action",
                    "error": "La ventana de prioridad cambió. Vuelve a elegir el pase.",
                    "revision": session.actions
                })).unwrap());
            }
            submit_interaction_with_rejection(&mut session.state, actor, submission).map(|applied| applied.result)
        } else {
            apply_with_rejection(&mut session.state, actor, req.action)
        };
        let result = match applied {
            Ok(r) => r,
            Err(rejection) => {
                return Err(serde_json::to_vec(&serde_json::json!({
                    "ok": false,
                    "rejected": true,
                    "code": serde_json::to_value(rejection.code).unwrap_or(serde_json::json!("invalid_action")),
                    "disposition": serde_json::to_value(rejection.disposition).unwrap_or(serde_json::json!("invalid")),
                    "error": "La acción no es legal en este estado."
                })).unwrap());
            }
        };
        let engine_ms = now_ms() - started;
        session.actions += 1;
        Ok((result, engine_ms))
    });
    match outcome {
        Ok((result, engine_ms)) => snapshot_reply(result, engine_ms, 0.0),
        Err(bytes) => bytes,
    }
}

fn current_viewer(state: &GameState) -> PlayerId {
    turn_control::authorized_submitter(state).unwrap_or(state.priority_player)
}

/// Only the authority and turn-pass presentation fields of Phase's filtered
/// interaction projection are needed here. Never ship its unfiltered state or
/// turn-shortcut records. New fields are absent on the previous engine.
fn project_interaction(state: &GameState, filtered: &GameState, viewer: PlayerId) -> serde_json::Value {
    let interaction = derive_viewer_interaction(state, filtered, viewer);
    let wire = serde_json::to_value(interaction).expect("viewer interaction serializes");
    let mut projected = serde_json::Map::new();
    for key in ["canSubmit", "authorizedSubmitters", "autoPassRecommended", "passTurnResponseTo", "passTurnCancelSeats"] {
        if let Some(value) = wire.get(key) { projected.insert(key.to_string(), value.clone()); }
    }
    serde_json::Value::Object(projected)
}

fn snapshot_reply(result: ActionResult, engine_ms: f64, _serialize_ms: f64) -> Vec<u8> {
    SESSION.with(|s| {
        let borrow = s.borrow();
        let session = borrow.as_ref().expect("session");
        // A pinned seat (evidence builds only) wins over Phase's own answer; with
        // no pin this is exactly `current_viewer`.
        let viewer = session
            .viewer_override
            .unwrap_or_else(|| current_viewer(&session.state));
        let legal_started = now_ms();
        let (actions, spell_costs, by_object) =
            engine::ai_support::legal_actions_for_viewer(&session.state, viewer);
        let auto_pass = engine::ai_support::auto_pass_recommended_for_viewer(&session.state, viewer, &actions);
        let legal_ms = now_ms() - legal_started;
        let projection_started = now_ms();
        let filtered = filter_state_for_viewer(&session.state, viewer);
        let derived = derive_filtered_views(&session.state, &filtered, Some(viewer));
        let interaction = project_interaction(&session.state, &filtered, viewer);
        let state_json = project_state(&filtered);
        let events = engine::game::visibility::filter_events_for_viewer(&result.events, &session.state, viewer);
        let projection_ms = now_ms() - projection_started;
        let serialize_started = now_ms();
        let projection_bytes = serde_json::to_vec(&state_json).map(|b| b.len()).unwrap_or(0)
            + serde_json::to_vec(&derived).map(|b| b.len()).unwrap_or(0)
            + serde_json::to_vec(&interaction).map(|b| b.len()).unwrap_or(0)
            + serde_json::to_vec(&actions).map(|b| b.len()).unwrap_or(0)
            + serde_json::to_vec(&events).map(|b| b.len()).unwrap_or(0);
        let serialize_ms = now_ms() - serialize_started;
        let reply = serde_json::json!({
            "ok": true,
            "protocol_version": PROTOCOL_VERSION,
            "viewer": viewer.0,
            "seed": session.seed,
            "revision": session.actions,
            "actions_applied": session.actions,
            "outcome": outcome_json(&session.state),
            "state": state_json,
            "derived": derived,
            "viewer_interaction": interaction,
            "legal": {
                "actions": actions,
                "spell_costs": spell_costs,
                "by_object": by_object,
            },
            "events": events,
            "auto_pass_recommended": auto_pass,
            "waiting_for": result.waiting_for,
            "metrics": {
                "engine_ms": engine_ms,
                "legal_ms": legal_ms,
                "projection_ms": projection_ms,
                "serialize_ms": serialize_ms,
                "projection_bytes": projection_bytes,
                "objects": filtered.objects.len(),
            }
        });
        serde_json::to_vec(&reply).unwrap()
    })
}

fn outcome_json(state: &GameState) -> serde_json::Value {
    match &state.waiting_for {
        engine::types::game_state::WaitingFor::GameOver { winner } => serde_json::json!({
            "winner": winner.map(|p| p.0), "draw": winner.is_none()
        }),
        _ => serde_json::Value::Null,
    }
}

fn mana_pool_json(pool: &engine::types::mana::ManaPool) -> serde_json::Value {
    use engine::types::mana::ManaType;
    serde_json::json!({
        "total": pool.total(),
        "white": pool.count_color(ManaType::White),
        "blue": pool.count_color(ManaType::Blue),
        "black": pool.count_color(ManaType::Black),
        "red": pool.count_color(ManaType::Red),
        "green": pool.count_color(ManaType::Green),
        "colorless": pool.count_color(ManaType::Colorless),
    })
}

pub fn project_state(state: &GameState) -> serde_json::Value {
    let players: Vec<serde_json::Value> = state.players.iter().map(|p| {
        serde_json::json!({
            "id": p.id,
            "life": p.life,
            "mana_pool": mana_pool_json(&p.mana_pool),
            "hand": p.hand,
            "library_count": p.library.len(),
            // `state` is the viewer-filtered clone. Phase canonicalizes hidden
            // slots before returning it, while retaining legitimately revealed
            // positions; never serialize this field from the authoritative game.
            "library": p.library,
            "graveyard": p.graveyard,
            "exile": state.exile.iter().filter(|id| state.objects.get(id).map(|o| o.owner == p.id).unwrap_or(false)).copied().collect::<Vec<_>>(),
            "is_eliminated": p.is_eliminated,
            "poison_counters": p.poison_counters,
            "energy": p.energy,
            "lands_played_this_turn": p.lands_played_this_turn,
            // The companion has already been revealed; the caller passes
            // Phase's viewer-filtered state. Send presentation identity only,
            // not the card definition or any pre-reveal companion offers.
            "companion": p.companion.as_ref().map(|c| serde_json::json!({
                "card": { "card": { "name": c.card.card.name, "scryfall_oracle_id": c.card.card.scryfall_oracle_id }, "count": c.card.count },
                "used": c.used,
                "printing": c.printing,
            })),
        })
    }).collect();
    serde_json::json!({
        "turn_number": state.turn_number,
        "active_player": state.active_player,
        "priority_player": state.priority_player,
        "phase": state.phase,
        "waiting_for": state.waiting_for,
        "players": players,
        // `project_state` is called only with `filter_state_for_viewer` output.
        // Phase retains this map for the authorized viewer, so the UI can show
        // and cancel that seat's own turn-boundary / stack auto-pass session
        // without learning another seat's automation preference.
        "auto_pass": state.auto_pass,
        "phase_stops": state.phase_stops,
        "priority_passing_modes": state.priority_passing_modes,
        "priority_passing_interrupted": state.priority_passing_interrupted,
        "ring_bearer": state.ring_bearer,
        "battlefield": state.battlefield,
        "stack": state.stack,
        "exile": state.exile,
        "objects": state.objects,
        "combat": state.combat,
    })
}

/// Native entry point for the parity harness; identical to the WASM ABI path.
pub fn request_bytes(op: u32, input: &[u8]) -> Vec<u8> { dispatch(op, input) }

fn dispatch(op: u32, input: &[u8]) -> Vec<u8> {
    match op {
        1 => initialize(input),
        2 => submit(input),
        3 => SESSION.with(|s| {
            if s.borrow().is_none() { return err("engine not initialized"); }
            let waiting = s.borrow().as_ref().unwrap().state.waiting_for.clone();
            snapshot_reply(ActionResult::applied(vec![], waiting), 0.0, 0.0)
        }),
        4 => {
            let viewer: u8 = match serde_json::from_slice(input) { Ok(v) => v, Err(e) => return err(format!("viewer: {e}")) };
            SESSION.with(|s| {
                let borrow = s.borrow();
                let session = match borrow.as_ref() { Some(v) => v, None => return err("engine not initialized") };
                let filtered = filter_state_for_viewer(&session.state, PlayerId(viewer));
                let derived = derive_filtered_views(&session.state, &filtered, Some(PlayerId(viewer)));
                let (actions, spell_costs, by_object) = engine::ai_support::legal_actions_for_viewer(&session.state, PlayerId(viewer));
                let auto_pass = engine::ai_support::auto_pass_recommended_for_viewer(&session.state, PlayerId(viewer), &actions);
                serde_json::to_vec(&serde_json::json!({
                    "auto_pass_recommended": auto_pass,
                    "ok": true, "protocol_version": PROTOCOL_VERSION, "viewer": viewer,
                    "revision": session.actions, "actions_applied": session.actions, "seed": session.seed,
                    "outcome": outcome_json(&session.state), "state": project_state(&filtered), "derived": derived,
                    "viewer_interaction": project_interaction(&session.state, &filtered, PlayerId(viewer)),
                    "legal": {"actions": actions, "spell_costs": spell_costs, "by_object": by_object},
                    "metrics": {"objects": filtered.objects.len()}
                })).unwrap()
            })
        }
        #[cfg(feature = "e2e-scenarios")]
        5 => initialize_scenario(input),
        _ => err("unknown operation"),
    }
}

/// Allocate a writable buffer for the host. The host must free it with mtg_free
/// using the same length. Uses an exact-size global-allocator layout so the
/// deallocation layout always matches (Vec capacity is not part of the ABI).
#[no_mangle]
pub extern "C" fn mtg_alloc(len: usize) -> *mut u8 {
    if len == 0 { return std::ptr::null_mut(); }
    unsafe { std::alloc::alloc(std::alloc::Layout::from_size_align(len, 1).unwrap()) }
}

/// Free a buffer previously returned by mtg_alloc or mtg_request.
#[no_mangle]
pub extern "C" fn mtg_free(ptr: *mut u8, len: usize) {
    if !ptr.is_null() && len > 0 {
        unsafe { std::alloc::dealloc(ptr, std::alloc::Layout::from_size_align(len, 1).unwrap()); }
    }
}

/// Request/response ABI. Returns (ptr << 32) | len. Host reads UTF-8 JSON and
/// frees the response with mtg_free. All calls are serialized by the Worker.
#[no_mangle]
pub extern "C" fn mtg_request(op: u32, ptr: *const u8, len: usize) -> u64 {
    let input = unsafe { std::slice::from_raw_parts(ptr, len) };
    let out = dispatch(op, input);
    let out_len = out.len();
    let out_ptr = mtg_alloc(out_len);
    if out_ptr.is_null() { return 0; }
    unsafe { std::ptr::copy_nonoverlapping(out.as_ptr(), out_ptr, out_len); }
    (out_ptr as u64) << 32 | out_len as u64
}

/// Catalog export helper shared by the native catalog binary and tests.
pub fn export_catalog(db: &CardDatabase, names: &std::collections::BTreeSet<String>) -> String {
    db.export_subset_json(names)
}

/// Stable object identity helper for UI keyed lists.
pub fn object_key(id: ObjectId) -> u64 { id.0 }

#[cfg(test)]
mod projection_tests {
    use super::*;
    use engine::game::deck_loading::DeckEntry;
    use engine::types::card::CardFace;
    use engine::types::display_only::DisplayOnly;
    use engine::types::player::CompanionInfo;

    #[test]
    fn library_projection_preserves_only_phase_viewer_filtered_order_and_faces() {
        use engine::game::create_object;
        use engine::types::identifiers::CardId;
        use engine::types::zones::Zone;

        let mut state = GameState::new_two_player(7);
        let shown = create_object(&mut state, CardId(1), PlayerId(0), "Revealed Top".into(), Zone::Library);
        let lower = create_object(&mut state, CardId(2), PlayerId(0), "Secret Lower".into(), Zone::Library);
        let higher = create_object(&mut state, CardId(3), PlayerId(0), "Secret Higher".into(), Zone::Library);
        state.players[0].library.clear();
        state.players[0].library.push_back(shown);
        state.players[0].library.push_back(higher);
        state.players[0].library.push_back(lower);
        state.revealed_cards.insert(shown);
        for viewer in [PlayerId(0), PlayerId(1)] {
            let filtered = filter_state_for_viewer(&state, viewer);
            let wire = project_state(&filtered);
            assert_eq!(wire["players"][0]["library"], serde_json::json!([shown, lower, higher]));
            assert_eq!(wire["players"][0]["library_count"], 3);
            assert_eq!(wire["objects"][shown.0.to_string()]["name"], "Revealed Top");
            assert_eq!(wire["objects"][shown.0.to_string()]["display_visible_to_viewer"], true);
            for id in [lower, higher] {
                let obj = &wire["objects"][id.0.to_string()];
                assert_eq!(obj["name"], "Hidden Card");
                // Phase omits false on the wire (`skip_serializing_if`), but
                // the filtered object must still explicitly deny visibility.
                assert!(!filtered.objects[&id].display_visible_to_viewer);
                assert!(obj.get("display_visible_to_viewer").is_none());
                assert!(!obj.to_string().contains("Secret"));
            }
        }
    }

    #[test]
    fn revealed_companion_projection_is_small_and_does_not_fabricate_an_object() {
        let mut state = GameState::new(FormatConfig::limited(), 2, 42);
        assert!(project_state(&filter_state_for_viewer(&state, PlayerId(0)))["players"][0]["companion"].is_null());
        // Phase only installs player.companion after the reveal. This is a
        // projection fixture, not evidence that the reveal action was played.
        state.players[0].companion = Some(CompanionInfo {
            card: DeckEntry { card: CardFace { name: "Revealed companion".into(),
                oracle_text: Some("private test definition must not be projected".into()),
                scryfall_oracle_id: Some("oracle-id".into()), ..Default::default() }, count: 1 },
            used: false,
            printing: DisplayOnly::default(),
        });
        for viewer in [PlayerId(0), PlayerId(1)] {
            let projected = project_state(&filter_state_for_viewer(&state, viewer));
            let companion = &projected["players"][0]["companion"];
            assert_eq!(companion["card"]["card"]["name"], "Revealed companion");
            assert_eq!(companion["card"]["card"]["scryfall_oracle_id"], "oracle-id");
            assert_eq!(companion["used"], false);
            assert!(companion["card"]["card"].get("oracle_text").is_none());
            assert!(projected["objects"].as_object().unwrap().is_empty());
        }
        state.players[0].companion.as_mut().unwrap().used = true;
        assert_eq!(project_state(&filter_state_for_viewer(&state, PlayerId(0)))["players"][0]["companion"]["used"], true);
    }
}
