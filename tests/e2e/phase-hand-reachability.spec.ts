import { expect, test } from '@playwright/test';

// Presentation stress state: individual cards must be reachable by a finger,
// not just present in the DOM or programmatically focusable behind each other.
test.describe('mano densa sin objetivos diminutos', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const count of [7, 30]) {
    test(`${count} cartas a 320 px: cada centro recibe el toque`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 800 });
      await page.route('**/api.scryfall.com/**', route => route.abort());
      await page.goto(`/stress?hand=${count}&tokens=0`);
      const scroller = page.locator('.hand-scroll.scrollable');
      await expect(scroller).toBeVisible();
      const cards = scroller.locator('[data-card-id]');
      await expect(cards).toHaveCount(count);
      for (let i = 0; i < count; i++) {
        const card = cards.nth(i);
        await card.scrollIntoViewIfNeeded();
        const hit = await card.evaluate(el => {
          const r = el.getBoundingClientRect();
          const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { width: r.width, height: r.height, inside: !!target && (target === el || el.contains(target)) };
        });
        expect(hit.width).toBeGreaterThanOrEqual(44);
        expect(hit.height).toBeGreaterThanOrEqual(44);
        expect(hit.inside, `carta ${i} tapada`).toBe(true);
        await card.tap();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    });
  }

  test('las alternativas de una carta siguen alcanzables en la mano desplazable', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    // Presentation fixture publishes scripted alternatives, not Phase rules.
    await page.goto('/stress?hand=30&tokens=0&actions=1');
    const card = page.locator('.hand-scroll [data-card-id="1002"]');
    await card.scrollIntoViewIfNeeded();
    await card.tap();
    const options = page.getByRole('group', { name: 'Acciones rápidas de Insectile Aberration' }).getByRole('button');
    await expect(options).toHaveCount(3);
    for (let i = 0; i < 3; i++) {
      const option = options.nth(i);
      await expect(option).toBeVisible();
      const hit = await option.evaluate(el => {
        const r = el.getBoundingClientRect();
        const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return target === el || el.contains(target);
      });
      expect(hit, `alternativa ${i} recortada o tapada`).toBe(true);
    }
  });

  test('a 320 px se lanza la carta y Phase recibe el objetivo', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-cast');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 30_000 });
    const card = page.locator('.hand-zone [data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
    await card.scrollIntoViewIfNeeded();
    await card.tap();
    const cast = page.getByRole('group', { name: 'Acciones rápidas de Lightning Bolt' }).getByRole('button', { name: 'Lanzar', exact: true });
    await expect(cast).toBeVisible();
    await cast.tap();
    const target = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
    await expect(target).toBeVisible({ timeout: 30_000 });
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await target.tap();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
});
