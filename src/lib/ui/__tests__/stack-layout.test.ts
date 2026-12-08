import { describe, expect, test } from 'bun:test';
import { stackFanLayout } from '../stack-layout.ts';

describe('Phase stack fan geometry', () => {
  test('matches the reference dimensions for the four-group scenario', () => {
    expect(stackFanLayout(4, 1440, 900)).toMatchObject({ cardWidth: 144, cardHeight: 201, step: 49, stagger: 10, panelWidth: 208, pileHeight: 348 });
    expect(stackFanLayout(4, 390, 844)).toMatchObject({ cardWidth: 112, cardHeight: 156, step: 48, stagger: 5, panelWidth: 200, pileHeight: 300 });
  });
  test('keeps dense stacks bounded and every strip large enough to activate', () => {
    for (const count of [1, 2, 11, 100]) for (const [w, h] of [[320, 844], [844, 390], [1920, 1080]]) {
      const layout = stackFanLayout(count, w!, h!);
      expect(layout.cardWidth).toBeGreaterThanOrEqual(112);
      expect(layout.step).toBeGreaterThanOrEqual(48);
      expect(layout.panelWidth).toBeLessThanOrEqual(w! - 24);
      expect(layout.padding * 2 + layout.cardWidth + layout.stagger * (count - 1)).toBeLessThanOrEqual(layout.panelWidth);
    }
  });
});
