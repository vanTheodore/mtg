import { expect, test } from '@playwright/test';

test.describe('cabecera móvil sin ocultar al rival', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const width of [320, 390]) {
    test(`${width}px: controles táctiles y HUD del rival no se pisan`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.route('**/api.scryfall.com/**', route => route.abort());
      await page.goto('/?e2e-scenario=declare-blockers');
      await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareBlockers', { timeout: 30_000 });
      const topbar = page.locator('.floating-topbar');
      // Phase places the HUD inside the opponent battlefield's middle row;
      // keep testing the actual seat plate rather than the retired top zone.
      const rival = page.locator('section.battlefield[data-side="opponent"] .seat-hud');
      await expect(rival).toBeVisible();
      const [headerBox, hudBox] = await Promise.all([topbar.boundingBox(), rival.boundingBox()]);
      expect(headerBox!.y + headerBox!.height).toBeLessThanOrEqual(hudBox!.y);
      await page.locator('.game-menu > summary').click();
      for (const control of [
        page.locator('.corner-right label').first(), page.locator('.corner-right label').last(),
        page.getByRole('button', { name: 'Atajos de teclado' }), page.getByRole('button', { name: 'Ajustes' })
      ]) {
        const r = await control.boundingBox();
        expect(r!.height).toBeGreaterThanOrEqual(44);
        expect(r!.width).toBeGreaterThanOrEqual(44);
        const hit = await control.evaluate(el => {
          const b = el.getBoundingClientRect();
          const target = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return target === el || el.contains(target);
        });
        expect(hit).toBe(true);
      }
    });
  }
});
