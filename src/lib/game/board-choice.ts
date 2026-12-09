import type { EngineSnapshot, ObjectId, PlayerId } from '../engine/types.ts';
import { canDecideFor } from './authority.ts';
import { keepExactPrompt, keepPowerPrompt, selectFromListPrompt } from './interaction.ts';

/** A view of an engine-published battlefield choice, not another legality engine.
 * The session owns the draft and response; this describes where and how to
 * present it. Unknown effects and non-battlefield zones keep their existing UI. */
export type BoardChoiceView = {
  kind: 'keep-exact' | 'keep-power' | 'effect-zone';
  player: PlayerId;
  eligible: ObjectId[];
  intent: 'keep' | 'sacrifice' | 'return' | 'exile' | 'untap';
  selection: { type: 'count'; min: number; max: number; immediate: boolean }
    | { type: 'power-at-most'; cap: number };
  sourceId: ObjectId | null;
};

export function boardChoiceView(snapshot: EngineSnapshot | null): BoardChoiceView | null {
  if (!snapshot) return null;
  const exact = keepExactPrompt(snapshot);
  if (exact && canDecideFor(snapshot, exact.player)) return {
    kind: 'keep-exact', player: exact.player, eligible: exact.eligible, intent: 'keep',
    selection: { type: 'count', min: exact.minimumCount, max: exact.requiredCount, immediate: false }, sourceId: exact.sourceId
  };
  const power = keepPowerPrompt(snapshot);
  if (power && canDecideFor(snapshot, power.player)) return {
    kind: 'keep-power', player: power.player, eligible: power.eligible, intent: 'keep',
    selection: { type: 'power-at-most', cap: power.cap }, sourceId: power.sourceId
  };
  const waiting = snapshot.state.waiting_for;
  const data = waiting.data;
  const list = selectFromListPrompt(snapshot);
  if (waiting.type !== 'EffectZoneChoice' || data?.zone !== 'Battlefield' || !list || !canDecideFor(snapshot, list.player)) return null;
  const intent = data.effect_kind === 'Sacrifice' && data.destination == null ? 'sacrifice'
    : data.destination === 'Hand' ? 'return'
    : data.destination === 'Exile' ? 'exile'
    : data.effect_kind === 'Untap' ? 'untap' : null;
  if (!intent) return null;
  // Do not infer an immediate gesture from the legacy list parser's clamped
  // fallback if the wire count is missing or exceeds its published pool.
  if (!Number.isInteger(data.count) || (data.count as number) < 0 || data.count !== list.max) return null;
  return { kind: 'effect-zone', player: list.player, eligible: list.cards, intent,
    selection: { type: 'count', min: list.min, max: list.max, immediate: list.min === 1 && list.max === 1 },
    sourceId: list.sourceId };
}

/** The submitted draft is already represented by the direct battlefield
 * interaction. Other engine-published actions remain available separately. */
export function boardChoiceResponseType(choice: BoardChoiceView): 'ChooseKeptPermanents' | 'ChooseKeptCreatures' | 'SelectCards' {
  return choice.kind === 'keep-exact' ? 'ChooseKeptPermanents'
    : choice.kind === 'keep-power' ? 'ChooseKeptCreatures' : 'SelectCards';
}

export function boardChoiceHasExtraActions(choice: BoardChoiceView, actions: readonly { type: string }[]): boolean {
  const response = boardChoiceResponseType(choice);
  return actions.some(action => action.type !== response);
}

export function boardChoiceVerb(intent: BoardChoiceView['intent']): string {
  return { keep: 'conservar', sacrifice: 'sacrificar', return: 'devolver a la mano', exile: 'exiliar', untap: 'enderezar' }[intent];
}
