import { describe, expect, test } from 'bun:test';
import { phaseCreatureSizing } from '../board-sizing.ts';

describe('Phase measured creature row', () => {
  const size = (width: number, height: number, slots: number, viewportHeight = 844) =>
    phaseCreatureSizing({ width, height, slots, viewportWidth: width, viewportHeight });
  test('fills the actual width for two sparse mobile creatures, not a phone-specific cap', () => {
    expect(size(374, 270, 2).tileWidth).toBeCloseTo(183, 3);
    expect(size(304, 230, 2).tileWidth).toBeCloseTo(148, 3);
    expect(size(1400, 300, 2).tileHeight).toBe(150);
  });
  test('uses the Phase readability floor and wraps when crowded', () => {
    const dense = size(374, 270, 8);
    expect(dense.tileHeight).toBeGreaterThanOrEqual(80);
    expect(dense.rows).toBeGreaterThan(1);
    expect(size(844, 140, 2, 390).tileHeight).toBe(90);
  });
  test('direct choice prefers reachable one-row identities without a fixture breakpoint', () => {
    const choice = phaseCreatureSizing({ width: 304, height: 220, slots: 3, viewportWidth: 320, viewportHeight: 844, preferSingleRow: true });
    expect(choice.rows).toBe(1);
    expect(choice.tileHeight).toBeGreaterThanOrEqual(56);
    expect(choice.tileWidth * 3 + choice.gap * 2).toBeLessThanOrEqual(304.001);
    const dense = phaseCreatureSizing({ width: 304, height: 220, slots: 10, viewportWidth: 320, viewportHeight: 844, preferSingleRow: true });
    expect(dense.rows).toBeGreaterThan(1);
  });
  test('keeps the user card scale setting effective', () => {
    const small = phaseCreatureSizing({ width: 1400, height: 500, slots: 2, viewportWidth: 1440, viewportHeight: 900, userScale: 0.7 });
    const large = phaseCreatureSizing({ width: 1400, height: 500, slots: 2, viewportWidth: 1440, viewportHeight: 900, userScale: 1.3 });
    expect(small.tileHeight).toBeLessThan(large.tileHeight);
  });
  test('accounts for attachments and tighter width', () => {
    const base = size(374, 270, 2);
    const attached = phaseCreatureSizing({ width: 374, height: 270, slots: 2, attachmentWidth: 40, viewportWidth: 390, viewportHeight: 844 });
    expect(attached.tileWidth).toBeLessThan(base.tileWidth);
  });
});
