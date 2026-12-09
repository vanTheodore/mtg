export type PlayerId = number;
export type ObjectId = number;

export interface GameAction {
  type: string;
  data?: Record<string, unknown>;
}

export interface TokenImageRef {
  scryfall_id: string;
  scryfall_oracle_id?: string;
  face_name?: string;
  preset_id: string;
}

export interface TokenArtDescriptor {
  power?: number | null;
  toughness?: number | null;
  colors: string[];
  subtypes: string[];
  keywords?: string[];
  has_abilities: boolean;
}

/** Phase serializes TargetRef as an externally tagged enum: {Player: id} | {Object: id}. */
export type TargetRef = { Player: PlayerId } | { Object: ObjectId };
/** AttackTarget has a tagged wire shape; TargetRef does not. */
export type AttackTarget = { type: 'Player'; data: PlayerId } | { type: 'Planeswalker' | 'Battle'; data: ObjectId };

/**
 * CR 508.1c/d + CR 509.1b/c: per-creature combat requirement as Phase serializes
 * it (`crates/phase-engine/src/game/combat.rs`, `#[serde(tag = "kind")]`).
 *
 * Display-only: each entry is derived by the same predicates that enforce
 * legality, so the interface may badge a card and gate Confirm with it, and must
 * never re-derive it. `sources` names the objects imposing the requirement.
 */
export type CombatRequirement =
  | { kind: 'MustAttack'; defenders?: AttackTarget[]; sources?: ObjectId[] }
  | { kind: 'MustBlock'; sources?: ObjectId[]; attackers?: ObjectId[] }
  | { kind: 'CantAttack'; sources?: ObjectId[] }
  | { kind: 'CantBlock'; sources?: ObjectId[] };

/** CR 702.111b + CR 509.1b: minimum blocker count for one attacker (menace and friends). */
export interface BlockRequirement {
  count: number;
  sources?: ObjectId[];
}

/** One blocker's slot in an `AssignCombatDamage` prompt. */
export interface DamageSlot {
  blocker_id: ObjectId;
  lethal_minimum?: number;
}

/**
 * `WaitingFor::AssignCombatDamage` / `WaitingFor::AssignBlockerDamage` payloads
 * as Phase serializes them (`crates/phase-engine/src/game/combat_damage.rs`),
 * verified against the pin in `docs/UX-COMBAT-RECON.md` §11.
 */
export interface AssignCombatDamageData {
  player?: PlayerId;
  attacker_id?: ObjectId;
  total_damage?: number;
  blockers?: DamageSlot[];
  trample?: string | null;
  defending_player?: PlayerId;
  attack_target?: AttackTarget;
  assignment_modes?: string[];
}

export interface AssignBlockerDamageData {
  player?: PlayerId;
  blocker_id?: ObjectId;
  total_damage?: number;
  attackers?: ObjectId[];
}
export interface TargetProgress {
  current_slot: number;
  selected_slots?: (TargetRef | null)[];
  current_legal_targets: TargetRef[];
}

/**
 * `TargetSelectionSlot` as Phase serializes it
 * (`crates/phase-engine/src/types/game_state.rs`).
 *
 * These are engine facts about ONE instance of the word "target", and each one
 * changes what the interface may say:
 *
 *   - `optional` (CR 115.6): the slot may be left empty. The engine publishes
 *     `ChooseTarget { target: null }` for it — that action, not this flag, is
 *     what makes "sin objetivo" legal.
 *   - `chooser` (CR 601.2c + 115.1): the player who ANNOUNCES this slot when it
 *     is not the spell's controller ("of an opponent's choice").
 *   - `effect_kind` (CR 115.1): what the ability will do to the chosen thing.
 *   - `effect_detail`: the fact `effect_kind` cannot carry (destination,
 *     P/T direction).
 *
 * All four are optional on the wire: older snapshots and prompts that are not a
 * target announcement simply lack them.
 */
export interface TargetSelectionSlot {
  legal_targets?: TargetRef[];
  optional?: boolean;
  chooser?: PlayerId;
  /** Phase's `EffectKind`: a unit tag, serialized as a string or `{ type }`. */
  effect_kind?: unknown;
  /** Phase's `TargetEffectDetail`: `{ type: 'Destination' | 'Modification' | 'None', … }`. */
  effect_detail?: unknown;
}

/**
 * CR 115.1 + CR 109.1: `derived.current_target_kind` classifies the LIVE offer
 * on the object/player axis. Adjacently tagged (`type` + `data`).
 */
export type TargetChoiceKind =
  | { type: 'Players' }
  | { type: 'Objects'; data: { category: TargetObjectCategory } }
  | { type: 'ObjectsAndPlayers'; data: { category: TargetObjectCategory } };

export type TargetObjectCategory =
  | 'Spell'
  | 'Creature'
  | 'Planeswalker'
  | 'NonlandPermanent'
  | 'Permanent'
  | 'Object';
export interface WaitingFor {
  type: string;
  data?: {
    player?: PlayerId;
    selection?: TargetProgress;
    target_slots?: TargetSelectionSlot[];
    mode_labels?: (string | null)[];
    pending_cast?: { object_id: ObjectId; cost: unknown };
    valid_attacker_ids?: ObjectId[];
    valid_attack_targets_by_attacker?: Record<string, AttackTarget[]>;
    /** CR 506.3: every destination the declaration may name, without the per-creature split. */
    valid_attack_targets?: AttackTarget[];
    /** CR 508.1c/d: must-attack / can't-attack, display-only. */
    attacker_constraints?: Record<string, CombatRequirement>;
    must_be_blocked_targets?: Record<string, ObjectId[]>;
    valid_blocker_ids?: ObjectId[];
    valid_block_targets?: Record<string, ObjectId[]>;
    block_requirements?: Record<string, BlockRequirement>;
    /** CR 509.1b/c: must-block / can't-block, display-only. */
    blocker_constraints?: Record<string, CombatRequirement>;
    /** CR 509.1a: how many attackers each blocker may block (`null` = any number). */
    block_capacities?: Record<string, number | null>;
    [key: string]: unknown;
  };
}
/**
 * `CombatState` as Phase serializes it (`crates/phase-engine/src/game/combat.rs`).
 *
 * The bridge forwards the struct unchanged, so the two blocking maps are
 * `blocker_assignments` (attacker → blockers) and `blocker_to_attacker`
 * (blocker → attackers). There is **no** `blockers` field: a client that reads
 * one silently believes no creature ever blocks.
 */
export interface CombatView {
  attackers: { object_id: ObjectId; defending_player: PlayerId; attack_target: AttackTarget; blocked: boolean }[];
  /** attacker id → blocker ids. */
  blocker_assignments?: Record<string, ObjectId[]>;
  /** blocker id → attacker ids. Key presence is what marks a blocking creature (CR 509.1g). */
  blocker_to_attacker?: Record<string, ObjectId[]>;
}
export interface GameObject {
  id: ObjectId;
  card_id: number;
  owner: PlayerId;
  controller: PlayerId;
  zone: string;
  name: string;
  /** Phase object incarnation, when the viewer projection supplies it. */
  incarnation?: number;
  display_visible_to_viewer?: boolean;
  tapped?: boolean;
  face_down?: boolean;
  transformed?: boolean;
  is_token?: boolean;
  is_copy?: boolean;
  summoning_sick?: boolean;
  counters?: Record<string, number> | [string, number][];
  keywords?: unknown[];
  abilities?: unknown[];
  color?: string[];
  flipped?: boolean;
  modal_back_face?: boolean;
  attached_to?: unknown;
  attachments?: ObjectId[];
  power?: number | string | null;
  toughness?: number | string | null;
  damage_marked?: number;
  printed_ref?: { oracle_id: string; face_name: string } | null;
  back_face?: {
    name?: string;
    mana_cost?: unknown;
    card_types?: { core_types?: string[]; subtypes?: string[]; supertypes?: string[] };
  } | null;
  display_source?: string;
  token_image_ref?: TokenImageRef | null;
  token_art?: TokenArtDescriptor | null;
  is_emblem?: boolean;
  emblem_source?: { name: string; printed_ref?: { oracle_id: string; face_name: string } | null } | null;
  card_types?: { core_types?: string[]; subtypes?: string[]; supertypes?: string[] };
  mana_cost?: unknown;
  oracle_text?: string | null;
  [key: string]: unknown;
}

export const ENGINE_PROTOCOL_VERSION = 2 as const;

export interface ManaPoolSummary {
  total: number; white: number; blue: number; black: number; red: number; green: number; colorless: number;
}

export interface GameOutcome { winner: number | null; draw: boolean }

/** Engine-owned auto-pass session, projected only for its owning viewer. */
export type StoredAutoPassMode =
  | { type: 'UntilStackEmpty'; initial_stack_len: number; policy?: string }
  | { type: 'UntilTurnBoundary'; until: 'EndOfCurrentTurn' | 'MyNextTurnStart' };
export type EnginePriorityPassingMode = 'Standard' | 'SkipLowUseWindows' | 'AutoPass' | 'FullControl';
export type EnginePhaseStopScope = 'AllTurns' | 'OwnTurn' | 'OpponentsTurns';
export interface EnginePhaseStop { phase: string; scope: EnginePhaseStopScope }

/** Revealed companion, outside the game until the special action succeeds. */
export interface CompanionInfo {
  card: { card: { name: string; scryfall_oracle_id?: string | null }; count: number };
  used: boolean;
  printing?: unknown;
}

export interface PlayerView {
  id: PlayerId;
  companion?: CompanionInfo | null;
  life: number;
  mana_pool: ManaPoolSummary;
  hand: ObjectId[];
  library_count: number;
  /** Phase viewer-filtered library; hidden members are in canonical, not game order. */
  library?: ObjectId[];
  graveyard: ObjectId[];
  exile: ObjectId[];
  is_eliminated: boolean;
  poison_counters: number;
  energy: number;
  lands_played_this_turn: number;
}

export interface EngineSnapshot {
  ok: true;
  protocol_version?: number;
  viewer: PlayerId;
  seed: number;
  revision: number;
  actions_applied: number;
  outcome?: GameOutcome | null;
  state: {
    turn_number: number;
    active_player: PlayerId;
    priority_player: PlayerId;
    phase: string;
    waiting_for: WaitingFor;
    players: PlayerView[];
    /** Phase filters these maps to the current viewer; other seats never appear. */
    auto_pass?: Record<string, StoredAutoPassMode>;
    phase_stops?: Record<string, EnginePhaseStop[]>;
    priority_passing_modes?: Record<string, EnginePriorityPassingMode>;
    priority_passing_interrupted?: PlayerId[];
    ring_bearer?: Record<string, ObjectId | null>;
    battlefield: ObjectId[];
    stack: unknown[];
    exile: ObjectId[];
    objects: Record<string, GameObject>;
    combat?: CombatView | null;
  };
  derived: Record<string, unknown>;
  /** Minimal viewer-safe authority/presentation fields published by Phase. */
  viewer_interaction?: {
    canSubmit: boolean;
    authorizedSubmitters: PlayerId[];
    autoPassRecommended: boolean;
    passTurnResponseTo?: ObjectId;
    passTurnCancelSeats?: PlayerId[];
  };
  legal: {
    actions: GameAction[];
    spell_costs: Record<string, unknown>;
    by_object: Record<string, GameAction[]>;
  };
  events?: unknown[];
  auto_pass_recommended?: boolean;
  waiting_for?: { type: string };
  metrics: {
    engine_ms?: number;
    legal_ms?: number;
    projection_ms?: number;
    serialize_ms?: number;
    encode_ms?: number;
    wasm_call_ms?: number;
    decode_ms?: number;
    transport_ms?: number;
    svelte_commit_ms?: number;
    presentation_ms?: number;
    event_timing_ms?: number;
    projection_bytes?: number;
    response_bytes?: number;
    objects?: number;
    worker_ms?: number;
    wasm_compile_ms?: number;
    wasm_transfer_bytes?: number;
    wasm_memory_bytes?: number;
  };
}

export interface EngineError {
  ok: false;
  error: string;
  rejected?: boolean;
  code?: string;
  disposition?: string;
  revision?: number;
  expected_revision?: number;
}

export type EngineReply = EngineSnapshot | EngineError;

export interface CardMeta {
  name: string;
  mana_cost?: unknown;
  card_type?: { core_types?: string[]; subtypes?: string[]; supertypes?: string[] };
  power?: unknown;
  toughness?: unknown;
  oracle_text?: string | null;
  oracle_id?: string | null;
}
