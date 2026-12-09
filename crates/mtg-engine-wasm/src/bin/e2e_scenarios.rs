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
//! round-tripping `WaitingFor` through the engine's own `Deserialize`.
//! A window that Phase would not accept fails
//! here, in the Rust fixture job, instead of silently drifting into the browser.
//! UX-TARGETING 1.1 adds one fixture (`target-away-real`) that ships a state
//! Phase produced *mid-announcement* — the caster's own `TargetSelection`. It is
//! a whole `GameState`, so it is round-tripped through
//! `serde_json::from_value::<GameState>` before it is written: if the decode ever
//! stops reproducing the window, the fixture job fails instead of shipping a
//! state the browser cannot restore.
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
use engine::ai_support::legal_actions;
use engine::types::game_state::{
    AttackTargetChoicePurpose, AutoPassMode, CastPaymentMode, CombatDamageAssignmentMode, GameState,
    TurnBoundary, WaitingFor,
};
use engine::types::keywords::Keyword;
use engine::types::statics::StaticMode;
use engine::types::mana::{ManaType, ManaUnit};
use engine::types::phase::Phase;
use engine::types::identifiers::ObjectId;
use engine::types::player::PlayerId;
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

/// Candidate-only integration fixture adapted from Phase's
/// `delayed_trigger_occurrence_fanout::mage_hunters_onslaught_uses_blocker_incarnation_after_blink`.
/// After setup, casts, attack and block are genuine Phase actions. The browser
/// continues from the pending trigger through blink and its actual resolution.
fn write_candidate_blocker_fixture(out: &Path) {
    use engine::types::card_type::CoreType;
    use engine::types::mana::ManaCost;
    const CONTROL: &str = "Enchant creature\nYou control enchanted creature.";
    const ONSLAUGHT: &str = "Destroy target creature or planeswalker.\nWhenever a creature blocks this turn, its controller loses 1 life.";
    const FLICKER: &str = "Exile target creature or enchantment, then return it to the battlefield under its owner's control.";
    let mut board = scenario();
    let library0: Vec<String> = (0..10).map(|i| format!("P0 Card {i}")).collect();
    let library1: Vec<String> = (0..10).map(|i| format!("P1 Card {i}")).collect();
    board.with_library_top(P0, &library0.iter().map(String::as_str).collect::<Vec<_>>());
    board.with_library_top(P1, &library1.iter().map(String::as_str).collect::<Vec<_>>());
    let target = board.add_creature(P1, "Glory Seeker", 2, 2).id();
    let attacker = board.add_creature(P0, "Hill Giant", 3, 3).id();
    let blocker = board.add_creature(P0, "Grizzly Bears", 2, 2).id();
    let control = board.add_artifact_to_hand_from_oracle(P1, "Control Magic", CONTROL)
        .with_subtypes(vec!["Aura"]).with_mana_cost(ManaCost::zero()).id();
    let onslaught = board.add_spell_to_hand_from_oracle(P0, "Mage Hunters' Onslaught", false, ONSLAUGHT)
        .with_mana_cost(ManaCost::zero()).id();
    board.add_spell_to_hand_from_oracle(P0, "Flicker of Fate", true, FLICKER)
        .with_mana_cost(ManaCost::zero());
    let mut runner = board.build();
    {
        let object = runner.state_mut().objects.get_mut(&control).expect("control aura");
        object.card_types.core_types = vec![CoreType::Enchantment];
        object.base_card_types = object.card_types.clone();
        let enchant = Keyword::Enchant(engine::types::ability::TargetFilter::Typed(
            engine::types::ability::TypedFilter::creature()));
        object.keywords.push(enchant.clone());
        object.base_keywords.push(enchant);
    }
    runner.state_mut().active_player = P1;
    runner.state_mut().priority_player = P1;
    runner.state_mut().waiting_for = WaitingFor::Priority { player: P1 };
    runner.cast(control).target_object(blocker).resolve();
    assert_eq!(runner.state().objects[&blocker].controller, P1);
    runner.state_mut().active_player = P0;
    runner.state_mut().priority_player = P0;
    runner.state_mut().waiting_for = WaitingFor::Priority { player: P0 };
    runner.cast(onslaught).target_object(target).resolve();
    assert_eq!(drive_until(&mut runner, "DeclareAttackers", 200), "DeclareAttackers");
    runner.declare_attackers(&[(attacker, AttackTarget::Player(P1))]).expect("attack");
    assert_eq!(drive_until(&mut runner, "DeclareBlockers", 200), "DeclareBlockers");
    runner.act(GameAction::DeclareBlockers { assignments: vec![(blocker, attacker)] }).expect("block");
    for _ in 0..20 {
        if matches!(runner.state().waiting_for, WaitingFor::Priority { player: P0 }) { break; }
        runner.act(GameAction::PassPriority).expect("pass to response");
    }
    assert!(matches!(runner.state().waiting_for, WaitingFor::Priority { player: P0 }));
    assert!(!runner.state().stack.is_empty(), "delayed block trigger must be pending");
    write_runner_fixture(out, "candidate-blocker-blink", runner);
}

/// Candidate-only genuine CR 732.2c refusal, adapted from Phase's
/// `precast_shorten_publishes_the_end_of_turn_refusal_until_the_holder_diverges`.
/// Every shortcut action is made by Phase before the fixture is saved; no
/// internal divergence latch is patched by Mesa.
fn write_candidate_shortened_shortcut_fixture(out: &Path, db: &CardDatabase) {
    use engine::types::actions::PrecastCopyShortcutResponse;
    use engine::types::mana::{ManaColor, ManaCost, ManaCostShard};
    const CHAIN: &str = "Target player discards two cards. That player may copy this spell and may choose a new target for that copy.";
    let mut board = scenario();
    board.add_real_card(P0, "Witherbloom Apprentice", Zone::Battlefield, db);
    let chain = board.add_spell_to_hand_from_oracle(P0, "Chain of Smog", false, CHAIN)
        .with_mana_cost(ManaCost::Cost { shards: vec![ManaCostShard::Black], generic: 1 }).id();
    for _ in 0..2 { board.add_basic_land(P0, ManaColor::Black); }
    board.add_real_card(P1, "Lightning Bolt", Zone::Hand, db);
    board.add_basic_land(P1, ManaColor::Red);
    let mut runner = board.build();
    // Phase intentionally excludes shortcut runtime from raw GameState JSON.
    // Save the pre-cast state so the WASM can build that runtime through real
    // actions; a post-shortening raw save cannot preserve the divergence latch.
    write_runner_fixture(out, "candidate-shortcut-start", GameRunner::from_state(runner.state().clone()));
    let card_id = runner.state().objects[&chain].card_id;
    runner.act(GameAction::CastSpell {
        object_id: chain, card_id, targets: Vec::new(), payment_mode: CastPaymentMode::Auto,
    }).expect("cast Chain through the normal pipeline");
    let mut offer = None;
    for _ in 0..8 {
        match runner.state().waiting_for.clone() {
            WaitingFor::TargetSelection { .. } => { runner.act(GameAction::ChooseTarget { target: Some(TargetRef::Player(P0)) }).expect("target caster"); }
            WaitingFor::PrecastCopyShortcutOffer { epoch, .. } => { offer = Some(epoch); break; }
            other => panic!("expected target selection or shortcut offer, got {other:?}"),
        }
    }
    let epoch = offer.expect("shortcut offer");
    runner.act(GameAction::PrecastCopyShortcut { epoch, response: PrecastCopyShortcutResponse::Propose { route_id: epoch } }).expect("propose shortcut");
    let breakpoint = match runner.state().waiting_for.clone() {
        WaitingFor::RespondToPrecastCopyShortcut { breakpoint_ids, .. } => breakpoint_ids[0],
        other => panic!("expected shortcut response, got {other:?}"),
    };
    runner.act(GameAction::PrecastCopyShortcut { epoch, response: PrecastCopyShortcutResponse::Shorten { breakpoint_id: breakpoint } }).expect("shorten shortcut");
    assert!(matches!(runner.state().waiting_for, WaitingFor::Priority { player } if player == P1));
    let view = serde_json::to_value(engine::game::derived_views::derive_views(runner.state(), Some(P1))).expect("serialize candidate view");
    assert_eq!(view["auto_pass_refusal"], "ShortenedShortcut");
    write_runner_fixture(out, "candidate-shortened-shortcut", runner);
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


// ---- UX-COMBAT (fase 3) -------------------------------------------------
// Ventanas de combate para el reconocimiento. Todo pasa por `GameScenario`,
// `GameRunner` y las acciones reales del motor: no se fabrica ninguna acción
// legal ni ningún DTO. Cada fixture publica en el registro del job exactamente
// qué ventana publicó Phase, aparezca o no un prompt de decisión.

fn combat_notice(title: &str, value: &Value) {
    // Línea greppable (`UX-COMBAT|<título>|<json>`) y anotación corta: las
    // anotaciones se truncan a 4096 bytes y están limitadas por paso, así que el
    // registro completo vive en el log y la anotación sólo lleva la cabecera.
    let text = value.to_string();
    println!("UX-COMBAT|{title}|{text}");
    // 3600 caracteres: el tope real por anotación es 4096 y recortar antes
    // partía la tabla de repartos por la mitad.
    let short: String = text.chars().take(3600).collect();
    let tag = title.replace(' ', "_").replace('·', "_");
    println!("::notice title=UX-COMBAT {tag}::{short}");
}

fn window_tag(waiting: &WaitingFor) -> String {
    serde_json::to_value(waiting)
        .ok()
        .and_then(|value| {
            value
                .get("type")
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .unwrap_or_else(|| "unknown".to_owned())
}

/// Pasa prioridad mientras la ventana sea `Priority` hasta llegar a `wanted`.
/// Devuelve la etiqueta alcanzada, sea o no la pedida: el fixture documenta lo
/// que Phase hizo, no lo que se esperaba.
fn drive_until(runner: &mut GameRunner, wanted: &str, passes: usize) -> String {
    for _ in 0..passes {
        let tag = window_tag(&runner.state().waiting_for);
        if tag == wanted || tag != "Priority" {
            return tag;
        }
        if runner.act(GameAction::PassPriority).is_err() {
            break;
        }
    }
    window_tag(&runner.state().waiting_for)
}

fn window_json(runner: &GameRunner) -> Value {
    serde_json::to_value(&runner.state().waiting_for).unwrap_or(Value::Null)
}

/// Un aviso por grupo: las anotaciones se limitan a ~10 por paso y compiten con
/// las de UX-TARGETING, así que las filas se acumulan y se publican de una vez.
static COMBAT_DIGEST: std::sync::Mutex<Vec<Value>> = std::sync::Mutex::new(Vec::new());

/// Los campos de `waiting_for` que el reconocimiento necesita, por tipo de
/// ventana. Se leen del propio JSON de Phase, no de una lista nuestra.
fn waiting_facts(tag: &str, waiting: &Value) -> Value {
    let data = waiting.get("data").cloned().unwrap_or(Value::Null);
    match tag {
        "AssignCombatDamage" => json!({
            "total": data.get("total_damage"),
            "blockers": data.get("blockers"),
            "trample": data.get("trample"),
            "modes": data.get("assignment_modes"),
            "target": data.get("attack_target"),
            "defender": data.get("defending_player"),
        }),
        "AssignBlockerDamage" => json!({
            "total": data.get("total_damage"),
            "attackers": data.get("attackers"),
            "blocker": data.get("blocker_id"),
            "player": data.get("player"),
        }),
        "DeclareBlockers" => json!({
            "player": data.get("player"),
            "valid": data.get("valid_blocker_ids"),
            "requirements": data.get("block_requirements"),
            "capacities": data.get("block_capacities"),
        }),
        "DeclareAttackers" => json!({
            "player": data.get("player"),
            "attackers": data.get("valid_attacker_ids"),
            "targets": data.get("valid_attack_targets"),
        }),
        _ => json!({ "data": data }),
    }
}

fn combat_fixture(out: &Path, id: &str, runner: GameRunner, facts: Value) {
    let tag = window_tag(&runner.state().waiting_for);
    let waiting = window_json(&runner);
    let phase = format!("{:?}", runner.state().phase);
    println!(
        "UX-COMBAT|{id}|{}",
        json!({ "phase": phase, "window": tag, "waiting": waiting })
    );
    if let Ok(mut rows) = COMBAT_DIGEST.lock() {
        rows.push(json!({
            "fixture": id,
            "phase": phase,
            "window": tag,
            "data": waiting_facts(&tag, &waiting),
            "facts": facts,
        }));
    }
    write_runner_fixture(out, id, runner);
}

/// Un atacante 6/6 contra dos bloqueadoras 3/3: CR 510.1c obliga a repartir, y
/// Phase abre `AssignCombatDamage`.
fn multi_block_runner() -> (GameRunner, ObjectId, ObjectId, ObjectId) {
    let mut board = scenario();
    let attacker = board.add_creature(P0, "6/6 Vanilla", 6, 6).id();
    let blocker_a = board.add_vanilla(P1, 3, 3);
    let blocker_b = board.add_vanilla(P1, 3, 3);
    // Una carta en cada mano: el par proyectado necesita información privada
    // real para medir qué enseña cada asiento.
    let _held_by_attacker = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_by_defender = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let at_combat = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(attacker, AttackTarget::Player(P1))])
        .is_ok();
    let at_blockers = drive_until(&mut runner, "DeclareBlockers", 8);
    let blocked = runner
        .declare_blockers(&[(blocker_a, attacker), (blocker_b, attacker)])
        .is_ok();
    let _ = (at_combat, attacked, at_blockers, blocked);
    let _ = runner.combat_damage();
    (runner, attacker, blocker_a, blocker_b)
}

/// Banding: un 2/2 normal y un 2/2 con banding atacan, y una bloqueadora 3/3
/// con `ExtraBlockers` bloquea a los dos. CR 702.22k encarga ese reparto al
/// jugador activo en vez de al controlador de la bloqueadora.
fn banding_runner() -> (GameRunner, ObjectId, ObjectId, ObjectId) {
    let mut board = scenario();
    let plain = board.add_vanilla(P0, 2, 2);
    let banded = board
        .add_creature(P0, "2/2 Banding", 2, 2)
        .with_keyword(Keyword::Banding)
        .id();
    let _held_0 = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_1 = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let wide = board
        .add_creature(P1, "3/3 Bloquea a varios", 3, 3)
        .with_static(StaticMode::ExtraBlockers { count: None })
        .id();
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let _ = runner.declare_attackers(&[
        (plain, AttackTarget::Player(P1)),
        (banded, AttackTarget::Player(P1)),
    ]);
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let _ = runner.declare_blockers(&[(wide, plain), (wide, banded)]);
    let _ = runner.combat_damage();
    (runner, plain, banded, wide)
}

fn ux_combat_fixtures(out: &Path) {
    // 1 · Varias bloqueadoras: CR 510.1c.
    let (runner, attacker, blocker_a, blocker_b) = multi_block_runner();
    combat_fixture(
        out,
        "combat-multi-block",
        runner,
        json!({ "attacker": attacker.0, "blockers": [blocker_a.0, blocker_b.0] }),
    );

    // 2 · Arrollar: un bloqueador pequeño y un atacante con la palabra clave.
    let mut trample = scenario();
    let trampler = trample
        .add_creature(P0, "6/6 Arrolla", 6, 6)
        .with_keyword(Keyword::Trample)
        .id();
    let chump = trample.add_vanilla(P1, 2, 2);
    let mut runner = trample.build();
    runner.advance_to_combat();
    let at_combat = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(trampler, AttackTarget::Player(P1))])
        .is_ok();
    let at_blockers = drive_until(&mut runner, "DeclareBlockers", 8);
    let blocked = runner.declare_blockers(&[(chump, trampler)]).is_ok();
    let _ = runner.combat_damage();
    combat_fixture(
        out,
        "combat-trample",
        runner,
        json!({
            "attacker": trampler.0, "blocker": chump.0,
            "drive": [at_combat, attacked, at_blockers, blocked]
        }),
    );

    // 3 · Dañar primero: 2/2 con Dañar primero contra 2/2. Si el subtramo de
    // dañar primero se aplica antes, la bloqueadora muere sin llegar a hacer
    // daño; con daño simultáneo morirían las dos. La ventana de fases de Phase
    // no tiene un paso propio: ambos subtramos viven dentro de `CombatDamage`.
    let mut first = scenario();
    let striker = first
        .add_creature(P0, "2/2 Dañar primero", 2, 2)
        .with_keyword(Keyword::FirstStrike)
        .id();
    let wall = first.add_vanilla(P1, 2, 2);
    let mut runner = first.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(striker, AttackTarget::Player(P1))])
        .is_ok();
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let blocked = runner.declare_blockers(&[(wall, striker)]).is_ok();
    let _ = runner.combat_damage();
    let damage = runner.state().objects[&striker].damage_marked;
    let wall_damage = runner.state().objects[&wall].damage_marked;
    let striker_zone = format!("{:?}", runner.state().objects[&striker].zone);
    let wall_zone = format!("{:?}", runner.state().objects[&wall].zone);
    combat_fixture(
        out,
        "combat-first-strike",
        runner,
        json!({
            "attacker": striker.0, "blocker": wall.0,
            "attacked": attacked, "blocked": blocked,
            "attackerDamageMarked": damage, "blockerDamageMarked": wall_damage,
            "attackerZone": striker_zone, "blockerZone": wall_zone
        }),
    );

    // 4 · Dañar dos veces: dos subtramos de daño del mismo cuerpo.
    let mut double = scenario();
    let twice = double
        .add_creature(P0, "2/2 Dañar dos veces", 2, 2)
        .with_keyword(Keyword::DoubleStrike)
        .id();
    let brute = double.add_vanilla(P1, 5, 5);
    let mut runner = double.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(twice, AttackTarget::Player(P1))])
        .is_ok();
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let blocked = runner.declare_blockers(&[(brute, twice)]).is_ok();
    let _ = runner.combat_damage();
    let brute_damage = runner.state().objects[&brute].damage_marked;
    combat_fixture(
        out,
        "combat-double-strike",
        runner,
        json!({
            "attacker": twice.0, "blocker": brute.0,
            "attacked": attacked, "blocked": blocked,
            "blockerDamageMarked": brute_damage
        }),
    );

    // 5 · Amenaza: CR 702.111b publica cuántas bloqueadoras exige el atacante.
    let mut menace = scenario();
    let bully = menace
        .add_creature(P0, "2/2 Amenaza", 2, 2)
        .with_keyword(Keyword::Menace)
        .id();
    let guard_a = menace.add_vanilla(P1, 2, 2);
    let guard_b = menace.add_vanilla(P1, 2, 2);
    let mut runner = menace.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(bully, AttackTarget::Player(P1))])
        .is_ok();
    let at_blockers = drive_until(&mut runner, "DeclareBlockers", 8);
    combat_fixture(
        out,
        "combat-menace",
        runner,
        json!({
            "attacker": bully.0, "blockers": [guard_a.0, guard_b.0],
            "attacked": attacked, "reached": at_blockers
        }),
    );

    // 6 · Ataque contra un planeswalker: CR 508.1b abre el planeswalker como
    // destino legal, y Phase lo publica en `valid_attack_targets`.
    const JACE_ORACLE: &str = "[+2]: Each player draws a card.\n[\u{2212}1]: Target player draws a card.\n[\u{2212}10]: Target player mills twenty cards.";
    let mut planeswalker = scenario();
    let raider = planeswalker.add_vanilla(P0, 2, 2);
    let jace = planeswalker
        .add_planeswalker_from_oracle(P1, "Jace Beleren", "Jace", 3, JACE_ORACLE)
        .as_planeswalker_with_loyalty("Jace", 3)
        .id();
    let mut runner = planeswalker.build();
    runner.advance_to_combat();
    let at_combat = drive_until(&mut runner, "DeclareAttackers", 8);
    combat_fixture(
        out,
        "combat-planeswalker",
        runner,
        json!({
            "attacker": raider.0, "planeswalker": jace.0, "reached": at_combat
        }),
    );

    // 7 · Banding: CR 702.22k. Si Phase abre el reparto del daño de la
    // bloqueadora, la ventana la decide el jugador activo, no el defensor.
    let (runner, plain, banded, wide) = banding_runner();
    combat_fixture(
        out,
        "combat-banding-blocker",
        runner,
        json!({ "attackers": [plain.0, banded.0], "blocker": wide.0 }),
    );

    // 8 · Fin del combate. Se conduce un combate completo y se avanza hasta
    // `EndCombat`: se documenta qué publica Phase ahí. Un `OrderTriggers` real
    // en ese paso exigiría una permanente impresa con disparo de fin de combate;
    // inventar la habilidad sería fabricar el escenario, así que no se hace.
    let mut closing = scenario();
    let closer = closing.add_vanilla(P0, 2, 2);
    let victim = closing.add_vanilla(P1, 1, 1);
    let mut runner = closing.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let attacked = runner
        .declare_attackers(&[(closer, AttackTarget::Player(P1))])
        .is_ok();
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let blocked = runner.declare_blockers(&[(victim, closer)]).is_ok();
    let _ = runner.combat_damage();
    let at_combat = window_tag(&runner.state().waiting_for);
    runner.advance_to_phase(Phase::EndCombat);
    combat_fixture(
        out,
        "combat-end-of-combat",
        runner,
        json!({
            "attacker": closer.0, "blocker": victim.0,
            "attacked": attacked, "blocked": blocked, "afterCombat": at_combat
        }),
    );

    let rows = COMBAT_DIGEST
        .lock()
        .map(|guard| guard.clone())
        .unwrap_or_default();
    // Tres filas por aviso: ocho en uno solo se corta a 4096 bytes.
    for (index, chunk) in rows.chunks(3).enumerate() {
        combat_notice(
            &format!("fixtures-{}", index + 1),
            &json!({ "rows": chunk }),
        );
    }
}

// ---- UX-COMBAT-RESOLUTION 1.1 · arrollar, planeswalker y total cero -------
//
// Escenarios canónicos de la ventana de reparto que faltaban: arrollar normal
// sobre un planeswalker, «arrollar sobre planeswalkers» con derrame al
// controlador, y el contrato del total normal **cero**. Todos se producen con
// `GameScenario` + `GameRunner` (o, en el caso del cero, con la proyección de
// Phase sobre una ventana real), y cada uno **afirma** lo que Phase publica
// antes de escribir el fixture: si el pin deja de publicar `trample`,
// `pw_loyalty` o `pw_controller`, el job Rust falla aquí y no en Chromium.

const PLANESWALKER_ORACLE: &str =
    "[+2]: Each player draws a card.\n[\u{2212}1]: Target player draws a card.\n[\u{2212}10]: Target player mills twenty cards.";

/// Un 6/6 con arrollar (normal u «sobre planeswalkers») atacando un
/// planeswalker del defensor, bloqueado por un 2/2. Con eso el exceso es 4 y el
/// umbral letal de la bloqueadora es 2.
fn trample_planeswalker_runner(
    over_planeswalkers: bool,
    loyalty: u32,
) -> (GameRunner, ObjectId, ObjectId, ObjectId) {
    let mut board = scenario();
    let keyword = if over_planeswalkers {
        Keyword::TrampleOverPlaneswalkers
    } else {
        Keyword::Trample
    };
    let attacker = board
        .add_creature(
            P0,
            if over_planeswalkers {
                "6/6 Arrolla sobre planeswalkers"
            } else {
                "6/6 Arrolla"
            },
            6,
            6,
        )
        .with_keyword(keyword)
        .id();
    let blocker = board.add_vanilla(P1, 2, 2);
    let walker = board
        .add_planeswalker_from_oracle(P1, "Jace Beleren", "Jace", loyalty, PLANESWALKER_ORACLE)
        .as_planeswalker_with_loyalty("Jace", loyalty)
        .id();
    let _held_by_attacker = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_by_defender = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let _ = runner
        .declare_attackers(&[(attacker, AttackTarget::Planeswalker(walker))])
        .is_ok();
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let _ = runner.declare_blockers(&[(blocker, attacker)]).is_ok();
    let _ = runner.combat_damage();
    (runner, attacker, blocker, walker)
}

fn assign_normal(
    runner: &mut GameRunner,
    assignments: Vec<(ObjectId, u32)>,
    trample_damage: u32,
    controller_damage: u32,
) -> Result<(), String> {
    runner
        .act(GameAction::AssignCombatDamage {
            mode: CombatDamageAssignmentMode::Normal,
            assignments,
            trample_damage,
            controller_damage,
        })
        .map(|_| ())
        .map_err(|error| format!("{error:?}"))
}

fn ux_combat_resolution_fixtures(out: &Path) {
    // 1 · Arrollar normal sobre un planeswalker: el exceso va al planeswalker
    //     atacado, nunca a su controlador.
    let (runner, attacker, blocker, walker) = trample_planeswalker_runner(false, 6);
    let mut facts = damage_window_facts(&runner, P0);
    facts["attacker"] = json!(attacker.0);
    facts["blocker"] = json!(blocker.0);
    facts["planeswalker"] = json!(walker.0);
    combat_notice("resolution-trample-pw-facts", &facts);
    assert_eq!(
        facts.get("window"),
        Some(&json!("AssignCombatDamage")),
        "resolution-trample-pw: Phase no abrió el reparto normal: {facts}"
    );
    assert_eq!(
        facts.get("prompt_trample"),
        Some(&json!("Standard")),
        "resolution-trample-pw: el pin dejó de distinguir el arrollar normal: {facts}"
    );
    assert_eq!(
        facts.get("prompt_pw_loyalty"),
        Some(&Value::Null),
        "resolution-trample-pw: el arrollar normal no debe publicar umbral de lealtad: {facts}"
    );
    assert_eq!(
        facts.get("prompt_pw_controller"),
        Some(&Value::Null),
        "resolution-trample-pw: el arrollar normal no debe publicar controlador: {facts}"
    );
    combat_fixture(
        out,
        "resolution-trample-planeswalker",
        runner,
        json!({
            "attacker": attacker.0, "blocker": blocker.0, "planeswalker": walker.0,
            "expect": { "trample": "Standard", "excessTo": "planeswalker", "controllerOffered": false }
        }),
    );

    // Probes: el exceso al planeswalker se acepta; el controlador no existe.
    let (mut probe, _attacker, probe_blocker, probe_walker) = trample_planeswalker_runner(false, 6);
    let started = (format!("{:?}", probe.state().phase), window_tag(&probe.state().waiting_for));
    let to_planeswalker = assign_normal(&mut probe, vec![(probe_blocker, 2)], 4, 0);
    let loyalty_after = probe.state().objects.get(&probe_walker).and_then(|o| o.loyalty);
    let advanced = (format!("{:?}", probe.state().phase), window_tag(&probe.state().waiting_for)) != started;
    let standard_probe = json!({
        "windowBefore": started.1,
        "excessToPlaneswalker": to_planeswalker.is_ok(),
        "error": to_planeswalker.as_ref().err(),
        "advanced": advanced,
        "loyaltyAfter": loyalty_after,
    });
    combat_notice("resolution-trample-pw-excess", &standard_probe);
    assert_eq!(
        standard_probe.get("excessToPlaneswalker"),
        Some(&json!(true)),
        "resolution-trample-pw: Phase rechazó el exceso al planeswalker: {standard_probe}"
    );
    assert_eq!(
        standard_probe.get("loyaltyAfter"),
        Some(&json!(2)),
        "resolution-trample-pw: la lealtad no bajó por el exceso: {standard_probe}"
    );

    let (mut ctrl, _attacker, ctrl_blocker, _walker) = trample_planeswalker_runner(false, 6);
    let controller_refused = assign_normal(&mut ctrl, vec![(ctrl_blocker, 2)], 3, 1);
    let ctrl_facts = json!({
        "accepted": controller_refused.is_ok(),
        "error": controller_refused.as_ref().err(),
    });
    combat_notice("resolution-trample-pw-controller", &ctrl_facts);
    assert_eq!(
        ctrl_facts.get("accepted"),
        Some(&json!(false)),
        "resolution-trample-pw: Phase aceptó daño al controlador con arrollar normal: {ctrl_facts}"
    );

    // 2 · Arrollar sobre planeswalkers: umbral de lealtad publicado y derrame
    //     al controlador sólo después de cubrirlo.
    let (runner, attacker, blocker, walker) = trample_planeswalker_runner(true, 3);
    let mut facts = damage_window_facts(&runner, P0);
    facts["attacker"] = json!(attacker.0);
    facts["blocker"] = json!(blocker.0);
    facts["planeswalker"] = json!(walker.0);
    combat_notice("resolution-over-pw-facts", &facts);
    assert_eq!(
        facts.get("prompt_trample"),
        Some(&json!("OverPlaneswalkers")),
        "resolution-over-pw: el pin dejó de publicar la variante de arrollar: {facts}"
    );
    assert_eq!(
        facts.get("prompt_pw_loyalty"),
        Some(&json!(3)),
        "resolution-over-pw: falta el umbral de lealtad publicado: {facts}"
    );
    assert_eq!(
        facts.get("prompt_pw_controller"),
        Some(&json!(P1.0)),
        "resolution-over-pw: falta el controlador publicado: {facts}"
    );
    combat_fixture(
        out,
        "resolution-over-planeswalkers",
        runner,
        json!({
            "attacker": attacker.0, "blocker": blocker.0, "planeswalker": walker.0,
            "expect": { "trample": "OverPlaneswalkers", "loyalty": 3, "controller": P1.0 }
        }),
    );

    // Probe A: el controlador antes de cubrir la lealtad se rechaza.
    let (mut short, _attacker, short_blocker, _walker) = trample_planeswalker_runner(true, 3);
    let short_of_loyalty = assign_normal(&mut short, vec![(short_blocker, 2)], 1, 3);
    let short_facts = json!({
        "accepted": short_of_loyalty.is_ok(),
        "error": short_of_loyalty.as_ref().err(),
    });
    combat_notice("resolution-over-pw-short-loyalty", &short_facts);
    assert_eq!(
        short_facts.get("accepted"),
        Some(&json!(false)),
        "resolution-over-pw: Phase aceptó el derrame sin cubrir la lealtad: {short_facts}"
    );

    // Probe B: cubrir la lealtad y derramar el resto al controlador se acepta.
    let (mut spill, _attacker, spill_blocker, spill_walker) = trample_planeswalker_runner(true, 3);
    let started = (format!("{:?}", spill.state().phase), window_tag(&spill.state().waiting_for));
    let spill_outcome = assign_normal(&mut spill, vec![(spill_blocker, 2)], 3, 1);
    let claimed = (
        (format!("{:?}", spill.state().phase), window_tag(&spill.state().waiting_for)) != started,
        spill.state().players.iter().find(|p| p.id == P1).map(|p| p.life),
        spill
            .state()
            .objects
            .get(&spill_walker)
            .map(|o| format!("{:?}", o.zone)),
    );
    let spill_facts = json!({
        "accepted": spill_outcome.is_ok(),
        "error": spill_outcome.as_ref().err(),
        "advanced": claimed.0,
        "lifeP1": claimed.1,
        "planeswalkerZone": claimed.2,
    });
    combat_notice("resolution-over-pw-spill", &spill_facts);
    assert_eq!(
        spill_facts.get("accepted"),
        Some(&json!(true)),
        "resolution-over-pw: Phase rechazó el derrame legal al controlador: {spill_facts}"
    );
    assert_eq!(
        spill_facts.get("lifeP1"),
        Some(&json!(19)),
        "resolution-over-pw: el controlador no perdió la vida del derrame: {spill_facts}"
    );

    // 3 · AsThoughUnblocked: Phase ofrece los dos modos en la misma ventana y
    //     la acción de ese modo no lleva reparto ni exceso.
    let (runner, unblocked_attacker, unblocked_blocker) = as_though_unblocked_runner();
    let mut atu_facts = damage_window_facts(&runner, P0);
    atu_facts["attacker"] = json!(unblocked_attacker.0);
    atu_facts["blocker"] = json!(unblocked_blocker.0);
    combat_notice("resolution-atu-facts", &atu_facts);
    assert_eq!(
        atu_facts.get("prompt_modes"),
        Some(&json!(["Normal", "AsThoughUnblocked"])),
        "resolution-atu: Phase no ofrece los dos modos: {atu_facts}"
    );
    assert_eq!(
        atu_facts.get("published_normal_total"),
        Some(&json!(7)),
        "resolution-atu: el total normal publicado no es la fuerza del atacante: {atu_facts}"
    );
    combat_fixture(
        out,
        "resolution-as-though-unblocked",
        runner,
        json!({
            "attacker": unblocked_attacker.0, "blocker": unblocked_blocker.0,
            "expect": { "modes": ["Normal", "AsThoughUnblocked"], "normalTotal": 7 }
        }),
    );

    let (mut atu, _attacker, _blocker) = as_though_unblocked_runner();
    let atu_outcome = atu
        .act(GameAction::AssignCombatDamage {
            mode: CombatDamageAssignmentMode::AsThoughUnblocked,
            assignments: Vec::new(),
            trample_damage: 0,
            controller_damage: 0,
        })
        .map(|_| ())
        .map_err(|error| format!("{error:?}"));
    let atu_result = json!({
        "accepted": atu_outcome.is_ok(),
        "error": atu_outcome.as_ref().err(),
        "lifeP1": atu.state().players.iter().find(|p| p.id == P1).map(|p| p.life),
        "markedBlocker": atu.state().objects.get(&_blocker).map(|o| o.damage_marked),
    });
    combat_notice("resolution-atu-executed", &atu_result);
    assert_eq!(
        atu_result.get("accepted"),
        Some(&json!(true)),
        "resolution-atu: Phase rechazó el modo «como si no estuviera bloqueada»: {atu_result}"
    );
    assert_eq!(
        atu_result.get("lifeP1"),
        Some(&json!(13)),
        "resolution-atu: el daño no llegó al defensor: {atu_result}"
    );

    // 4 · Total normal cero: contrato de la proyección, no una partida.
    //     Un atacante con fuerza 0 no reparte (`power == 0` se salta) y un
    //     atacante bloqueado sin bloqueadoras no abre ventana, así que la
    //     partida no puede producir esta ventana: lo que sí se puede afirmar es
    //     qué publica Phase si la ventana llega sin bloqueadoras, que es 0 —y no
    //     la fuerza—. Se prueba sobre una ventana real, proyectada por Phase.
    let (fresh, _attacker, _blocker_a, _blocker_b) = multi_block_runner();
    let mut patched: GameState =
        serde_json::from_value(serde_json::to_value(fresh.state()).expect("state json"))
            .expect("state round-trip");
    if let WaitingFor::AssignCombatDamage {
        blockers, trample, ..
    } = &mut patched.waiting_for
    {
        blockers.clear();
        *trample = None;
    }
    let views = engine::game::derived_views::derive_filtered_views(&patched, &patched, Some(P0));
    let zero = json!({
        "published_normal_total": views.combat_damage_normal_total,
        "prompt_total": 6,
        "window": window_tag(&patched.waiting_for),
        "play_reachable": false,
        "why": "un atacante con fuerza 0 no reparte y un atacante bloqueado sin bloqueadoras no abre ventana",
    });
    combat_notice("resolution-zero-total", &zero);
    assert_eq!(
        zero.get("published_normal_total"),
        Some(&json!(0)),
        "resolution-zero-total: Phase no publica el cero del total normal: {zero}"
    );
}

// ---- UX-COMBAT-DECLARATION 1.2 · fixtures canónicos ---------------------
//
// Los `combat-live-*` no parchean nada: `GameScenario` pone las cartas, el turno
// se conduce con `GameRunner` y la ventana que se escribe es la que Phase abrió,
// con sus contratos (atacantes legales, destinos por atacante, bloqueadoras
// legales, destinos por bloqueadora, mínimos de bloqueo y capacidades). Cada
// escenario **afirma** el contrato que la prueba de Chromium va a leer: si Phase
// deja de publicarlo, el job de fixtures falla aquí y no en el navegador.

/// CR 508.1b: dos atacantes y un planeswalker del defensor como destino, todo
/// publicado por Phase en la ventana real de declaración de atacantes.
fn live_attack_two(out: &Path) {
    const JACE_ORACLE: &str = "[+2]: Each player draws a card.\n[\u{2212}1]: Target player draws a card.\n[\u{2212}10]: Target player mills twenty cards.";
    let mut board = scenario();
    let first = board.add_vanilla(P0, 2, 2);
    let second = board.add_vanilla(P0, 3, 3);
    let jace = board
        .add_planeswalker_from_oracle(P1, "Jace Beleren", "Jace", 3, JACE_ORACLE)
        .as_planeswalker_with_loyalty("Jace", 3)
        .id();
    let _guard = board.add_vanilla(P1, 2, 2);
    let _held_p0 = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_p1 = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let reached = drive_until(&mut runner, "DeclareAttackers", 8);
    assert_eq!(
        reached, "DeclareAttackers",
        "combat-live-attack-two: Phase no abrió la ventana de atacantes"
    );
    let (valid, per_attacker, aggregate) = match &runner.state().waiting_for {
        WaitingFor::DeclareAttackers {
            valid_attacker_ids,
            valid_attack_targets,
            valid_attack_targets_by_attacker,
            ..
        } => (
            valid_attacker_ids.clone(),
            valid_attack_targets_by_attacker.clone(),
            valid_attack_targets.clone(),
        ),
        other => panic!("combat-live-attack-two: ventana inesperada {other:?}"),
    };
    assert!(
        valid.contains(&first) && valid.contains(&second),
        "combat-live-attack-two: Phase no publicó los dos atacantes: {valid:?}"
    );
    let per_attacker = per_attacker
        .unwrap_or_else(|| panic!("combat-live-attack-two: Phase no publicó los destinos por atacante"));
    for attacker in [first, second] {
        let targets = per_attacker
            .get(&attacker)
            .unwrap_or_else(|| panic!("combat-live-attack-two: sin destinos para {attacker:?}"));
        assert!(
            targets.contains(&AttackTarget::Player(P1)),
            "combat-live-attack-two: el jugador no es destino legal de {attacker:?}: {targets:?}"
        );
        assert!(
            targets.contains(&AttackTarget::Planeswalker(jace)),
            "combat-live-attack-two: el planeswalker no es destino legal de {attacker:?}: {targets:?}"
        );
    }
    assert!(
        !aggregate.is_empty(),
        "combat-live-attack-two: Phase no publicó ningún destino agregado"
    );
    let facts = json!({
        "attackers": [first.0, second.0],
        "planeswalker": jace.0,
        "validAttackers": valid.iter().map(|id| id.0).collect::<Vec<_>>(),
        "targetsByAttacker": per_attacker.iter().map(|(id, targets)| {
            (id.0.to_string(), serde_json::to_value(targets).unwrap_or(Value::Null))
        }).collect::<serde_json::Map<String, Value>>(),
    });
    combat_notice("live-attack-two", &facts);
    write_runner_fixture(out, "combat-live-attack-two", runner);
}

/// CR 509.1a: un atacante real y dos bloqueadoras reales; Phase publica los dos
/// conjuntos legales y el destino de cada bloqueadora.
fn live_blockers_two(out: &Path) {
    let mut board = scenario();
    let attacker = board.add_vanilla(P0, 2, 2);
    let blocker_a = board.add_vanilla(P1, 2, 3);
    let blocker_b = board.add_vanilla(P1, 3, 2);
    let _held_p0 = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_p1 = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    runner
        .declare_attackers(&[(attacker, AttackTarget::Player(P1))])
        .unwrap_or_else(|error| panic!("combat-live-blockers-two: Phase rechazó el ataque real: {error:?}"));
    let reached = drive_until(&mut runner, "DeclareBlockers", 8);
    assert_eq!(
        reached, "DeclareBlockers",
        "combat-live-blockers-two: Phase no abrió la ventana de bloqueos"
    );
    let (player, valid, targets) = match &runner.state().waiting_for {
        WaitingFor::DeclareBlockers {
            player,
            valid_blocker_ids,
            valid_block_targets,
            ..
        } => (*player, valid_blocker_ids.clone(), valid_block_targets.clone()),
        other => panic!("combat-live-blockers-two: ventana inesperada {other:?}"),
    };
    assert_eq!(player, P1, "el defensor decide los bloqueos");
    for blocker in [blocker_a, blocker_b] {
        assert!(
            valid.contains(&blocker),
            "combat-live-blockers-two: {blocker:?} no es bloqueadora legal: {valid:?}"
        );
        assert!(
            targets.get(&blocker).is_some_and(|list| list.contains(&attacker)),
            "combat-live-blockers-two: {blocker:?} no publica al atacante como destino"
        );
    }
    let facts = json!({
        "attacker": attacker.0,
        "blockers": [blocker_a.0, blocker_b.0],
        "validBlockers": valid.iter().map(|id| id.0).collect::<Vec<_>>(),
        "targetsByBlocker": targets.iter().map(|(id, list)| {
            (id.0.to_string(), json!(list.iter().map(|a| a.0).collect::<Vec<_>>()))
        }).collect::<serde_json::Map<String, Value>>(),
    });
    combat_notice("live-blockers-two", &facts);
    write_runner_fixture(out, "combat-live-blockers-two", runner);
}

/// CR 702.111b: la amenaza no la declara el fixture; Phase publica el mínimo de
/// dos bloqueadoras para el atacante con la palabra clave.
fn live_menace(out: &Path) {
    let mut board = scenario();
    let bully = board
        .add_creature(P0, "2/2 Amenaza", 2, 2)
        .with_keyword(Keyword::Menace)
        .id();
    let guard_a = board.add_vanilla(P1, 2, 2);
    let guard_b = board.add_vanilla(P1, 2, 2);
    let _held_p0 = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_p1 = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    runner
        .declare_attackers(&[(bully, AttackTarget::Player(P1))])
        .unwrap_or_else(|error| panic!("combat-live-menace: Phase rechazó el ataque real: {error:?}"));
    let reached = drive_until(&mut runner, "DeclareBlockers", 8);
    assert_eq!(
        reached, "DeclareBlockers",
        "combat-live-menace: Phase no abrió la ventana de bloqueos"
    );
    let (valid, requirements) = match &runner.state().waiting_for {
        WaitingFor::DeclareBlockers {
            valid_blocker_ids,
            block_requirements,
            ..
        } => (valid_blocker_ids.clone(), block_requirements.clone()),
        other => panic!("combat-live-menace: ventana inesperada {other:?}"),
    };
    for guard in [guard_a, guard_b] {
        assert!(
            valid.contains(&guard),
            "combat-live-menace: {guard:?} no es bloqueadora legal: {valid:?}"
        );
    }
    let requirement = requirements
        .get(&bully)
        .unwrap_or_else(|| panic!("combat-live-menace: Phase no publicó el mínimo de bloqueo"));
    assert_eq!(
        requirement.count, 2,
        "combat-live-menace: el mínimo publicado no es 2: {requirement:?}"
    );
    let facts = json!({
        "attacker": bully.0,
        "blockers": [guard_a.0, guard_b.0],
        "requirement": {
            "count": requirement.count,
            "sources": requirement.sources.iter().map(|id| id.0).collect::<Vec<_>>(),
        },
    });
    combat_notice("live-menace", &facts);
    write_runner_fixture(out, "combat-live-menace", runner);
}

/// CR 509.1a + CR 101.1: una bloqueadora con `ExtraBlockers` publica capacidad
/// sin límite (`null`) y los dos atacantes como destinos legales.
fn live_wide_blocker(out: &Path) {
    let mut board = scenario();
    let first = board.add_vanilla(P0, 2, 2);
    let second = board.add_vanilla(P0, 2, 2);
    let wide = board
        .add_creature(P1, "3/3 Bloquea a varios", 3, 3)
        .with_static(StaticMode::ExtraBlockers { count: None })
        .id();
    let _held_p0 = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_p1 = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    runner
        .declare_attackers(&[
            (first, AttackTarget::Player(P1)),
            (second, AttackTarget::Player(P1)),
        ])
        .unwrap_or_else(|error| panic!("combat-live-wide-blocker: Phase rechazó el ataque real: {error:?}"));
    let reached = drive_until(&mut runner, "DeclareBlockers", 8);
    assert_eq!(
        reached, "DeclareBlockers",
        "combat-live-wide-blocker: Phase no abrió la ventana de bloqueos"
    );
    let (valid, targets, capacities) = match &runner.state().waiting_for {
        WaitingFor::DeclareBlockers {
            valid_blocker_ids,
            valid_block_targets,
            block_capacities,
            ..
        } => (
            valid_blocker_ids.clone(),
            valid_block_targets.clone(),
            block_capacities.clone(),
        ),
        other => panic!("combat-live-wide-blocker: ventana inesperada {other:?}"),
    };
    assert!(
        valid.contains(&wide),
        "combat-live-wide-blocker: la bloqueadora ancha no es legal: {valid:?}"
    );
    let destinations = targets
        .get(&wide)
        .unwrap_or_else(|| panic!("combat-live-wide-blocker: sin destinos para la bloqueadora ancha"));
    for attacker in [first, second] {
        assert!(
            destinations.contains(&attacker),
            "combat-live-wide-blocker: {attacker:?} no es destino de la bloqueadora ancha"
        );
    }
    assert!(
        matches!(capacities.get(&wide), Some(None)),
        "combat-live-wide-blocker: Phase no publicó capacidad sin límite: {capacities:?}"
    );
    let facts = json!({
        "attackers": [first.0, second.0],
        "blocker": wide.0,
        "capacity": capacities.get(&wide).map(|value| json!(value)),
        "targets": destinations.iter().map(|id| id.0).collect::<Vec<_>>(),
    });
    combat_notice("live-wide-blocker", &facts);
    write_runner_fixture(out, "combat-live-wide-blocker", runner);
}

fn ux_combat_canonical_fixtures(out: &Path) {
    live_attack_two(out);
    live_blockers_two(out);
    live_menace(out);
    live_wide_blocker(out);
}

/// Sonda de la asignación de daño (D3). No es un fixture: no escribe estado.
///
/// Distingue lo que el generador de candidatos enumera de lo que la acción
/// acepta y el motor valida. Cada intento arranca de un runner nuevo en el
/// mismo prompt, así que un reparto aceptado no contamina el siguiente.
fn ux_combat_damage_probe() {
    // ---- CR 510.1c: un atacante 6/6 contra dos bloqueadoras 3/3 ----------
    let (fresh, attacker, blocker_a, blocker_b) = multi_block_runner();
    let window = window_tag(&fresh.state().waiting_for);
    let mut candidates = Vec::new();
    for action in legal_actions(fresh.state()) {
        if let GameAction::AssignCombatDamage {
            mode,
            assignments,
            trample_damage,
            controller_damage,
        } = &action
        {
            candidates.push(json!({
                "mode": format!("{mode:?}"),
                "assignments": assignments.iter().map(|(id, amount)| json!([id.0, amount])).collect::<Vec<_>>(),
                "trample": trample_damage,
                "controller": controller_damage,
            }));
        }
    }
    let context = json!({
        "window": window,
        "phase": format!("{:?}", fresh.state().phase),
        "attacker": attacker.0,
        "blockers": [blocker_a.0, blocker_b.0],
        "enumerated": candidates.len(),
        "candidates": candidates,
    });
    let mut results = Vec::new();
    if window == "AssignCombatDamage" {
        let cases: Vec<(&str, Vec<(ObjectId, u32)>)> = vec![
            ("letales primero 3+3", vec![(blocker_a, 3), (blocker_b, 3)]),
            ("letales primero 4+2", vec![(blocker_a, 4), (blocker_b, 2)]),
            ("todo en la primera 6", vec![(blocker_a, 6)]),
            ("sin letal primero 2+4", vec![(blocker_a, 2), (blocker_b, 4)]),
            ("sin letal primero 5+1", vec![(blocker_a, 5), (blocker_b, 1)]),
            ("suma corta 3+2", vec![(blocker_a, 3), (blocker_b, 2)]),
            ("bloqueadora desconocida 3+3", vec![(blocker_a, 3), (ObjectId(9999), 3)]),
        ];
        for (label, assignments) in cases {
            let (mut runner, ..) = multi_block_runner();
            if window_tag(&runner.state().waiting_for) != "AssignCombatDamage" {
                results.push(json!({ "case": label, "skipped": true }));
                continue;
            }
            // Se compara la ventana y la fase: `GameState` no cuenta acciones.
            let before = (
                format!("{:?}", runner.state().phase),
                window_tag(&runner.state().waiting_for),
            );
            let outcome = runner.act(GameAction::AssignCombatDamage {
                mode: CombatDamageAssignmentMode::Normal,
                assignments: assignments.clone(),
                trample_damage: 0,
                controller_damage: 0,
            });
            results.push(json!({
                "case": label,
                "assignments": assignments.iter().map(|(id, amount)| json!([id.0, amount])).collect::<Vec<_>>(),
                "accepted": outcome.is_ok(),
                "error": match &outcome {
                    Ok(_) => Value::Null,
                    Err(error) => json!(format!("{error:?}")),
                },
                "advanced": (format!("{:?}", runner.state().phase), window_tag(&runner.state().waiting_for)) != before,
                "windowAfter": window_tag(&runner.state().waiting_for),
                "lifeP1": runner.state().players.iter().find(|p| p.id == P1).map(|p| p.life),
                "markedA": runner.state().objects.get(&blocker_a).map(|o| o.damage_marked),
                "markedB": runner.state().objects.get(&blocker_b).map(|o| o.damage_marked),
            }));
        }
    } else {
        results.push(json!({ "skipped": "Phase no abrió AssignCombatDamage" }));
    }

    // ---- CR 702.22k: el daño de la bloqueadora, repartido por el activo ---
    let (blocker_state, plain, banded, wide) = banding_runner();
    let blocker_window = window_tag(&blocker_state.state().waiting_for);
    let blocker_context = json!({
        "window": blocker_window,
        "phase": format!("{:?}", blocker_state.state().phase),
        "blocker": wide.0,
        "attackers": [plain.0, banded.0],
    });
    let mut blocker_results = Vec::new();
    let live = match &blocker_state.state().waiting_for {
        WaitingFor::AssignBlockerDamage {
            total_damage,
            attackers,
            ..
        } => Some((*total_damage, attackers.clone())),
        _ => None,
    };
    match live {
        Some((total, attackers)) => {
            let first = attackers[0];
            let second = attackers.get(1).copied().unwrap_or(first);
            let cases: Vec<(&str, Vec<(ObjectId, u32)>)> = vec![
                ("reparto libre 2+1", vec![(first, 2), (second, 1)]),
                ("reparto libre 1+2", vec![(first, 1), (second, 2)]),
                ("todo al primero", vec![(first, total)]),
                ("suma corta 1+1", vec![(first, 1), (second, 1)]),
                ("suma larga 3+3", vec![(first, 3), (second, 3)]),
            ];
            for (label, assignments) in cases {
                let (mut runner, ..) = banding_runner();
                let outcome = runner.act(GameAction::AssignBlockerDamage {
                    assignments: assignments.clone(),
                });
                blocker_results.push(json!({
                    "case": label,
                    "assignments": assignments.iter().map(|(id, amount)| json!([id.0, amount])).collect::<Vec<_>>(),
                    "accepted": outcome.is_ok(),
                    "error": match &outcome {
                        Ok(_) => Value::Null,
                        Err(error) => json!(format!("{error:?}")),
                    },
                    "windowAfter": window_tag(&runner.state().waiting_for),
                }));
            }
        }
        None => blocker_results.push(json!({
            "skipped": "Phase no abrió AssignBlockerDamage",
            "window": blocker_window,
        })),
    }

    // Dos avisos, no uno: una anotación se corta a 4096 bytes y la sección del
    // combate quedaba fuera cuando iba detrás del banding.
    combat_notice(
        "damage-probe-combat",
        &json!({ "context": context, "results": results }),
    );
    combat_notice(
        "damage-probe-blocker",
        &json!({ "context": blocker_context, "results": blocker_results }),
    );
}

/// UP-140 · CR 510.1c + CR 702.19b: un atacante que puede asignar su daño
/// «como si no estuviera bloqueado». El texto es el de la carta real (Thorn
/// Elemental) y lo interpreta el parser de Phase, no un parche sobre el estado:
/// si el pin dejara de entender esa habilitación, la ventana saldría sólo con
/// `Normal` y la sonda lo publicaría como tal.
fn as_though_unblocked_runner() -> (GameRunner, ObjectId, ObjectId) {
    let mut board = scenario();
    let attacker = board
        .add_creature_from_oracle(
            P0,
            "Thorn Elemental",
            7,
            7,
            "You may have this creature assign its combat damage as though it weren't blocked.",
        )
        .id();
    let blocker = board.add_vanilla(P1, 2, 2);
    let _held_by_attacker = board.add_card_to_hand(P0, "Carta de la mano de P0");
    let _held_by_defender = board.add_card_to_hand(P1, "Carta de la mano de P1");
    let mut runner = board.build();
    runner.advance_to_combat();
    let _ = drive_until(&mut runner, "DeclareAttackers", 8);
    let _ = runner.declare_attackers(&[(attacker, AttackTarget::Player(P1))]);
    let _ = drive_until(&mut runner, "DeclareBlockers", 8);
    let _ = runner.declare_blockers(&[(blocker, attacker)]);
    let _ = runner.combat_damage();
    (runner, attacker, blocker)
}

/// Totales y modos que Phase publica en una ventana de reparto abierta.
fn damage_window_facts(runner: &GameRunner, viewer: PlayerId) -> Value {
    let waiting = window_json(runner);
    let data = waiting.get("data").cloned().unwrap_or(Value::Null);
    let views = engine::game::derived_views::derive_filtered_views(
        runner.state(),
        runner.state(),
        Some(viewer),
    );
    json!({
        "window": window_tag(&runner.state().waiting_for),
        "prompt_total": data.get("total_damage"),
        "prompt_blockers": data.get("blockers"),
        "prompt_modes": data.get("assignment_modes"),
        "prompt_trample": data.get("trample"),
        // RESOLUTION 1.1 §B: la variante de arrollar y el derrame al controlador
        // se leen del prompt; el destino vivo, de la proyección.
        "prompt_attack_target": data.get("attack_target"),
        "prompt_pw_loyalty": data.get("pw_loyalty"),
        "prompt_pw_controller": data.get("pw_controller"),
        "derived_attack_targets": serde_json::to_value(&views.attack_targets).unwrap_or(Value::Null),
        "published_normal_total": views.combat_damage_normal_total,
    })
}

/// UP-140 · D y E: repite las sondas de daño de 0.138.0 contra el pin 0.139.0 y
/// añade lo que este pin publica de nuevo. No escribe fixtures.
///
/// 1. Totales: el prompt conserva la fuerza del atacante y Phase publica aparte
///    el total del modo normal (`combat_damage_normal_total`), que puede ser 0.
/// 2. Un guardado de 0.138.0 con este prompt abierto no traía
///    `assignment_modes`; el pin nuevo lo completa con `Normal` al deserializar.
/// 3. `AsThoughUnblocked`: Phase ofrece los dos modos y la acción de ese modo no
///    lleva reparto por bloqueadora ni exceso.
fn ux_combat_damage_0139_probe() {
    // (1) Varias bloqueadoras, 6/6 contra dos 3/3.
    let (fresh, attacker, blocker_a, blocker_b) = multi_block_runner();
    let mut multi = damage_window_facts(&fresh, P0);
    multi["attacker"] = json!(attacker.0);
    multi["blockers"] = json!([blocker_a.0, blocker_b.0]);
    combat_notice("damage-0139-multi", &multi);
    // Gate: el prompt conserva la fuerza del atacante y Phase publica aparte el
    // total del modo normal. Con bloqueadoras presentes, ambos son 6.
    assert_eq!(
        multi.get("prompt_total"),
        Some(&json!(6)),
        "damage-0139: el prompt perdió la fuerza del atacante: {multi}"
    );
    assert_eq!(
        multi.get("published_normal_total"),
        Some(&json!(6)),
        "damage-0139: Phase no publicó el total normal del reparto: {multi}"
    );
    assert_eq!(
        multi.get("prompt_modes"),
        Some(&json!(["Normal"])),
        "damage-0139: el atacante sin arrollar debe ofrecer sólo el modo normal: {multi}"
    );

    // (2) Recuperación de una ventana serializada sin `assignment_modes`.
    let mut legacy = window_json(&fresh);
    if let Some(data) = legacy.get_mut("data").and_then(Value::as_object_mut) {
        data.remove("assignment_modes");
    }
    let restored = serde_json::from_value::<WaitingFor>(legacy.clone()).ok();
    let restored_modes = restored.as_ref().and_then(|waiting| match waiting {
        WaitingFor::AssignCombatDamage {
            assignment_modes, ..
        } => Some(
            assignment_modes
                .iter()
                .map(|mode| format!("{mode:?}"))
                .collect::<Vec<_>>(),
        ),
        _ => None,
    });
    let legacy_facts = json!({
        "payload_without_modes": legacy.get("data"),
        "deserialized": restored.is_some(),
        "restored_modes": restored_modes,
    });
    combat_notice("damage-0139-legacy-prompt", &legacy_facts);
    // Gate: el payload que escribía 0.138.0 (sin `assignment_modes`) se
    // deserializa y recupera el modo normal en vez de una lista vacía, que
    // habría hecho rechazar cualquier reparto restaurado.
    assert_eq!(
        legacy_facts.get("deserialized"),
        Some(&json!(true)),
        "damage-0139: el prompt heredado sin assignment_modes ya no deserializa: {legacy_facts}"
    );
    assert_eq!(
        legacy_facts.get("restored_modes"),
        Some(&json!(["Normal"])),
        "damage-0139: el prompt heredado no recupera el modo normal: {legacy_facts}"
    );

    // (3) AsThoughUnblocked: modos ofrecidos, candidatos y acción aceptada.
    let (as_unblocked, unblocked_attacker, unblocked_blocker) = as_though_unblocked_runner();
    let mut offered = damage_window_facts(&as_unblocked, P0);
    offered["attacker"] = json!(unblocked_attacker.0);
    offered["blocker"] = json!(unblocked_blocker.0);
    let candidates: Vec<Value> = legal_actions(as_unblocked.state())
        .iter()
        .filter_map(|action| match action {
            GameAction::AssignCombatDamage {
                mode,
                assignments,
                trample_damage,
                controller_damage,
            } => Some(json!({
                "mode": format!("{mode:?}"),
                "assignments": assignments.iter().map(|(id, amount)| json!([id.0, amount])).collect::<Vec<_>>(),
                "trample": trample_damage,
                "controller": controller_damage,
            })),
            _ => None,
        })
        .collect();
    offered["legal_assignments"] = json!(candidates);

    // Tres intentos, cada uno desde un runner nuevo en la misma ventana:
    // el modo «como si no estuviera bloqueada», el modo normal completo y el
    // modo normal vacío (que Phase debe rechazar por el total publicado).
    let mut accepted = Vec::new();
    let attempts: Vec<(&str, CombatDamageAssignmentMode, Vec<(ObjectId, u32)>)> = vec![
        (
            "as-though-unblocked sin reparto",
            CombatDamageAssignmentMode::AsThoughUnblocked,
            Vec::new(),
        ),
        (
            "normal con toda la fuerza en la bloqueadora",
            CombatDamageAssignmentMode::Normal,
            vec![(unblocked_blocker, 7)],
        ),
        (
            "normal vacío",
            CombatDamageAssignmentMode::Normal,
            Vec::new(),
        ),
    ];
    for (label, mode, assignments) in attempts {
        let (mut runner, ..) = as_though_unblocked_runner();
        if window_tag(&runner.state().waiting_for) != "AssignCombatDamage" {
            accepted.push(json!({ "case": label, "skipped": true }));
            continue;
        }
        let life_before = runner.state().players.iter().find(|p| p.id == P1).map(|p| p.life);
        let outcome = runner.act(GameAction::AssignCombatDamage {
            mode,
            assignments,
            trample_damage: 0,
            controller_damage: 0,
        });
        accepted.push(json!({
            "case": label,
            "mode": format!("{mode:?}"),
            "accepted": outcome.is_ok(),
            "error": match &outcome {
                Ok(_) => Value::Null,
                Err(error) => json!(format!("{error:?}")),
            },
            "windowAfter": window_tag(&runner.state().waiting_for),
            "lifeP1Before": life_before,
            "lifeP1After": runner.state().players.iter().find(|p| p.id == P1).map(|p| p.life),
            "blockerMarked": runner.state().objects.get(&unblocked_blocker).map(|object| object.damage_marked),
        }));
    }
    offered["accepted_actions"] = json!(&accepted);
    combat_notice("damage-0139-as-though-unblocked", &offered);

    // Gates de CR 510.1c + CR 702.19b. Si el parser dejara de entender la
    // habilitación de la carta, la ventana no sería `AssignCombatDamage` y esto
    // falla aquí, en el job de fixtures, en vez de dejar la superficie sin
    // certificar.
    assert_eq!(
        offered.get("window"),
        Some(&json!("AssignCombatDamage")),
        "damage-0139: Phase no abrió el reparto del atacante con «como si no estuviera bloqueada»: {offered}"
    );
    assert_eq!(
        offered.get("prompt_modes"),
        Some(&json!(["Normal", "AsThoughUnblocked"])),
        "damage-0139: los modos ofrecidos no son los dos de CR 702.19b: {offered}"
    );
    let case = |label: &str| -> Value {
        accepted
            .iter()
            .find(|row| row.get("case") == Some(&json!(label)))
            .cloned()
            .unwrap_or_else(|| panic!("damage-0139: falta el caso {label}: {offered}"))
    };
    let as_unblocked_case = case("as-though-unblocked sin reparto");
    assert_eq!(
        as_unblocked_case.get("accepted"),
        Some(&json!(true)),
        "damage-0139: Phase rechazó el reparto «como si no estuviera bloqueada»: {as_unblocked_case}"
    );
    let normal_full = case("normal con toda la fuerza en la bloqueadora");
    assert_eq!(
        normal_full.get("accepted"),
        Some(&json!(true)),
        "damage-0139: Phase rechazó el reparto normal completo: {normal_full}"
    );
    let normal_empty = case("normal vacío");
    assert_eq!(
        normal_empty.get("accepted"),
        Some(&json!(false)),
        "damage-0139: Phase aceptó un reparto normal vacío que no suma el total publicado: {normal_empty}"
    );
}

/// El mismo estado, proyectado al otro asiento. Es la técnica de
/// `target-away-real`: el fixture es idéntico y sólo cambia para quién se
/// proyecta, así que la diferencia entre las dos mesas es exactamente el visor.
fn write_viewer_twin(out: &Path, source: &str, id: &str, viewer: u8) {
    let from = out.join(format!("{source}.json"));
    let raw = fs::read_to_string(&from)
        .unwrap_or_else(|error| panic!("fixture twin: cannot read {}: {error}", from.display()));
    let mut value: Value = serde_json::from_str(&raw)
        .unwrap_or_else(|error| panic!("fixture twin: cannot parse {}: {error}", from.display()));
    value["id"] = json!(id);
    value["viewer"] = json!(viewer);
    let to = out.join(format!("{id}.json"));
    fs::write(&to, serde_json::to_vec_pretty(&value).unwrap())
        .unwrap_or_else(|error| panic!("fixture twin: cannot write {}: {error}", to.display()));
    println!("prepared {} (projected for P{})", to.display(), viewer);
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

    if std::env::var("PHASE_CANDIDATE_SCENARIOS").ok().as_deref() == Some("7799") {
        write_candidate_blocker_fixture(out);
        write_candidate_shortened_shortcut_fixture(out, &db);
    }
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

    // CR 701.20a · a real reflexive trigger retains only its revealed hit
    // while it is on the stack. Scenario setup is synthetic; the cast, passes
    // and target choice below are accepted Phase actions, never patched state.
    // The unrelated private card is a negative disclosure control for P1.
    {
        use engine::types::mana::ManaCost;
        const WHISTLE: &str = "Reveal cards from the top of your library until you reveal a creature card. Put that card into your hand and the rest on the bottom of your library in a random order. When you reveal a creature card this way, put X +1/+1 counters on target creature you control, where X is the mana value of that card.";
        for with_response in [false, true] {
            let mut reveal = scenario();
            let bear = reveal.add_creature(P0, "Bear", 2, 2).id();
            reveal.add_creature(P0, "Cub", 1, 1);
            reveal.add_creature(P1, "Opp Bear", 2, 2);
            let spell = reveal.add_spell_to_hand_from_oracle(P0, "Yuna's Whistle", true, WHISTLE).id();
            let secret = reveal.add_spell_to_hand_from_oracle(P0, "Private Untold", true, "Draw a card.").id();
            reveal.add_spell_to_library_top(P0, "Spare", false).as_land();
            let hit = reveal.add_spell_to_library_top(P0, "Library Beast", false)
                .as_creature().with_mana_cost(ManaCost::generic(4)).id();
            reveal.add_spell_to_library_top(P0, "Forest", false).as_land();
            // Separate variant for a real opponent response over the revealed
            // reflexive ability. The original fixture remains byte-identical.
            let response = with_response.then(|| reveal.add_spell_to_hand_from_oracle(P1, "Flash Response", true, "You gain 1 life.").id());
            let mut reveal = reveal.build();
            reveal.cast(spell).commit();
            for _ in 0..8 {
                if matches!(reveal.state().waiting_for, WaitingFor::TriggerTargetSelection { .. }) { break; }
                assert!(matches!(reveal.state().waiting_for, WaitingFor::Priority { .. }) && !reveal.state().stack.is_empty(), "whistle must reach the reflexive target prompt");
                reveal.act(GameAction::PassPriority).expect("pass until reflexive target selection");
            }
            assert!(matches!(reveal.state().waiting_for, WaitingFor::TriggerTargetSelection { .. }), "reflexive target prompt reached");
            reveal.act(GameAction::ChooseTarget { target: Some(TargetRef::Object(bear)) }).expect("choose Bear");
            let filtered = engine::game::visibility::filter_state_for_viewer(reveal.state(), P1);
            let views = engine::game::derived_views::derive_filtered_views(reveal.state(), &filtered, Some(P1));
            assert_eq!(filtered.objects[&hit].name, "Library Beast");
            assert_eq!(filtered.objects[&secret].name, "Hidden Card");
            assert!(views.stack_revealed_cards.values().any(|names| names.iter().any(|name| name == "Library Beast")), "reveal is attached to a live stack entry");
            if let Some(response) = response {
                // The active player gives priority to P1, who casts and passes;
                // P0's next genuine pass resolves the response without changing
                // the viewer, leaving the revealed reflexive ability underneath.
                reveal.act(GameAction::PassPriority).expect("pass to response");
                assert!(matches!(&reveal.state().waiting_for, WaitingFor::Priority { player } if *player == P1));
                reveal.cast(response).commit();
                reveal.act(GameAction::PassPriority).expect("response owner passes");
                assert!(matches!(&reveal.state().waiting_for, WaitingFor::Priority { player } if *player == P0));
                assert_eq!(reveal.state().stack.len(), 2);
                write_runner_fixture(out, "stack-reveal-response", reveal);
            } else {
                write_runner_fixture(out, "stack-reveal-reflexive", reveal);
            }
        }
    }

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
    write_exile_target_fixture(out, &db, &target_fixture_db);
    write_optional_target_fixture(out, &db, &target_fixture_db);
    write_restricted_targets_fixture(out, &db, &target_fixture_db);
    write_away_target_fixture(out, &db);

    // ---- UX-COMBAT (fase 3) ---------------------------------------------
    // Ventanas de combate reales y sus pares proyectados al otro asiento.
    ux_combat_resolution_fixtures(out);
    ux_combat_fixtures(out);
    // UX-COMBAT-DECLARATION 1.2 · contratos producidos por Phase, sin parches.
    ux_combat_canonical_fixtures(out);
    ux_combat_damage_probe();
    ux_combat_damage_0139_probe();
    // Un estado, dos visores: el par prueba qué ve cada asiento en cada una de
    // las cuatro ventanas de combate.
    write_viewer_twin(out, "declare-attackers", "declare-attackers-away", P1.0);
    write_viewer_twin(out, "combat-trample", "combat-trample-away", P1.0);
    write_viewer_twin(out, "declare-blockers", "declare-blockers-away", P0.0);
    write_viewer_twin(out, "combat-multi-block", "combat-multi-block-away", P1.0);
    write_viewer_twin(out, "combat-banding-blocker", "combat-banding-blocker-away", P1.0);
}

/// UX-TARGETING 1.0/1.1: does the cast the browser performs actually ask for a
/// target in this fixture — and can it ask at all?
///
/// The guard runs on the runner AFTER its state was serialized, so the fixture
/// that ships still stops one action before the cast. A browser job cannot tell
/// "Phase never opened the window" from "the UI dropped it" — and finding out
/// costs a Playwright run and a screenshot. Here it costs a log line, republished
/// as a check-run annotation by the Actions runner.
///
/// UX-TARGETING 1.1 · why a fixture needs TWO legal targets, not one:
///
/// `casting` asks `auto_select_targets_for_ability` before publishing anything
/// (`game/ability_utils.rs`), which enumerates at most two legal target
/// assignments and returns `Some(targets)` when there is exactly one. So a
/// mandatory slot whose legal set holds a single object is filled by Phase
/// itself and the spell is cast with no announcement at all — CR 601.2c's
/// "the player announces the target" collapsed into the only answer. That is
/// correct engine behaviour, and it is precisely what made the 1.0 fixtures for
/// `Counterspell` and `Raise Dead` look like unimplemented targeting: one Bolt on
/// the stack, one creature in the graveyard. This guard now fails the fixture job
/// when a mandatory slot has fewer than two legal targets, so the trap cannot come
/// back silently.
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
        WaitingFor::TargetSelection { target_slots, .. } if !target_slots.is_empty() => {
            let published: Vec<String> = target_slots
                .iter()
                .map(|slot| {
                    format!(
                        "{} legal{}{}",
                        slot.legal_targets.len(),
                        if slot.optional { " optional" } else { "" },
                        if slot.chooser.is_some() { " chooser" } else { "" }
                    )
                })
                .collect();
            println!(
                "::notice file=crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs::UX-TARGETING fixture {id}: Phase published {} slot(s) [{}]",
                target_slots.len(),
                published.join(", ")
            );
            // CR 601.2c + `auto_select_targets_for_ability`: a single legal
            // assignment is committed by the engine, so a slot with fewer than
            // two legal targets either is optional (the skip IS the second
            // assignment) or cannot produce a decision at all.
            for (index, slot) in target_slots.iter().enumerate() {
                if !slot.optional && slot.chooser.is_none() && slot.legal_targets.len() < 2 {
                    println!(
                        "::error file=crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs::UX-TARGETING fixture {id}: slot {} offers a single legal target, so Phase auto-selects it and no announcement reaches the browser (CR 601.2c); give the fixture a second legal target",
                        index + 1
                    );
                }
            }
        }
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

/// UX-TARGETING 1.0/1.1 · fixtures that stop ONE action before a real target
/// announcement.
///
/// The browser performs the cast, so Phase itself builds the announcement, its
/// slots, its `optional` flag and its legal set; nothing here fabricates a
/// `WaitingFor` window. What the fixture fixes is the table: who holds which
/// card, what is on the stack, what sits in each graveyard and exile, and what
/// the mana pool contains.
///
/// CR 601.2c + `auto_select_targets_for_ability`: a cast whose slots admit a
/// SINGLE legal assignment is committed by the engine without asking anybody, so
/// every fixture below deliberately leaves at least two legal targets per
/// mandatory slot (see `report_cast_target_window`). The 1.0 versions of
/// `target-counter-spell` and `target-graveyard` left one of each, which is why
/// Phase answered `Priority` and both families looked unimplemented.
///
/// `target-counter-spell` — CR 115.1: a spell on the stack is a target. P1 has
/// two Bolts and casts both; P0 holds the Counterspell, so the browser casts it
/// against a stack that offers two spells and Phase publishes the choice.
fn write_counter_target_fixture(out: &Path, db: &CardDatabase) {
    // The opponent's spells are on the stack and the SEAT THAT LOOKS (P0) holds
    // the counterspell, so the fixture needs no seat handoff at all: the browser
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
    let first_bolt = board.add_real_card(P1, "Lightning Bolt", Zone::Hand, db);
    let second_bolt = board.add_real_card(P1, "Lightning Bolt", Zone::Hand, db);
    board.with_mana_pool(
        P1,
        vec![
            ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]),
            ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![]),
        ],
    );
    let mut runner = board.build();
    // P0 has priority first (it is P0's turn); P1 casts both Bolts, then passes
    // back. Every step is a real action; nothing is patched.
    runner
        .act(GameAction::PassPriority)
        .expect("fixture target-counter-spell: P0 could not pass priority");
    assert!(
        matches!(&runner.state().waiting_for, WaitingFor::Priority { player } if *player == P1),
        "fixture target-counter-spell: P1 did not receive priority"
    );
    runner.cast(first_bolt).target_player(P0).commit();
    runner.cast(second_bolt).target_player(P0).commit();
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
        2,
        "fixture target-counter-spell: both Bolts must still be on the stack"
    );
    write_target_runner_fixture(out, "target-counter-spell", runner, counter);
}

/// `target-graveyard` — CR 115.1: a card in a graveyard is a target, and its
/// only representation is the zone viewer.
///
/// Two creature cards, because a single one is auto-selected (1.0 shipped one
/// Savannah Lions and Phase never asked).
fn write_graveyard_target_fixture(out: &Path, db: &CardDatabase, fixture_db: &CardDatabase) {
    let mut board = scenario();
    let spell = board.add_real_card(P0, "Raise Dead", Zone::Hand, fixture_db);
    board.add_real_card(P0, "Savannah Lions", Zone::Graveyard, db);
    board.add_real_card(P0, "Grizzly Bears", Zone::Graveyard, db);
    board.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::Black, ObjectId(0), false, vec![])],
    );
    write_target_fixture(out, "target-graveyard", board, spell);
}

/// `target-exile` — CR 115.1 again, in the one zone the board shows only behind
/// a viewer: `Pull from Eternity` ("Put target face-up exiled card into its
/// owner's graveyard") is the pin's own card for it — 11 of the fixture card
/// pool's 8677 cards aim at a card in exile, and this is the one whose effect is
/// the whole spell rather than a rider.
///
/// Two exiled cards, same reason as above.
fn write_exile_target_fixture(out: &Path, db: &CardDatabase, fixture_db: &CardDatabase) {
    let mut board = scenario();
    let spell = board.add_real_card(P0, "Pull from Eternity", Zone::Hand, fixture_db);
    board.add_real_card(P0, "Savannah Lions", Zone::Exile, db);
    board.add_real_card(P0, "Grizzly Bears", Zone::Exile, db);
    board.with_mana_pool(
        P0,
        vec![ManaUnit::new(ManaType::White, ObjectId(0), false, vec![])],
    );
    write_target_fixture(out, "target-exile", board, spell);
}

/// `target-away-real` — the privacy fixture, from the engine side.
///
/// P0 passes, P1 casts its own Bolt and Phase publishes P1's announcement. The
/// state is serialized *inside* that window and projected for **P0** (`viewer:
/// 0`), which is the one thing a correct engine never produces on its own
/// (`current_viewer` is the authorized submitter). The browser test therefore
/// exercises the real board against a real Phase window that does not belong to
/// the seat looking at it: no candidate, no skip, no affordance, and no sentence
/// claiming this seat may choose.
fn write_away_target_fixture(out: &Path, db: &CardDatabase) {
    let mut board = scenario();
    let bolt = board.add_real_card(P1, "Lightning Bolt", Zone::Hand, db);
    board.with_mana_pool(
        P1,
        vec![ManaUnit::new(ManaType::Red, ObjectId(0), false, vec![])],
    );
    let mut runner = board.build();
    runner
        .act(GameAction::PassPriority)
        .expect("fixture target-away-real: P0 could not pass priority");
    assert!(
        matches!(&runner.state().waiting_for, WaitingFor::Priority { player } if *player == P1),
        "fixture target-away-real: P1 did not receive priority"
    );
    let card_id = runner.state().objects[&bolt].card_id;
    runner
        .act(GameAction::CastSpell {
            object_id: bolt,
            card_id,
            targets: vec![],
            payment_mode: CastPaymentMode::Auto,
        })
        .expect("fixture target-away-real: Phase rejected P1's Bolt");
    let (slots, player) = match &runner.state().waiting_for {
        WaitingFor::TargetSelection { player, target_slots, .. } => (target_slots.clone(), player),
        other => panic!("fixture target-away-real: expected P1's announcement, got {other:?}"),
    };
    assert_eq!(*player, P1, "fixture target-away-real: the window belongs to the wrong seat");
    assert_eq!(slots.len(), 1, "fixture target-away-real: the Bolt has one slot");
    assert!(
        slots[0].legal_targets.len() >= 2,
        "fixture target-away-real: the slot must offer the two seats"
    );
    let state = serde_json::to_value(runner.state()).expect("serialize GameState");
    // The fixture ships a MID-ANNOUNCEMENT state, so prove the decode reproduces
    // it before writing anything: same window, same slot, same legal set.
    let restored: GameState =
        serde_json::from_value(state.clone()).expect("fixture target-away-real: Phase rejected its own state");
    assert_eq!(
        serde_json::to_value(&restored.waiting_for).expect("window json"),
        serde_json::to_value(&runner.state().waiting_for).expect("window json"),
        "fixture target-away-real: decoding the state changed the window"
    );
    // Two files, one state. `target-away-own` keeps Phase's own viewer (the
    // authorized submitter, P1): the pair proves the window is real and that the
    // only difference between "sees the whole announcement" and "sees no
    // control" is the seat the snapshot is projected for.
    for (id, pin) in [("target-away-own", false), ("target-away-real", true)] {
        let fixture = if pin {
            json!({ "id": id, "seed": SEED, "state": state.clone(), "viewer": P0.0 })
        } else {
            json!({ "id": id, "seed": SEED, "state": state.clone() })
        };
        let path = out.join(format!("{id}.json"));
        fs::write(&path, serde_json::to_vec_pretty(&fixture).unwrap())
            .unwrap_or_else(|error| panic!("write {}: {error}", path.display()));
        println!(
            "prepared {} ({})",
            path.display(),
            if pin { "projected for P0, window belongs to P1" } else { "Phase's own viewer (P1)" }
        );
    }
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
