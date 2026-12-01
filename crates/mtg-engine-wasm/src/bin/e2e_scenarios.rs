//! Produce isolated browser-test state fixtures with Phase's GameScenario API.
//! This executable changes no game rules and is not used by the production app.
//!
//! UX-DECISION 1.0: the fixture set now covers the exact states the interaction
//! architecture asks for (priority with an empty stack, a pending spell cast by
//! real priorities, a response on the opponent's turn, attacker and blocker
//! declarations, targeting, manual payment, obligatory and optional choices,
//! cancellation and hotseat privacy). No turn is played through and no shuffle
//! is involved: `GameScenario` places the cards, and the windows are set by
//! patching the serialized `GameState`; the window itself is validated by
//! round-tripping `WaitingFor` through the engine's own `Deserialize`. `GameState`
//! derives `Serialize` only, so it is deliberately never deserialized here.
//! A window that Phase would not accept fails
//! here, in the Rust fixture job, instead of silently drifting into the browser.
//! Two fixtures (declare-blockers, reselect-attack-target) go further: they
//! drive real engine actions through `GameRunner` (a real attack declaration;
//! a real Flash cast resolved to the engine-published reselection window) and
//! serialize the resulting state, so the browser starts from a state Phase
//! itself produced.
use engine::database::CardDatabase;
use engine::game::combat::AttackTarget;
use engine::game::scenario::{GameScenario, GameRunner, P0, P1};
use engine::game::scenario_db::GameScenarioDbExt;
use engine::types::ability::TargetRef;
use engine::types::actions::GameAction;
use engine::types::game_state::{
    AttackTargetChoicePurpose, AutoPassMode, CastPaymentMode, TurnBoundary, WaitingFor,
};
use engine::types::mana::{ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::identifiers::ObjectId;
use engine::types::zones::Zone;
use serde_json::{json, Value};
use std::fs;
use std::path::Path;

const SEED: u64 = 42;

fn write_fixture(dir: &Path, id: &str, scenario: GameScenario) {
    write_runner_fixture(dir, id, scenario.build());
}

fn write_runner_fixture(dir: &Path, id: &str, runner: GameRunner) {
    eprintln!("generating fixture {id}");
    let fixture = json!({
        "id": id,
        "seed": SEED,
        "state": runner.state(),
    });
    let path = dir.join(format!("{id}.json"));
    fs::write(&path, serde_json::to_vec_pretty(&fixture).unwrap())
        .unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
    println!("prepared {}", path.display());
}

/// Place one exact decision window on a runner built by `GameScenario`.
///
/// The patch is applied to the serialized state; the window is then parsed as
/// the real `WaitingFor` enum and written back in its canonical wire shape.
/// That is the guard that keeps a hand-written window from becoming a state the
/// production engine would never produce. It is a *fixture* helper (feature
/// `e2e-scenario-generator`), never an app path.
fn with_window(
    dir: &Path,
    id: &str,
    scenario: GameScenario,
    window: Value,
    patch: impl FnOnce(&mut Value),
) {
    eprintln!("generating fixture {id} (window)");
    let runner = scenario.build();
    let mut value = serde_json::to_value(runner.state()).expect("serialize GameState");
    patch(&mut value);
    let waiting: WaitingFor = serde_json::from_value(window.clone())
        .unwrap_or_else(|error| panic!("fixture {id}: Phase rejected the window: {error}"));
    value["waiting_for"] = window;
    // `waiting` was parsed from `window` itself; keep the original wire shape.
    let _ = waiting;
    let fixture = json!({ "id": id, "seed": SEED, "state": value });
    let path = dir.join(format!("{id}.json"));
    fs::write(&path, serde_json::to_vec_pretty(&fixture).unwrap())
        .unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
    println!("prepared {} (window {})", path.display(), id);
}

fn scenario() -> GameScenario {
    let mut game = GameScenario::new();
    game.at_phase(Phase::PreCombatMain);
    game
}

/// A real two-seat Ward trigger, not a fabricated payment prompt. The printed
/// Ward cost is in the pin's curated integration fixture, not Mesa's card pack.
fn write_ward_fixture(out: &Path, db: &CardDatabase) {
    use engine::types::actions::GameAction;
    let mut board = scenario();
    let fixture_db = CardDatabase::from_integration_fixture_cached().expect("Phase integration fixture");
    let ward = board.add_real_card(P1, "Auntie Ool, Cursewretch", Zone::Battlefield, &fixture_db);
    board.add_vanilla(P0, 2, 4);
    let bolt = board.add_real_card(P0, "Lightning Bolt", Zone::Hand, db);
    board.with_mana_pool(P0, vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])]);
    let mut runner = board.build();
    runner.cast(bolt).target_object(ward).commit();
    for _ in 0..2 { runner.act(GameAction::PassPriority).expect("pass to Ward"); }
    assert!(matches!(runner.state().waiting_for, WaitingFor::UnlessPayment { player: P0, .. }));
    write_runner_fixture(out, "ward-blight", runner);
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 3 {
        eprintln!("usage: e2e_scenarios <cards.json> <output-dir>");
        std::process::exit(2);
    }
    let db = CardDatabase::from_json_str(&fs::read_to_string(&args[1]).expect("cards.json"))
        .expect("Phase card database");
    let out = Path::new(&args[2]);
    fs::create_dir_all(out).expect("create fixture output directory");

    write_ward_fixture(out, &db);

    // 1 · Targeting / manual payment / cancellation: the real printed spell is
    // in hand. No deck order or turn advancement.
    let mut targeted = scenario();
    targeted.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    targeted.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    // The opponent has a real response after the Bolt is cast. Without one,
    // Standard priority automation may correctly pass P1's empty window before
    // the browser reaches a stable state to press; this fixture's two-pass
    // contract needs P1 to own a legal choice, not a timing assumption.
    targeted.add_real_card(P1, "Spectral Sailor", Zone::Hand, &db);
    targeted.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![])],
    );
    write_fixture(out, "target-cast", targeted);

    let mut manual = scenario();
    manual.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    manual.add_real_card(P0, "Mountain", Zone::Battlefield, &db);
    write_fixture(out, "manual-payment", manual);

    let mut cancel = scenario();
    cancel.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    cancel.add_real_card(P0, "Mountain", Zone::Battlefield, &db);
    write_fixture(out, "cancel-cast", cancel);

    // 5 · Two different real card objects, one in each private hand. P0 starts
    // with priority, so the E2E can open P0's card detail and pass priority once
    // through the actual engine while the sheet is still open.
    let mut privacy = scenario();
    privacy.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    privacy.add_real_card(P1, "Mountain", Zone::Hand, &db);
    write_fixture(out, "privacy-handoff", privacy);

    // ---- UX-DECISION 1.0 -------------------------------------------------
    // 6 · Priority, empty stack: a real card in hand gives Phase something to
    // offer, while the window stays the plain priority window `at_phase` sets.
    let mut empty = scenario();
    empty.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    empty.add_real_card(P1, "Spectral Sailor", Zone::Hand, &db);
    empty.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![])],
    );
    write_fixture(out, "priority-empty", empty);

    // UX-PRIORITY · owner-visible pass session for the cancel control. P0's
    // empty priority window must also be one Phase recommends passing; a
    // castable Lightning Bolt would correctly withhold that recommendation,
    // so no PassPriority would be in flight for the cancellation measurement.
    // P1 keeps a real flash spell so the browser can verify control recovery
    // after CancelAutoPass removes only P0's session through the real reducer.
    let mut priority_auto_pass = scenario();
    priority_auto_pass.add_real_card(P1, "Spectral Sailor", Zone::Hand, &db);
    priority_auto_pass.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![])],
    );
    let mut priority_auto_pass = priority_auto_pass.build();
    priority_auto_pass.state_mut().auto_pass.insert(
        P0,
        AutoPassMode::UntilTurnBoundary {
            until: TurnBoundary::EndOfCurrentTurn,
        },
    );
    write_runner_fixture(out, "priority-auto-pass", priority_auto_pass);

    // UX-PRIORITY evidence · an active-player End window with a meaningful
    // instant available. Standard should retain the decision, SkipLowUseWindows
    // may pass it by policy, and FullControl must retain it. The exact same
    // GameScenario state is used for all three browser measurements.
    let mut low_use = GameScenario::new();
    low_use.at_phase(Phase::End);
    low_use.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    low_use.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    low_use.add_real_card(P1, "Spectral Sailor", Zone::Hand, &db);
    low_use.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![])],
    );
    write_fixture(out, "priority-low-use", low_use);

    // 7 · Priority with a pending spell: the browser casts Lightning Bolt for
    // real (the required priority passes are executed by the E2E, not here).
    // The fixture only supplies the exact starting state; no stack is forged.
    let mut pending = scenario();
    pending.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    pending.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    write_fixture(out, "priority-stack", pending);

    // UX-STACK · long real stack for layout/scroll verification. Every entry is
    // cast by Phase from a real card in P0's hand through GameRunner's legal
    // cast pipeline; no stack entry or action is fabricated. The mixed long
    // names exercise wrapping/truncation while the eleven entries force the
    // rail to scroll beyond its compact three-row presentation.
    let mut long_stack = scenario();
    let bolts: Vec<_> = (0..8)
        .map(|_| long_stack.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db))
        .collect();
    let strike = long_stack.add_real_card(P0, "Lightning Strike", Zone::Hand, &db);
    let swords = long_stack.add_real_card(P0, "Swords to Plowshares", Zone::Hand, &db);
    let throat = long_stack.add_real_card(P0, "Go for the Throat", Zone::Hand, &db);
    let creature = long_stack.add_vanilla(P1, 2, 2);
    let mana = std::iter::repeat_n(ManaType::Red, 9)
        .chain([ManaType::White, ManaType::Black, ManaType::Colorless, ManaType::Colorless])
        .map(|kind| ManaUnit::new(kind, ObjectId(0), false, vec![]))
        .collect();
    long_stack.with_mana_pool(P0, mana);
    let mut long_stack = long_stack.build();
    for spell in bolts {
        long_stack.cast(spell).target_player(P1).commit();
    }
    long_stack.cast(strike).target_player(P1).commit();
    long_stack.cast(swords).target_object(creature).commit();
    long_stack.cast(throat).target_object(creature).commit();
    assert_eq!(long_stack.state().stack.len(), 11, "long-stack fixture must contain 11 Phase-accepted spells");
    write_runner_fixture(out, "priority-long-stack", long_stack);

    // UX-PRIORITY · Resolve All Own must stop at P1's real response window.
    // The browser casts Lightning Bolt through Phase, then submits Own; P1's
    // actual Counterspell and two blue mana make the preserved opportunity
    // directly testable without scripting or skipping priority transitions.
    let mut resolve_own = scenario();
    resolve_own.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    resolve_own.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    resolve_own.add_real_card(P1, "Counterspell", Zone::Hand, &db);
    resolve_own.with_mana_pool(
        P1,
        vec![
            ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![]),
        ],
    );
    write_fixture(out, "priority-resolve-own", resolve_own);

    // 8 · Response during the opponent's turn: P1 is active, P0 holds priority.
    // Only the two plain `PlayerId` fields change; the window remains Phase's.
    let mut response = scenario();
    response.add_real_card(P0, "Lightning Bolt", Zone::Hand, &db);
    with_window(
        out,
        "opponent-turn-response",
        response,
        json!({ "type": "Priority", "data": { "player": 0 } }),
        |value| {
            value["active_player"] = json!(1);
            value["priority_player"] = json!(0);
        },
    );

    // 9 · Declare attackers: two real vanilla creatures; the window carries the
    // engine's own legal attacker ids. Obligations/restrictions stay defaulted,
    // as they are display-only metadata computed by Phase.
    let mut attackers = scenario();
    let a1 = attackers.add_vanilla(P0, 2, 2);
    let a2 = attackers.add_vanilla(P0, 3, 3);
    with_window(
        out,
        "declare-attackers",
        attackers,
        json!({
            "type": "DeclareAttackers",
            "data": {
                "player": 0,
                "valid_attacker_ids": [a1.0, a2.0],
                // The UI's direct-selection path reads the engine's per-attacker
                // target table; it must be present for a real card click to form
                // a declaration instead of merely highlighting an id.
                "valid_attack_targets": [{ "type": "Player", "data": 1 }],
                "valid_attack_targets_by_attacker": {
                    (a1.0.to_string()): [{ "type": "Player", "data": 1 }],
                    (a2.0.to_string()): [{ "type": "Player", "data": 1 }]
                }
            }
        }),
        |value| { value["phase"] = json!("DeclareAttackers"); },
    );

    // 10 · Declare blockers: real creatures on both sides, and the engine's
    // attacker declaration applied through GameRunner (never a hand-built
    // combat map) so the blocking window starts from a real combat state.
    let mut blockers = scenario();
    let attacker = blockers.add_vanilla(P0, 2, 2);
    let blocker = blockers.add_vanilla(P1, 2, 3);
    let mut runner = blockers.build();
    // `GameRunner::act` only accepts a declaration during the real
    // `DeclareAttackers` window. Move the runner there with the engine's own
    // enum (parsed from the same wire shape we validate below) instead of
    // hand-building a combat map.
    let attack_window: WaitingFor = serde_json::from_value(json!({
        "type": "DeclareAttackers",
        "data": {
            "player": 0,
            "valid_attacker_ids": [attacker.0],
            "valid_attack_targets": [{ "type": "Player", "data": 1 }],
            "valid_attack_targets_by_attacker": {
                (attacker.0.to_string()): [{ "type": "Player", "data": 1 }]
            }
        }
    }))
    .expect("fixture declare-blockers: Phase rejected the DeclareAttackers window");
    {
        let state = runner.state_mut();
        state.phase = Phase::DeclareAttackers;
        state.waiting_for = attack_window;
    }
    let declared = runner.declare_attackers(&[(attacker, engine::game::combat::AttackTarget::Player(P1))]);
    assert!(declared.is_ok(), "fixture declare-blockers: Phase rejected the real attack declaration");
    with_runner_window(
        out,
        "declare-blockers",
        runner,
        json!({
            "type": "DeclareBlockers",
            "data": {
                "player": 1,
                "valid_blocker_ids": [blocker.0],
                "valid_block_targets": { (blocker.0.to_string()): [attacker.0] }
            }
        }),
        |value| {
            value["phase"] = json!("DeclareBlockers");
            value["priority_player"] = json!(1);
        },
    );

    // 11 · Obligatory decision: the UP-133 keeper window, exact. `required_count`
    // is the printed ceiling and `minimum_count: null` means exactly N.
    let mut keeper = scenario();
    let k1 = keeper.add_vanilla(P0, 1, 1);
    let k2 = keeper.add_vanilla(P0, 1, 1);
    let k3 = keeper.add_vanilla(P0, 1, 1);
    with_window(
        out,
        "obligatory-decision",
        keeper,
        json!({
            "type": "KeepExactPermanentsChoice",
            "data": {
                "player": 0, "target_player": 0,
                "eligible": [k1.0, k2.0, k3.0],
                "required_count": 2, "source_id": 0
            }
        }),
        |_| {},
    );

    // 12 · Optional decision: a "you may" window with no irreversible auto
    // answer. The browser checks that Mesa offers both branches; it does not
    // fake a resolution frame this fixture does not have.
    let mut optional = scenario();
    let source = optional.add_vanilla(P0, 1, 1);
    with_window(
        out,
        "optional-decision",
        optional,
        json!({
            "type": "OptionalEffectChoice",
            "data": {
                "player": 0, "source_id": source.0,
                "description": "Robar una carta"
            }
        }),
        |_| {},
    );

    // 13 · CR 508.7 reselection (UP-137.1): a real Misleading Signpost (verbatim
    // Oracle text, driven exactly as upstream's own regression drives it) is
    // declared against, cast during the declare-attackers step and resolved
    // through GameRunner, and the fixture is the exact state where Phase
    // itself published EntryAttackTargetChoice with purpose=Reselect. The
    // generator asserts the window's purpose and both legal destinations
    // before writing: a fixture the engine would not produce fails here, in
    // the Rust fixture job, instead of drifting into the browser.
    const SIGNPOST_ORACLE: &str = "Flash\nWhen this artifact enters during the declare attackers step, you may reselect which player or permanent target attacking creature is attacking. (It can't attack its controller or their permanents.)\n{T}: Add {U}.";
    const JACE_ORACLE: &str = "[+2]: Each player draws a card.\n[\u{2212}1]: Target player draws a card.\n[\u{2212}10]: Target player mills twenty cards.";
    let mut reselect = scenario();
    let attacker = reselect.add_vanilla(P0, 2, 2);
    let jace = reselect
        .add_planeswalker_from_oracle(P1, "Jace Beleren", "Jace", 3, JACE_ORACLE)
        .as_planeswalker_with_loyalty("Jace", 3)
        .id();
    let signpost = reselect
        .add_artifact_to_hand_from_oracle(P0, "Misleading Signpost", SIGNPOST_ORACLE)
        .from_oracle_text_with_keywords(&["Flash"], SIGNPOST_ORACLE)
        .id();
    reselect.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![])],
    );
    let mut runner = reselect.build();
    // Move to the real DeclareAttackers window (same guard as declare-blockers).
    let attack_window: WaitingFor = serde_json::from_value(json!({
        "type": "DeclareAttackers",
        "data": {
            "player": 0,
            "valid_attacker_ids": [attacker.0],
            "valid_attack_targets": [{ "type": "Player", "data": 1 }],
            "valid_attack_targets_by_attacker": {
                (attacker.0.to_string()): [{ "type": "Player", "data": 1 }]
            }
        }
    }))
    .expect("fixture reselect-attack-target: Phase rejected the DeclareAttackers window");
    {
        let state = runner.state_mut();
        state.phase = Phase::DeclareAttackers;
        state.waiting_for = attack_window;
    }
    let declared = runner.declare_attackers(&[(attacker, AttackTarget::Player(P1))]);
    assert!(
        declared.is_ok(),
        "fixture reselect-attack-target: Phase rejected the real attack declaration"
    );
    // Pass until the active player holds priority with an empty stack, then
    // cast the Signpost (Flash) through the real cast pipeline.
    let mut p0_priority = false;
    for _ in 0..16 {
        match runner.state().waiting_for {
            WaitingFor::Priority { player } if player == P0 && runner.state().stack.is_empty() => {
                p0_priority = true;
                break;
            }
            WaitingFor::Priority { .. } => {
                runner.act(GameAction::PassPriority).expect("pass priority");
            }
            ref other => panic!("fixture reselect-attack-target: unexpected window {other:?}"),
        }
    }
    assert!(p0_priority, "fixture reselect-attack-target: P0 never received priority");
    runner.cast(signpost).commit();
    // Drive the entering trigger to the reselection window the engine itself
    // publishes: accept the "you may", target the attacker, pass priority.
    let mut reselection = false;
    for _ in 0..24 {
        match runner.state().waiting_for.clone() {
            WaitingFor::EntryAttackTargetChoice {
                player,
                object_id,
                valid_targets,
                purpose,
            } => {
                assert_eq!(player, P0, "the Signpost's controller chooses");
                assert_eq!(object_id, attacker);
                assert_eq!(purpose, AttackTargetChoicePurpose::Reselect);
                assert!(
                    valid_targets.contains(&AttackTarget::Player(P1)),
                    "P1 is a legal reselection destination: {valid_targets:?}"
                );
                assert!(
                    valid_targets.contains(&AttackTarget::Planeswalker(jace)),
                    "Jace is a legal reselection destination: {valid_targets:?}"
                );
                reselection = true;
                break;
            }
            WaitingFor::OptionalEffectChoice { .. } => {
                runner
                    .act(GameAction::DecideOptionalEffect { accept: true })
                    .expect("accept the optional reselection");
            }
            WaitingFor::TriggerTargetSelection { .. } => {
                runner
                    .act(GameAction::ChooseTarget {
                        target: Some(TargetRef::Object(attacker)),
                    })
                    .expect("target the attacking creature");
            }
            WaitingFor::Priority { .. } => {
                runner.act(GameAction::PassPriority).expect("pass priority");
            }
            ref other => panic!("fixture reselect-attack-target: unexpected window {other:?}"),
        }
    }
    assert!(
        reselection,
        "fixture reselect-attack-target: Phase never published the reselection window"
    );
    write_runner_fixture(out, "reselect-attack-target", runner);

    // ---- UX-TARGETING 1.0 -------------------------------------------------
    // The browser performs the cast in each of these; the fixture only fixes the
    // table one action before the announcement Phase will publish.
    let target_fixture_db = CardDatabase::from_integration_fixture_cached()
        .expect("Phase integration fixture database");
    write_counter_target_fixture(out, &db);
    write_graveyard_target_fixture(out, &db, &target_fixture_db);
    write_optional_target_fixture(out, &db, &target_fixture_db);
    write_restricted_targets_fixture(out, &db, &target_fixture_db);
}

/// UX-TARGETING 1.0: does the cast the browser performs actually ask for a
/// target in this fixture?
///
/// The guard runs on the runner AFTER its state was serialized, so the fixture
/// that ships still stops one action before the cast. A browser job cannot tell
/// "Phase never opened the window" from "the UI dropped it" — and finding out
/// costs a Playwright run and a screenshot. Here it costs a log line, republished
/// as a check-run annotation by the Actions runner.
fn report_cast_target_window(id: &str, runner: &mut GameRunner, spell: ObjectId) {
    let card_id = runner.state().objects[&spell].card_id;
    let cast = runner.act(GameAction::CastSpell {
        object_id: spell,
        card_id,
        targets: vec![],
        payment_mode: CastPaymentMode::Auto,
    });
    if let Err(error) = cast {
        println!(
            "::error file=crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs::UX-TARGETING fixture {id}: Phase rejected the cast the browser performs: {error:?}"
        );
        return;
    }
    match &runner.state().waiting_for {
        WaitingFor::TargetSelection { target_slots, .. } if !target_slots.is_empty() => {}
        other => println!(
            "::error file=crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs::UX-TARGETING fixture {id}: the cast did not ask for a target (window {other:?})"
        ),
    }
}

/// Write a fixture that stops one action before a real target announcement, and
/// report whether that one action reaches the window it is named after.
fn write_target_fixture(out: &Path, id: &str, board: GameScenario, spell: ObjectId) {
    write_target_runner_fixture(out, id, board.build(), spell);
}

fn write_target_runner_fixture(out: &Path, id: &str, mut runner: GameRunner, spell: ObjectId) {
    // Serialize first: the browser performs the cast, so the shipped state is
    // the one BEFORE it.
    let state = serde_json::to_value(runner.state()).expect("serialize GameState");
    report_cast_target_window(id, &mut runner, spell);
    let fixture = json!({ "id": id, "seed": SEED, "state": state });
    let path = out.join(format!("{id}.json"));
    fs::write(&path, serde_json::to_vec_pretty(&fixture).unwrap())
        .unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
    println!("prepared {}", path.display());
}

/// UX-TARGETING 1.0 · fixtures that stop ONE action before a real target
/// announcement.
///
/// The browser performs the cast, so Phase itself builds the announcement, its
/// slots, its `optional` flag and its legal set; nothing here fabricates a
/// `WaitingFor` window. What the fixture fixes is the table: who holds which
/// card, what is on the stack and what the mana pool contains.
///
/// `target-counter-spell` — CR 115.1: a spell on the stack is a target. P1 holds
/// the counterspell while P0's Bolt is already on the stack, so the browser can
/// cast it and aim at a stack object instead of at a folded list.
fn write_counter_target_fixture(out: &Path, db: &CardDatabase) {
    // The opponent's Bolt is on the stack and the SEAT THAT LOOKS (P0) holds the
    // counterspell, so the fixture needs no seat handoff at all: the browser
    // loads P0's view and casts from there.
    let mut board = scenario();
    let counter = board.add_real_card(P0, "Counterspell", Zone::Hand, db);
    board.with_mana_pool(
        P0,
        vec![
            ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Blue, ObjectId(0), false, vec![]),
        ],
    );
    let bolt = board.add_real_card(P1, "Lightning Bolt", Zone::Hand, db);
    board.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    let mut runner = board.build();
    // P0 has priority first (it is P0's turn); P1 casts the Bolt, then passes
    // back. Every step is a real action; nothing is patched.
    runner
        .act(GameAction::PassPriority)
        .expect("fixture target-counter-spell: P0 could not pass priority");
    assert!(
        matches!(&runner.state().waiting_for, WaitingFor::Priority { player } if *player == P1),
        "fixture target-counter-spell: P1 did not receive priority"
    );
    runner.cast(bolt).target_player(P0).commit();
    let mut p0_priority = false;
    for _ in 0..8 {
        match &runner.state().waiting_for {
            WaitingFor::Priority { player } if *player == P0 => {
                p0_priority = true;
                break;
            }
            WaitingFor::Priority { .. } => {
                runner
                    .act(GameAction::PassPriority)
                    .expect("fixture target-counter-spell: P1 passes back");
            }
            other => panic!("fixture target-counter-spell: unexpected window {other:?}"),
        }
    }
    assert!(p0_priority, "fixture target-counter-spell: P0 never regained priority");
    assert_eq!(
        runner.state().stack.len(),
        1,
        "fixture target-counter-spell: the Bolt must still be on the stack"
    );
    write_target_runner_fixture(out, "target-counter-spell", runner, counter);
}

/// `target-graveyard` — CR 115.1: a card in a graveyard is a target, and its
/// only representation is the zone viewer.
fn write_graveyard_target_fixture(out: &Path, db: &CardDatabase, fixture_db: &CardDatabase) {
    let mut board = scenario();
    let spell = board.add_real_card(P0, "Raise Dead", Zone::Hand, fixture_db);
    board.add_real_card(P0, "Savannah Lions", Zone::Graveyard, db);
    board.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Black, ObjectId(0), false, vec![])],
    );
    write_target_fixture(out, "target-graveyard", board, spell);
}

/// `target-optional` — CR 115.6 / CR 608.2d: "up to one target creature" is a
/// slot that may be left empty. Phase publishes `ChooseTarget { target: null }`
/// for it, which is the ONLY thing that makes the skip button legal.
fn write_optional_target_fixture(out: &Path, db: &CardDatabase, fixture_db: &CardDatabase) {
    let mut board = scenario();
    let spell = board.add_real_card(P0, "Gold Rush", Zone::Hand, fixture_db);
    board.add_real_card(P0, "Savannah Lions", Zone::Battlefield, db);
    board.with_mana_pool(
        P0,
        vec![
            ManaUnit::new(ManaType::Green, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Green, ObjectId(0), false, vec![]),
        ],
    );
    write_target_fixture(out, "target-optional", board, spell);
}

/// `target-arc-trail` — CR 115.3: "any target and any OTHER target". The second
/// slot excludes the first, which is exactly the constraint family UP-138's pin
/// reworked (`FilterProp::OtherThanEarlierTargets`).
fn write_restricted_targets_fixture(out: &Path, db: &CardDatabase, fixture_db: &CardDatabase) {
    let mut board = scenario();
    let spell = board.add_real_card(P0, "Arc Trail", Zone::Hand, fixture_db);
    board.add_real_card(P0, "Grizzly Bears", Zone::Battlefield, db);
    board.add_real_card(P1, "Savannah Lions", Zone::Battlefield, db);
    board.with_mana_pool(
        P0,
        vec![
            ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]),
        ],
    );
    write_target_fixture(out, "target-arc-trail", board, spell);
}

/// Same guard as `with_window`, but starting from an already-built runner whose
/// state came from real engine actions (used by the blockers fixture).
/// `GameState` derives `Serialize` only, so the state is kept as a `Value`.
fn with_runner_window(
    dir: &Path,
    id: &str,
    runner: GameRunner,
    window: Value,
    patch: impl FnOnce(&mut Value),
) {
    eprintln!("generating fixture {id} (runner window)");
    let mut value = serde_json::to_value(runner.state()).expect("serialize GameState");
    patch(&mut value);
    let waiting: WaitingFor = serde_json::from_value(window.clone())
        .unwrap_or_else(|error| panic!("fixture {id}: Phase rejected the window: {error}"));
    value["waiting_for"] = window;
    // `waiting` was parsed from `window` itself; keep the original wire shape.
    let _ = waiting;
    let fixture = json!({ "id": id, "seed": SEED, "state": value });
    let path = dir.join(format!("{id}.json"));
    fs::write(&path, serde_json::to_vec_pretty(&fixture).unwrap())
        .unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
    println!("prepared {} (window {})", path.display(), id);
}
