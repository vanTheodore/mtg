import { describe, expect, test } from 'bun:test';
import type { GameObject } from '#lib/engine/types.ts';
import { phaseGroupByName, phaseGroupKey, phaseGroupMode, phaseGroupStagger, phasePartitionByType, type CounterDisplays } from '../phase-battlefield.ts';

const object = (id: number, extra: Partial<GameObject> = {}): GameObject => ({
  id, card_id: 1, owner: 0, controller: 0, zone: 'Battlefield', name: 'Goblin',
  tapped: false, face_down: false, flipped: false, transformed: false,
  power: 1, toughness: 1, damage_marked: 0, has_summoning_sickness: false,
  color: ['Red'], keywords: ['Haste'], attachments: [], counters: {},
  card_types: { core_types: ['Creature'], subtypes: ['Goblin'], supertypes: [] }, ...extra
});

describe('Phase battlefieldProps/groupRenderMode, 4aafdda3', () => {
  test('partitions by Phase type priority and hides only true attachment kinds', () => {
    const types = (core_types: string[], subtypes: string[] = []) => ({ core_types, subtypes, supertypes: [] });
    const rows = phasePartitionByType([
      object(1, { card_types: types(['Land', 'Creature']) }),
      object(2, { card_types: types(['Land']) }),
      object(3, { card_types: types(['Planeswalker', 'Artifact']) }),
      object(4, { card_types: types(['Enchantment']) }),
      object(5, { card_types: types(['Battle']) }),
      object(6, { card_types: types(['Artifact'], ['Equipment']), attached_to: 1 }),
      object(7, { card_types: types(['Creature']), attached_to: 1 }),
      object(8, { card_id: 0, card_types: types([]) })
    ]);
    expect(Object.fromEntries(Object.entries(rows).map(([row, members]) => [row, members.map(o => o.id)]))).toEqual({
      creatures: [1, 7], lands: [2], support: [4, 8], planeswalkers: [3], other: [5]
    });
  });
  test('uses Phase display identity and stable first-seen grouping', () => {
    const base = object(1);
    const changes: Partial<GameObject>[] = [
      { name: 'Other' }, { tapped: true }, { flipped: true }, { transformed: true },
      { power: 2 }, { toughness: 2 }, { loyalty: 1 }, { damage_marked: 1 },
      { has_summoning_sickness: true }, { class_level: 2 }, { color: ['Blue'] },
      { keywords: ['Flying'] }, { token_rules_text: 'Flying' },
      { token_image_ref: { scryfall_id: 'a', preset_id: 'preset' } }, { is_token: true }, { is_commander: true }
    ];
    for (const change of changes) expect(phaseGroupKey(base)).not.toBe(phaseGroupKey(object(2, change)));
    const input = [base, object(2, { name: 'Other' }), object(3), object(4, { name: 'Other' })];
    expect(phaseGroupByName(input).map(g => g.members.map(o => o.id))).toEqual([[1,3], [2,4]]);
  });

  test('uses engine counter rows, and leaves attached, face-down, ring-bearing and melded objects solo', () => {
    const counters: CounterDisplays = { '1': { pills: [{ counter: 'charge', count: 1 }] }, '2': { pills: [{ counter: 'charge', count: 2 }] } };
    expect(phaseGroupByName([object(1), object(2)], { counterDisplay: counters })).toHaveLength(2);
    const marked = { '1': { pills: [{ counter: 'charge', count: 1, magnitude: 'Unbounded' }] }, '2': { pills: [{ counter: 'charge', count: 1 }] } };
    expect(phaseGroupByName([object(1), object(2)], { counterDisplay: marked })).toHaveLength(2);
    for (const extra of [{ attachments: [9] }, { face_down: true }, { merge_kind: 'Meld' }]) {
      expect(phaseGroupByName([object(1, extra), object(2, extra)])).toHaveLength(2);
    }
    expect(phaseGroupByName([object(1), object(2)], { ringBearers: new Set([1]) })).toHaveLength(2);
  });

  test('render thresholds and blocker expansion match Phase, not token-specific thresholds', () => {
    expect([1,2,3,4,5,7].map(n => phaseGroupMode(n, false, false))).toEqual(['single','staggered','staggered','staggered','collapsed','collapsed']);
    expect(phaseGroupMode(4, false, true)).toBe('expanded');
    expect(phaseGroupMode(5, false, true)).toBe('collapsed');
    expect(phaseGroupMode(5, true, true)).toBe('expanded');
    expect(['creatures','lands','support'].map(r => phaseGroupStagger(r as 'creatures'|'lands'|'support'))).toEqual([20,10,14]);
  });

  test('generated fields preserve each exact object and its per-id legality in every group', () => {
    // Deterministic generated permutations, including distinct abilities which
    // Phase does not use as a grouping key. Legality stays an ID-keyed input.
    for (let seed=0; seed<200; seed++) {
      const input = Array.from({ length: 1 + seed % 37 }, (_, i) => object(i + 1, {
        name: ['Goblin','Elf','Bird'][(i * 13 + seed) % 3],
        tapped: (i + seed) % 5 === 0,
        damage_marked: (i + seed) % 7 === 0 ? 1 : 0,
        keywords: (i + seed) % 11 === 0 ? ['Flying'] : ['Haste'],
        abilities: [{ id: `ability-${i}` }],
        attachments: (i + seed) % 19 === 0 ? [1000+i] : []
      }));
      const legal = new Set(input.filter(o => (o.id + seed) % 3 === 0).map(o => o.id));
      const groups = phaseGroupByName(input);
      const members = groups.flatMap(g => g.members);
      expect(members.length).toBe(input.length);
      expect(new Set(members.map(o => o.id)).size).toBe(input.length);
      expect(members.map(o => o.id).sort((a,b)=>a-b)).toEqual(input.map(o=>o.id));
      for (const member of members) {
        expect(member).toBe(input[member.id - 1]);
        expect(legal.has(member.id)).toBe((member.id + seed) % 3 === 0);
      }
    }
  });
});
