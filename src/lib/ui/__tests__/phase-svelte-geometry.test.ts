import { describe, expect, test } from 'bun:test';
import {
  computeBattlefieldRowSizing
} from '../board-sizing.ts';
import { computeHandFanGeometry } from '../fan-geometry.ts';
import {
  attachmentGlyph,
  extractCounterBadges,
  extractKeywordBadges,
  formatGameMagnitude,
  resolveFramePalette
} from '../card-frame.ts';
import { isEditableTarget, PHASE_SHORTCUTS_LIST } from '../shortcuts.ts';
import type { GameObject } from '#lib/engine/types.ts';

function mockPermanent(overrides: Partial<GameObject> & { id: number; name: string }): GameObject {
  return {
    owner: 0,
    controller: 0,
    zone: 'Battlefield',
    tapped: false,
    face_down: false,
    flipped: false,
    transformed: false,
    damage_marked: 0,
    dealt_deathtouch_damage: false,
    attached_to: null,
    attachments: [],
    counters: {},
    card_types: { supertypes: [], core_types: ['Creature'], subtypes: [] },
    keywords: [],
    abilities: [],
    ...overrides
  } as unknown as GameObject;
}

describe('Phase-Svelte 1.0 battlefield sizing & grouping', () => {
  test('computes finite bounded tile dimensions across 320px to 1920px viewports', () => {
    for (const [w, h, n] of [
      [320, 140, 2],
      [390, 180, 6],
      [1440, 310, 8],
      [1920, 420, 24]
    ] as const) {
      const sizing = computeBattlefieldRowSizing({
        containerWidth: w,
        containerHeight: h,
        itemCount: n
      });
      expect(sizing.tileWidth).toBeGreaterThanOrEqual(38);
      expect(sizing.tileHeight).toBeGreaterThanOrEqual(44);
      expect(sizing.rows).toBeGreaterThanOrEqual(1);
      expect(sizing.rows).toBeLessThanOrEqual(2);
    }
  });


});

describe('Phase-Svelte 1.0 parabolic hand fan & card frame helpers', () => {
  test('parabolic hand fan stays symmetrical and bounded within containerWidth', () => {
    const fan = computeHandFanGeometry({ count: 7, containerWidth: 900 });
    expect(fan.poses.length).toBe(7);
    expect(fan.totalWidth).toBeLessThanOrEqual(900);
    expect(fan.poses[0]!.angleDeg).toBeCloseTo(-fan.poses[6]!.angleDeg, 5);
    expect(fan.poses[3]!.angleDeg).toBeCloseTo(0, 5);
    expect(fan.poses[0]!.yArcPx).toBeGreaterThan(fan.poses[3]!.yArcPx);
  });

  test('resolveFramePalette derives mono, gold, artifact, and land frames faithfully', () => {
    const redSpell = mockPermanent({
      id: 10,
      name: 'Lightning Bolt',
      mana_cost: { type: 'Cost', shards: ['Red'], generic: 0 }
    });
    expect(resolveFramePalette(redSpell).id).toBe('R');

    const goldCreature = mockPermanent({
      id: 11,
      name: 'Teferi',
      mana_cost: { type: 'Cost', shards: ['White', 'Blue'], generic: 1 }
    });
    expect(resolveFramePalette(goldCreature).id).toBe('M');

    const basicForest = mockPermanent({
      id: 12,
      name: 'Forest',
      card_types: { supertypes: ['Basic'], core_types: ['Land'], subtypes: ['Forest'] }
    });
    expect(resolveFramePalette(basicForest).id).toBe('G');
  });

  test('extractKeywordBadges, extractCounterBadges, attachmentGlyph & formatGameMagnitude', () => {
    const angel = mockPermanent({
      id: 30,
      name: 'Serra Angel',
      keywords: ['Flying', 'Vigilance'] as unknown as GameObject['keywords'],
      counters: { PlusOnePlusOne: 2 }
    });
    expect(extractKeywordBadges(angel).map((b) => b.key)).toEqual(['Flying', 'Vigilance']);
    expect(extractCounterBadges(angel)[0]?.label).toContain('+1/+1');
    expect(
      attachmentGlyph(
        mockPermanent({
          id: 31,
          name: 'Bonesplitter',
          card_types: { supertypes: [], core_types: ['Artifact'], subtypes: ['Equipment'] }
        })
      ).kindLabel
    ).toBe('Equipo');
    expect(formatGameMagnitude('Infinity')).toBe('∞');
    expect(formatGameMagnitude(1_000_000_000)).toBe('1000000000');
    expect(isEditableTarget(null)).toBe(false);
    expect(PHASE_SHORTCUTS_LIST.length).toBeGreaterThanOrEqual(6);
  });
});
