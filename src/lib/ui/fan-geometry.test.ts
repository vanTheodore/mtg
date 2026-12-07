import { describe, expect, test } from 'bun:test';
import { computeHandFanGeometry, computeOpponentHandFanGeometry, fanExceedsBottomInset, phaseHandCardBase, phaseWideOverlap, phaseWideSpread } from './fan-geometry';

describe('pinned Phase wide-hand presentation', () => {
  test('overlap and saturation use the upstream piecewise profile', () => {
    expect([1,3,4,5,6,7,8,10,20,40].map(phaseWideOverlap)).toEqual([-.1,-.1,-.15,-.15,-.25,-.25,4.5/7-1,-.5,4.5/19-1,-.86]);
    expect(phaseWideSpread(8)).toBeCloseTo(5.5);
  });
  test('card scale follows Phase CSS breakpoints and viewport ratios', () => {
    expect(phaseHandCardBase(320,844)).toBeCloseTo(56 * 1.14);
    expect(phaseHandCardBase(390,844)).toBeCloseTo(56 * 1.14);
    expect(phaseHandCardBase(768,900)).toBeCloseTo(63.36 * 1.4);
    expect(phaseHandCardBase(1440,900)).toBeCloseTo(96.48 * 1.4);
    expect(phaseHandCardBase(844,390)).toBeCloseTo(68 * .75 * 1.4);
  });
  test('rotation and parabolic displacement are centered and bounded', () => {
    const fan=computeHandFanGeometry({count: 10,containerWidth:1440,viewportWidth:1440,viewportHeight:900});
    expect(fan.poses[0]!.angleDeg).toBeCloseTo(-12);
    expect(fan.poses[9]!.angleDeg).toBeCloseTo(12);
    expect(fan.poses[0]!.yArcPx).toBeCloseTo(32);
    expect(fan.poses[4]!.yArcPx).toBeCloseTo(32 / 81);
    expect(fan.cardHeight).toBeCloseTo(fan.cardWidth * 1.4);
    expect(fan.totalWidth).toBeLessThanOrEqual(1440 * .92 + 1);
    const short=computeHandFanGeometry({count:10,containerWidth:844,viewportWidth:844,viewportHeight:390});
    expect(short.poses[0]!.yArcPx).toBeCloseTo(16);
  });
  test('opponent uses the same wide fan, mirrored and scaled to Phase card backs', () => {
    const fan=computeOpponentHandFanGeometry({count: 6,viewportWidth:390,viewportHeight:844});
    expect(fan.cardWidth).toBeCloseTo(56 * .78);
    expect(fan.cardHeight).toBeCloseTo(56 * .78 * 1.4);
    expect(fan.poses[0]!.angleDeg).toBeCloseTo(10);
    expect(fan.poses[5]!.angleDeg).toBeCloseTo(-10);
    expect(fan.poses[0]!.yArcPx).toBeLessThan(fan.poses[2]!.yArcPx);
    expect(fan.poses[0]!.yArcPx).toBeCloseTo(fan.poses[5]!.yArcPx);
    for (const count of [0,1,30,100]) {
      const dense=computeOpponentHandFanGeometry({count,viewportWidth:320,viewportHeight:844});
      expect(dense.poses).toHaveLength(count);
      expect(dense.totalWidth).toBeLessThanOrEqual(320 * .92 + 1);
      expect(Number.isFinite(dense.cardWidth)).toBe(true);
    }
  });
  test('touch fallback detects cards rotated or displaced below the bottom inset', () => {
    const fan=computeHandFanGeometry({count:7,containerWidth:374,viewportWidth:390,viewportHeight:844});
    expect(fan.stepPx).toBeGreaterThan(44);
    expect(fanExceedsBottomInset(fan, 12)).toBe(true);
    expect(fanExceedsBottomInset(fan, 100)).toBe(false);
  });
  test('single and empty hands do not create NaNs', () => {
    for (const count of [0,1]) {
      const fan=computeHandFanGeometry({count,containerWidth:320,viewportWidth:320,viewportHeight:844});
      expect(Number.isFinite(fan.cardWidth)).toBe(true);
      expect(fan.poses).toHaveLength(count);
      if (count===1) expect(fan.poses[0]!.angleDeg).toBe(0);
    }
  });
});
