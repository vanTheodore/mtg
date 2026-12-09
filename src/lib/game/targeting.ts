/**
 * UX-TARGETING 1.0 · the one place that turns Phase's target announcement into
 * something the interface can say out loud.
 *
 * Authority rules this module obeys, and which are the whole point of it:
 *
 *   1. **Phase decides legality.** A target is offered here only if it appears
 *      in `waiting_for.data.selection.current_legal_targets` *and* Phase
 *      published the matching `ChooseTarget` action. Nothing is derived from
 *      Oracle text, card types or the board.
 *   2. **"Sin objetivo" is an engine answer, not a UI invention.** The skip
 *      affordance exists only when Phase published `ChooseTarget { target: null }`
 *      (`ai_support/mod.rs` pushes it for optional slots only).
 *   3. **No undo, no cancel.** `CancelCast` is accepted by `engine.rs` but
 *      suppressed from `legal_actions` during `TargetSelection`
 *      (`ai_support/candidates.rs`), so this module never builds one.
 *   4. **Silence over guessing.** Metadata the pin does not send (or that this
 *      client cannot resolve) produces `null`, and the panel simply omits the
 *      line.
 */
import type {
  EngineSnapshot,
  GameAction,
  TargetChoiceKind,
  TargetObjectCategory,
  TargetRef,
  TargetSelectionSlot
} from '#lib/engine/types.ts';
import { parseTarget, targetKey, targetLabel, targetWindowPlayer } from './interaction.ts';
import { canDecideFor } from './authority.ts';

export const TARGET_PROMPT_KINDS = ['TargetSelection', 'TriggerTargetSelection'] as const;

export function isTargetPromptKind(kind: unknown): kind is (typeof TARGET_PROMPT_KINDS)[number] {
  return kind === 'TargetSelection' || kind === 'TriggerTargetSelection';
}

/** Phase's `EffectKind` / `TargetEffectDetail` tags are unit tags on the wire. */
export function effectTag(value: unknown): string | null {
  if (typeof value === 'string') return value.trim() ? value : null;
  if (value && typeof value === 'object') {
    const type = (value as { type?: unknown }).type;
    if (typeof type === 'string' && type.trim()) return type;
  }
  return null;
}

const ZONE_NAMES: Record<string, string> = {
  Battlefield: 'el campo de batalla',
  Graveyard: 'el cementerio',
  Exile: 'el exilio',
  Hand: 'la mano',
  Library: 'la biblioteca',
  Stack: 'la pila',
  Command: 'la zona de mando',
  Sideboard: 'el banquillo',
  Ante: 'el ante'
};

/** The payload of `TargetEffectDetail::Destination(zone)`, in any wire shape. */
export function effectDestination(value: unknown): string | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const candidates = [record.data, record.destination, record.zone, record['0']];
  for (const candidate of candidates) {
    const tag = typeof candidate === 'string'
      ? candidate
      : candidate && typeof candidate === 'object'
        ? effectTag(candidate) ?? (candidate as { to?: unknown }).to
        : null;
    if (typeof tag === 'string' && ZONE_NAMES[tag]) return ZONE_NAMES[tag];
  }
  // Some encodings put the zone next to the tag: {"type":"Destination","Graveyard":null}.
  for (const key of Object.keys(record)) {
    if (key !== 'type' && ZONE_NAMES[key] && record[key] != null) return ZONE_NAMES[key];
  }
  return null;
}

/** `TargetEffectDetail::Modification(direction)` — "+2/+2" vs "-2/-2". */
export function effectDirection(value: unknown): 'up' | 'down' | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const raw = record.data ?? record.direction ?? record['0'];
  const tag = typeof raw === 'string' ? raw : effectTag(raw);
  if (tag === 'Up' || tag === 'Increase') return 'up';
  if (tag === 'Down' || tag === 'Decrease') return 'down';
  return null;
}

/**
 * A short, honest sentence of what the ability will do to the chosen thing.
 *
 * The engine's `effect_kind` is a unit tag with 245 variants; only the ones a
 * player can recognise as a verb are named here. Everything else returns
 * `null` and the panel says nothing rather than inventing a rule.
 */
export function targetIntentLabel(kindTag: string | null, detail: unknown): string | null {
  if (!kindTag) return null;
  switch (kindTag) {
    case 'DealDamage':
    case 'DamageAll':
    case 'DamageEachPlayer':
    case 'EachDealsDamageEqualToPower':
    case 'EachSourceDealsDamage':
      return 'Hará daño';
    case 'Destroy':
    case 'DestroyAll':
      return 'Destruirá';
    case 'Exile':
    case 'ExileTop':
      return 'Exiliará';
    case 'Counter':
    case 'CounterAll':
      return 'Contrarrestará';
    case 'Tap':
    case 'TapAll':
      return 'Girará';
    case 'Untap':
    case 'UntapAll':
      return 'Enderezará';
    case 'Pump':
    case 'PumpAll': {
      const direction = effectDirection(detail);
      if (direction === 'up') return 'Aumentará fuerza y resistencia';
      if (direction === 'down') return 'Reducirá fuerza y resistencia';
      return 'Cambiará fuerza y resistencia';
    }
    case 'DoublePT':
    case 'DoublePTAll':
      return 'Duplicará fuerza y resistencia';
    case 'Sacrifice':
      return 'Hará sacrificar';
    case 'Draw':
      return 'Hará robar';
    case 'Discard':
    case 'DiscardCard':
      return 'Hará descartar';
    case 'Mill':
      return 'Molerá';
    case 'GainLife':
      return 'Hará ganar vidas';
    case 'LoseLife':
      return 'Hará perder vidas';
    case 'ChangeZone':
    case 'ChangeZoneAll': {
      const destination = effectDestination(detail);
      return destination ? `Moverá a ${destination}` : 'Moverá de zona';
    }
    case 'GainControl':
    case 'GainControlAll':
      return 'Controlará';
    case 'Bounce':
    case 'BounceAll':
      return 'Devolverá a la mano';
    case 'Fight':
      return 'Hará pelear';
    case 'PutCounter':
    case 'PutCounterAll':
      return 'Pondrá contadores';
    case 'RemoveCounter':
      return 'Quitará contadores';
    case 'Attach':
      return 'Anexará';
    case 'Regenerate':
      return 'Regenerará';
    case 'PreventDamage':
      return 'Prevendrá daño';
    case 'Suspect':
      return 'Marcará como sospechoso';
    case 'Detain':
      return 'Detendrá';
    case 'Goad':
    case 'GoadAll':
      return 'Provocará';
    case 'PhaseOut':
      return 'Fasará fuera';
    default:
      return null;
  }
}

const CATEGORY_LABELS: Record<TargetObjectCategory, string> = {
  Spell: 'Hechizo',
  Creature: 'Criatura',
  Planeswalker: 'Planeswalker',
  NonlandPermanent: 'Permanente que no es tierra',
  Permanent: 'Permanente',
  Object: 'Objeto'
};

/**
 * `derived.current_target_kind` as a short noun for the panel.
 *
 * It describes the OFFERED set, not the card's filter: Phase narrows the offer
 * per slot, so this is what the player can actually click right now.
 */
export function targetChoiceKindLabel(kind: TargetChoiceKind | null): string | null {
  if (!kind) return null;
  switch (kind.type) {
    case 'Players':
      return 'Jugador';
    case 'Objects':
      return CATEGORY_LABELS[kind.data?.category ?? 'Object'] ?? 'Objeto';
    case 'ObjectsAndPlayers':
      return `Objeto o jugador · ${CATEGORY_LABELS[kind.data?.category ?? 'Object'] ?? 'Objeto'}`;
    default:
      return null;
  }
}

/** Parse `derived.current_target_kind` without trusting its shape. */
export function readTargetChoiceKind(derived: Record<string, unknown> | undefined): TargetChoiceKind | null {
  const raw = derived?.current_target_kind;
  if (!raw || typeof raw !== 'object') return null;
  const type = (raw as { type?: unknown }).type;
  if (type === 'Players') return { type: 'Players' };
  if (type === 'Objects' || type === 'ObjectsAndPlayers') {
    const data = (raw as { data?: { category?: unknown } }).data;
    const category = typeof data?.category === 'string' ? (data.category as TargetObjectCategory) : 'Object';
    return { type, data: { category } } as TargetChoiceKind;
  }
  return null;
}

/** Where the announcement comes from: the pending cast, else the top of the stack. */
export function targetingSourceId(snapshot: EngineSnapshot | null): number | null {
  const waiting = snapshot?.state.waiting_for;
  if (!waiting) return null;
  const pending = waiting.data?.pending_cast?.object_id;
  if (typeof pending === 'number') return pending;
  const stack = (snapshot?.state.stack ?? []) as { source_id?: number }[];
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (typeof stack[i]?.source_id === 'number') return stack[i].source_id as number;
  }
  return null;
}

/**
 * A target's name plus the zone it lives in when that zone is not the
 * battlefield: "Lightning Bolt (en la pila)" tells a counter-spell target apart
 * from a permanent with the same name.
 */
export function targetDisplayLabel(target: TargetRef, objects: Record<string, { name?: string; zone?: string }>): string {
  const parsed = parseTarget(target);
  if (!parsed) return 'Sin objetivo';
  if (parsed.kind === 'player') return `Jugador ${parsed.id + 1}`;
  const object = objects[String(parsed.id)];
  const name = object?.name ?? 'objeto';
  const zone = object?.zone;
  if (!zone || zone === 'Battlefield' || zone === 'Stack') return name;
  return `${name} (${ZONE_NAMES[zone] ?? zone})`;
}

export interface TargetChosenView {
  index: number;
  target: TargetRef;
  label: string;
}

export interface TargetingPromptView {
  waitingKind: (typeof TARGET_PROMPT_KINDS)[number];
  /** CR 601.2c: the seat the engine is asking. */
  player: number;
  /** False means this snapshot's viewer must not act; the panel says so only. */
  authorized: boolean;
  sourceId: number | null;
  sourceName: string | null;
  /** `target_slots[current_slot]`, when the pin sent one. */
  slot: TargetSelectionSlot | null;
  slotIndex: number;
  slotCount: number;
  modeLabel: string | null;
  /** What kind of thing is being offered; `null` when Phase did not classify. */
  kindLabel: string | null;
  /** What will happen to the chosen thing; `null` when the pin does not say. */
  intentLabel: string | null;
  effectKind: string | null;
  chosen: TargetChosenView[];
  /** The dispatchable offers, in Phase's order. Never synthesized. */
  choices: { target: TargetRef; action: GameAction; label: string }[];
  /** `ChooseTarget { target: null }` — the engine's own "sin objetivo". */
  skipAction: GameAction | null;
  /** `target_slots[i].optional`, an engine fact independent of the action list. */
  optional: boolean;
  /** CR 115.1: another player announces this slot. */
  chooser: number | null;
  /** True when the slot can be left empty *because Phase offers the action*. */
  canSkip: boolean;
  mustChoose: boolean;
}

/**
 * The full target announcement, or `null` when Phase is not asking for targets.
 *
 * `authorized` is deliberately part of the value instead of being checked by
 * callers: a panel that renders controls for `waiting_for.data.player` someone
 * else would be widening the seat's authority beyond Phase's action list.
 */
export function targetingPrompt(snapshot: EngineSnapshot | null): TargetingPromptView | null {
  const waiting = snapshot?.state.waiting_for;
  if (!snapshot || !waiting || !isTargetPromptKind(waiting.type)) return null;
  const data = waiting.data ?? {};
  const selection = data.selection;
  const slots = Array.isArray(data.target_slots) ? data.target_slots : [];
  const slotIndex = typeof selection?.current_slot === 'number' ? selection.current_slot : 0;
  const slot = slots[slotIndex] ?? null;
  // The seat that owns the window comes from `interaction.ts`, the one place
  // that reads it; `authorized` is that same fact compared with the viewer.
  const player = targetWindowPlayer(snapshot) ?? snapshot.viewer;
  const objects = snapshot.state.objects ?? {};

  const rawChosen = Array.isArray(selection?.selected_slots) ? selection.selected_slots : [];
  const chosen: TargetChosenView[] = [];
  rawChosen.forEach((target, index) => {
    if (!target) return;
    chosen.push({ index, target, label: targetDisplayLabel(target, objects) });
  });

  const actions = (snapshot.legal?.actions ?? []) as GameAction[];
  const chooseActions = actions.filter((action) => action.type === 'ChooseTarget' && action.data);
  const skipAction = chooseActions.find((action) => 'target' in (action.data ?? {}) && action.data!.target === null) ?? null;

  const chosenKeys = new Set(chosen.map((entry) => targetKey(entry.target)));
  const offeredKeys = new Set(
    (Array.isArray(selection?.current_legal_targets) ? selection.current_legal_targets : []).map((target) => targetKey(target))
  );

  const choices: TargetingPromptView['choices'] = [];
  const seen = new Set<string>();
  for (const action of chooseActions) {
    const target = action.data?.target;
    if (!target) continue;
    const key = targetKey(target as TargetRef);
    // The live, narrowed offer is the display order; a target the slot no
    // longer offers (or that this slot already took) is not clickable.
    if (offeredKeys.size && !offeredKeys.has(key)) continue;
    if (chosenKeys.has(key) || seen.has(key)) continue;
    seen.add(key);
    choices.push({ target: target as TargetRef, action, label: targetDisplayLabel(target as TargetRef, objects) });
  }

  const sourceId = targetingSourceId(snapshot);
  const optional = slot?.optional === true;
  const chooser = typeof slot?.chooser === 'number' ? slot.chooser : null;

  return {
    waitingKind: waiting.type as TargetingPromptView['waitingKind'],
    player,
    authorized: canDecideFor(snapshot, player),
    sourceId,
    sourceName: sourceId !== null ? objects[String(sourceId)]?.name ?? null : null,
    slot,
    slotIndex,
    slotCount: slots.length,
    modeLabel: (data.mode_labels?.[slotIndex] ?? null) as string | null,
    kindLabel: targetChoiceKindLabel(readTargetChoiceKind(snapshot.derived)),
    intentLabel: targetIntentLabel(effectTag(slot?.effect_kind ?? null), slot?.effect_detail ?? null),
    effectKind: effectTag(slot?.effect_kind ?? null),
    chosen,
    choices,
    skipAction,
    optional,
    chooser,
    canSkip: skipAction !== null,
    mustChoose: skipAction === null
  };
}

/**
 * The engine action that answers this target, if any.
 *
 * Used by every *surface* (board, stack, seat bar, zone viewer) so a click can
 * never become an action Phase did not publish.
 */
export function targetActionFor(snapshot: EngineSnapshot | null, target: TargetRef): GameAction | undefined {
  const waiting = snapshot?.state.waiting_for;
  if (!snapshot || !waiting || !isTargetPromptKind(waiting.type)) return undefined;
  if (targetingPrompt(snapshot)?.authorized !== true) return undefined;
  const key = targetKey(target);
  return ((snapshot.legal?.actions ?? []) as GameAction[]).find(
    (action) => action.type === 'ChooseTarget' && action.data?.target && targetKey(action.data.target as TargetRef) === key
  );
}

/** True when the offered set contains no object and at least one player. */
export function offeredOnlyPlayers(snapshot: EngineSnapshot | null): boolean {
  const kind = readTargetChoiceKind(snapshot?.derived);
  return kind?.type === 'Players';
}

export { targetLabel };
