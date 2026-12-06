import { describe, expect, test } from 'bun:test';
import type { GameObject } from '#lib/engine/types.ts';
import { composeHandFan } from './hand-fan';
import { computeHandFanGeometry, phaseWideOverlap } from '#lib/ui/fan-geometry.ts';

const object = (id: number, zone: string) => ({id, zone}) as GameObject;
describe('Phase hand composition', () => {
  test('exile, hand, graveyard are one ordered row with a seam between non-empty sections', () => {
    const hand = [object(10, 'Hand'), object(11, 'Hand')];
    const wings = [object(20, 'Exile'), object(30, 'Graveyard'), object(31, 'Graveyard')];
    const fan = composeHandFan(hand, wings);
    expect(fan.cards.map(card => card.id)).toEqual([20, 10, 11, 30, 31]);
    expect(fan.seams).toEqual([1, 3]);
    expect(composeHandFan([], wings).seams).toEqual([1]);
    expect(composeHandFan(hand, []).seams).toEqual([]);
    expect(hand.map(card => card.id)).toEqual([10, 11]);
  });
  test('generated row sizes preserve identities, section seams and bounded geometry', () => {
    for (const e of [0, 1, 4]) for (const h of [0, 1, 7, 20]) for (const g of [0, 1, 5]) {
      const hand = Array.from({length:h}, (_, i) => object(100 + i, 'Hand'));
      const wings = [...Array.from({length:e}, (_, i) => object(200 + i, 'Exile')),
        ...Array.from({length:g}, (_, i) => object(300 + i, 'Graveyard'))];
      const fan = composeHandFan(hand, wings);
      expect(fan.cards).toHaveLength(e + h + g);
      expect(new Set(fan.cards.map(o => o.id)).size).toBe(fan.cards.length);
      for (const width of [320,375,390,768,1024,1440]) {
        const layout = computeHandFanGeometry({count:fan.cards.length,seamIndices:fan.seams,containerWidth:width - 16,viewportWidth:width,viewportHeight:900});
        expect(layout.totalWidth).toBeLessThanOrEqual(width - 16 + 1e-8);
        for (let i = 1; i < layout.poses.length; i++) {
          const actual = layout.poses[i]!.xPx - layout.poses[i - 1]!.xPx;
          const expected = layout.cardWidth * (fan.seams.includes(i) ? 1 : 1 + phaseWideOverlap(fan.cards.length));
          expect(actual).toBeCloseTo(expected, 8);
        }
      }
    }
  });
});
