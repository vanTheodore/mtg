import { expect, test, type Page } from '@playwright/test';

// The Phase presentation uses an inline hand and an in-flow stop chip instead
// of the retired fixed HandSheet footer. These checks keep the interaction and
// reachability guarantees, including every stop, real hit tests and focus.
async function loadFixture(page: Page) {
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.route('**/cards.scryfall.io/**', route => route.abort());
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
  await page.goto('/?e2e-scenario=priority-stack');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 30_000 });
  const handoff = page.getByRole('dialog', { name: 'Paso de asiento' });
  if (await handoff.isVisible()) await handoff.getByRole('button', { name: 'Estoy listo' }).click();
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
}

for (const [width, height] of [[390, 844], [320, 800], [360, 640], [412, 915]] as const) {
  test.describe(`teléfono ${width}×${height}`, () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width, height } });

    test('la mano, la decisión y los controles de fase son alcanzables', async ({ page }) => {
      await loadFixture(page);
      const chip = page.locator('.phase-chip .chip');
      const hand = page.locator('.hand-zone [data-card-id]').first();
      const primary = page.locator('section[aria-label="Decisión pendiente"] [data-decision-primary]').first();
      await expect(hand).toBeVisible();
      await expect(chip).toBeVisible();
      await expect(primary).toBeVisible();
      for (const control of [chip, primary]) {
        const box = await control.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.height).toBeGreaterThanOrEqual(44);
        expect(box!.y).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height).toBeLessThanOrEqual(height + 1);
        const reachable = await control.evaluate(element => {
          const rect = element.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return hit === element || element.contains(hit);
        });
        expect(reachable, 'el centro del control está tapado').toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    });

    test('la hoja de paradas abre, alcanza el último paso y devuelve el foco', async ({ page }) => {
      await loadFixture(page);
      const chip = page.locator('.phase-chip .chip');
      await chip.tap();
      const sheet = page.getByRole('dialog', { name: 'Paradas del turno' });
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('button.row')).toHaveCount(12);
      const last = sheet.locator('button.row').last();
      await last.scrollIntoViewIfNeeded();
      await expect(last).toContainText('Limpieza');
      const reachable = await last.evaluate(element => {
        const box = element.getBoundingClientRect();
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return hit === element || element.contains(hit);
      });
      expect(reachable).toBe(true);
      await last.tap();
      await expect(last).toHaveAttribute('data-stop-scope', 'AllTurns');
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);
      await expect(chip).toBeFocused();
    });
  });
}

test.describe('teléfono girado 844×390', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 844, height: 390 } });
  test('la decisión y la barra de fases permanecen utilizables', async ({ page }) => {
    await loadFixture(page);
    const primary = page.locator('section[aria-label="Decisión pendiente"] [data-decision-primary]').first();
    await expect(primary).toBeVisible();
    await page.locator('.desktop-phase-track > summary').click();
    const bar = page.getByRole('region', { name: 'Fases y paradas' });
    await expect(bar).toBeVisible();
    await expect(bar.locator('button[data-step]')).toHaveCount(12);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
});
