import { expect, test } from '@playwright/test';

test.describe('volver a la mesa durante decisiones', () => {
  test.use({ hasTouch: true });
  for (const viewport of [{ width: 320, height: 844 }, { width: 844, height: 390 }, { width: 1440, height: 900 }]) {
    for (const scenario of ['optional-decision', 'obligatory-decision']) {
      test(`${scenario}: control alcanzable a ${viewport.width}×${viewport.height}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
        await page.route('**/api.scryfall.com/**', route => route.abort());
        await page.goto(`/?e2e-scenario=${scenario}`);
        await expect(page.locator('.app')).toHaveAttribute('data-waiting', scenario === 'optional-decision' ? 'OptionalEffectChoice' : 'KeepExactPermanentsChoice', { timeout: 30000 });
        const toggle = page.locator('[data-peek-toggle]');
        const box = await toggle.boundingBox();
        expect(box).not.toBeNull();
        expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
        expect(await toggle.evaluate(el => {
          const r = el.getBoundingClientRect(), target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return target === el || el.contains(target);
        })).toBe(true);
        await toggle.tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'true');
        await toggle.tap();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('section[aria-label="Decisión pendiente"] .decision-inner')).toBeVisible();
      });
    }
  }
});
