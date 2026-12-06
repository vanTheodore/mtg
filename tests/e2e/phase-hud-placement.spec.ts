import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

// This position was reached by legal Phase engine actions. Unlike the stress
// page it includes both HUDs, actual permanents and a live board choice.
for (const viewport of [{width: 320, height: 844}, {width: 390, height: 844}, {width: 768, height: 900}, {width: 1440, height: 900}]) {
  test(`HUD y controles no cubren permanentes en sacrificio genuino ${viewport.width}`, async ({ page }) => {
    const fixture = JSON.parse(await readFile('tests/e2e/fixtures/genuine-sacrifice.json', 'utf8'));
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
    await page.route('**/api.scryfall.com/**', r => r.abort());
    await page.route('**/e2e-scenarios/genuine-sacrifice.json', r => r.fulfill({json: fixture}));
    await page.goto('/?e2e-scenario=genuine-sacrifice');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'EffectZoneChoice', {timeout: 30_000});
    await expect(page.locator('[data-board-choice]')).toBeVisible();
    const overlaps = await page.evaluate(() => {
      const rect = (e: Element) => e.getBoundingClientRect();
      const intersects = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
      const hud = [...document.querySelectorAll<HTMLElement>('.seat-hud, .seat-zones > summary')];
      const cards = [...document.querySelectorAll<HTMLElement>('section.battlefield [data-card-id]')];
      return hud.flatMap(h => cards.filter(c => intersects(rect(h), rect(c))).map(c => ({hud: h.closest('.seat-hud')?.getAttribute('data-player-id'), card: c.dataset.cardId})));
    });
    expect(overlaps).toEqual([]);
    await expect(page.locator('[data-board-choice] strong')).toContainText('Sacrifica');
    await expect(page.locator('[data-board-choice] .source')).toHaveText('Cruel Edict');
    // The original immediate choice has no floating list/confirmation over
    // the hand; the accessible fallback is attached to the top instruction.
    await expect(page.locator('[data-board-choice] button.primary')).toHaveCount(0);
    await expect(page.locator('.board-choice-extra')).toHaveCount(0);
    const hand = page.locator('.bottom-hand-dock [data-card-id]').first();
    await expect(hand).toBeVisible();
    expect(await hand.evaluate(el => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(16, r.height / 2));
      return !!hit && (hit === el || el.contains(hit));
    })).toBe(true);
    await expect(page.locator('.seat-hud .seat-dot')).toHaveCount(2);
    await expect(page.locator('.seat-hud .avatar')).toHaveCount(0);
  });
}
