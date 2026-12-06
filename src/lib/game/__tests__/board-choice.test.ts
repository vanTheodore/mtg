import { describe, expect, test } from 'bun:test';
import { boardChoiceView, boardChoiceVerb } from '../board-choice.ts';
import type { EngineSnapshot } from '../../engine/types.ts';

const snapshot = (type: string, data: Record<string, unknown>, viewer = 0) =>
  ({ viewer, state: { waiting_for: { type, data }, objects: {} }, legal: { actions: [] } } as unknown as EngineSnapshot);

describe('battlefield choice projection', () => {
  test('projects only Phase battlefield effect intents, with the engine order, actor and bounds', () => {
    const base = { player: 0, cards: [9, 3, 7], count: 2, min_count: 1, up_to: true, zone: 'Battlefield', source_id: 4 };
    for (const [effect, intent] of [
      [{ effect_kind: 'Sacrifice' }, 'sacrifice'],
      [{ destination: 'Hand' }, 'return'],
      [{ destination: 'Exile' }, 'exile'],
      [{ effect_kind: 'Untap' }, 'untap']
    ] as const) {
      expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, ...effect }))).toMatchObject({
        player: 0, eligible: [9, 3, 7], sourceId: 4, intent,
        selection: { type: 'count', min: 1, max: 2, immediate: false }
      });
      expect(boardChoiceVerb(intent)).not.toBe('');
    }
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, effect_kind: 'Sacrifice' }, 1))).toBeNull();
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, zone: 'Graveyard', effect_kind: 'Sacrifice' }))).toBeNull();
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, effect_kind: 'Destroy' }))).toBeNull();
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, count: 9, effect_kind: 'Sacrifice' }))).toBeNull();
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...base, mass_library_order: {}, effect_kind: 'Sacrifice' }))).toBeNull();
  });
  test('a mandatory single effect choice commits directly; optional and keeper choices do not', () => {
    const data = { player: 0, cards: [1, 2], zone: 'Battlefield', effect_kind: 'Sacrifice', count: 1 };
    expect(boardChoiceView(snapshot('EffectZoneChoice', data))?.selection).toEqual({ type: 'count', min: 1, max: 1, immediate: true });
    expect(boardChoiceView(snapshot('EffectZoneChoice', { ...data, up_to: true, min_count: 0 }))?.selection).toEqual({ type: 'count', min: 0, max: 1, immediate: false });
    expect(boardChoiceView(snapshot('KeepExactPermanentsChoice', { player: 0, eligible: [1, 2], required_count: 1 }))?.selection).toEqual({ type: 'count', min: 1, max: 1, immediate: false });
  });
  test('keeper power is an engine-published aggregate, never a cardinality', () => {
    expect(boardChoiceView(snapshot('KeepWithinTotalPowerChoice', { player: 0, eligible: [3, 2], cap: 4 }))).toMatchObject({
      kind: 'keep-power', eligible: [3, 2], intent: 'keep', selection: { type: 'power-at-most', cap: 4 }
    });
    expect(boardChoiceView(null)).toBeNull();
  });
});
