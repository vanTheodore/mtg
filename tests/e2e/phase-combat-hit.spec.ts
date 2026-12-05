import { expect, test } from '@playwright/test';

test.describe('combate directo en teléfono', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 844 } });
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
    await page.route('**/api.scryfall.com/**', route => route.abort());
  });
  async function coldTap(page: import('@playwright/test').Page, card: import('@playwright/test').Locator) {
    const box = await card.boundingBox();
    expect(box).not.toBeNull();
    const x = box!.x + box!.width / 2, y = box!.y + box!.height / 2;
    const hit = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-card-id]')?.getAttribute('data-card-id'), { x, y });
    expect(hit).toBe(await card.getAttribute('data-card-id'));
    await page.touchscreen.tap(x, y);
  }
  test('atacar: seleccionar en el campo y confirmar en Phase', async ({ page }) => {
    await page.goto('/?e2e-scenario=declare-attackers');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareAttackers', { timeout: 30_000 });
    await expect(page.locator('details.combat-options')).not.toHaveAttribute('open', '');
    const card = page.locator('section.battlefield[data-side="player"] [data-card-id="1"]');
    await coldTap(page, card);
    const confirm = page.locator('[data-origin="draft"]');
    await expect(confirm).toContainText('Confirmar ataque');
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await confirm.tap();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
  test('atacante alterna con dos toques y permanece accesible en 320×720', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto('/?e2e-scenario=declare-attackers');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareAttackers', { timeout: 30_000 });
    const card = page.locator('section.battlefield[data-side="player"] [data-card-id="1"]');
    await coldTap(page, card);
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-origin="draft"]')).toContainText('Confirmar ataque');
    await coldTap(page, card);
    await expect(card).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-origin="draft"]')).toContainText('No atacar');
    // Separate a new gesture from the browser's double-click inspection.
    await page.waitForTimeout(550);
    await coldTap(page, card);
    await expect(page.locator('[data-origin="draft"]')).toContainText('Confirmar ataque');
  });
  test('bloquear: elegir ambas criaturas y confirmar en Phase', async ({ page }) => {
    await page.goto('/?e2e-scenario=declare-blockers');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareBlockers', { timeout: 30_000 });
    const blocker = page.locator('section.battlefield[data-side="player"] [data-card-id="2"]');
    const attacker = page.locator('section.battlefield[data-side="opponent"] [data-card-id="1"]');
    await coldTap(page, blocker);
    await coldTap(page, attacker);
    const confirm = page.locator('[data-origin="draft"]');
    await expect(confirm).toContainText('Confirmar bloqueo');
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await confirm.tap();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
});
