import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot, GameObject } from '#lib/engine/types.ts';
import { handWingObjects } from './hand-wings.ts';

function fixture() {
  const obj = (id: number, owner: number, zone: string, abilities: unknown[] = []) => ({ id, owner, controller: owner, name: `${id}`, zone, abilities }) as GameObject;
  return { viewer: 0, derived: {}, state: { players: [{ graveyard: [3, 4, 5] }, { graveyard: [6] }], exile: [1, 2], objects: {
    '1': obj(1, 0, 'Exile'), '2': obj(2, 1, 'Exile'), '3': obj(3, 0, 'Graveyard'),
    '4': obj(4, 0, 'Graveyard'), '5': obj(5, 0, 'Graveyard', [{ is_mana_ability: true }]), '6': obj(6, 1, 'Graveyard')
  } }, legal: { by_object: {
    '1': [{ type: 'CastSpell' }], '2': [{ type: 'CastSpell' }], '3': [{ type: 'ActivateAbility', data: { ability_index: 0 } }],
    '4': [{ type: 'TapForConvoke' }], '5': [{ type: 'ActivateAbility', data: { ability_index: 0 } }], '6': [{ type: 'CastSpell' }]
  } } } as unknown as EngineSnapshot;
}
const ids = (s: EngineSnapshot) => handWingObjects(s, new Set()).map((o) => o.id);
describe('Phase hand wings', () => {
  test('only own exile and graveyard, excluding payment-only mana and convoke', () => {
    expect(ids(fixture())).toEqual([1, 3]);
  });
  test('uses the engine-designated shared graveyard rather than owner guesses', () => {
    const s = fixture(); s.derived.shared_piles = { graveyard: 1 };
    expect(ids(s)).toEqual([1, 6]);
  });
  test('a payment action does not hide a real non-mana offer', () => {
    const s = fixture(); s.legal.by_object['4'].push({ type: 'CastSpellForFree' });
    expect(ids(s)).toEqual([1, 3, 4]);
  });
  test('a partial scripted snapshot without an exile list remains renderable', () => {
    const s = fixture();
    delete (s.state as { exile?: number[] }).exile;
    expect(ids(s)).toEqual([3]);
  });
  test('hand object is not duplicated', () => {
    expect(handWingObjects(fixture(), new Set([1])).map(o => o.id)).toEqual([3]);
  });
});
