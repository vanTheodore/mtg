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
    expect(dense.wrap).toBe(true);
    expect(size(844, 140, 2, 390).tileHeight).toBe(90);
  });
  test('wrap decision is based on natural height, even when clamped to the legibility floor', () => {
    const three = size(304, 220, 3);
    expect(three.wrap).toBe(true);
    expect(three.tileHeight).toBeGreaterThanOrEqual(80);
    const compact = size(304, 220, 3, 499);
    expect(compact.wrap).toBe(false);
    expect(size(304, 220, 3, 500).wrap).toBe(true);
  });
  test('oversized meld cards reserve width and height like Phase', () => {
    const normal = size(374, 270, 2);
    const meld = phaseCreatureSizing({ width: 374, height: 270, slots: 2, slotWidth: 2.4, tallestScale: 1.4, viewportWidth: 390, viewportHeight: 844 });
    expect(meld.tileHeight).toBeLessThan(normal.tileHeight);
  });
  test('accounts for attachments and tighter width', () => {
    const base = size(374, 270, 2);
    const attached = phaseCreatureSizing({ width: 374, height: 270, slots: 2, staggerWidth: 40, viewportWidth: 390, viewportHeight: 844 });
    expect(attached.tileWidth).toBeLessThan(base.tileWidth);
  });
});
