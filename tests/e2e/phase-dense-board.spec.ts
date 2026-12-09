import { expect, test } from '@playwright/test';

test.describe('mesa poblada', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 800 } });
  test('al expandir 60 fichas, cada una tiene tamaño táctil y es alcanzable', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    // Presentation fixture: this test exercises layout and hit testing, not rules.
    await page.goto('/stress?hand=7&tokens=60&mirror=1');
    const field = page.locator('.battlefield[data-side="player"]');
    await field.getByRole('button', { name: /Expandir grupo Soldier Token ×60/ }).tap();
    const cards = field.locator('[data-card-id]').filter({ hasText: 'Soldier Token' });
    await expect(cards).toHaveCount(60);
    for (let i = 0; i < 60; i++) {
      const card = cards.nth(i);
      await card.scrollIntoViewIfNeeded();
      const hit = await card.evaluate(el => {
        const rect = el.getBoundingClientRect();
        const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return { width: rect.width, height: rect.height, inside: top === el || el.contains(top), obstruction: top?.tagName + '.' + top?.className };
      });
      expect(hit.width, `ancho de ficha ${i}`).toBeGreaterThanOrEqual(44);
      expect(hit.height, `alto de ficha ${i}`).toBeGreaterThanOrEqual(44);
      expect(hit.inside, `ficha ${i} tapada por ${hit.obstruction}`).toBe(true);
    }
    await cards.first().tap();
    await cards.last().tap();
    const scroller = field.getByRole('region', { name: /Criaturas.*desplazable/ });
    await expect(scroller).toBeVisible();
    await scroller.evaluate(el => { el.scrollTop = 0; });
    await scroller.focus();
    await page.keyboard.press('PageDown');
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    const collapse = field.getByRole('button', { name: /Agrupar Soldier Token 60/ });
    await collapse.scrollIntoViewIfNeeded();
    await collapse.tap();
    await expect(field.getByRole('button', { name: /Expandir grupo Soldier Token ×60/ })).toBeVisible();
  });
});

test('tablero amplio con una criatura usa el espacio disponible', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=declare-blockers');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'DeclareBlockers', { timeout: 30_000 });
  for (const side of ['player', 'opponent']) {
    const field = page.locator(`.battlefield[data-side="${side}"]`);
    const card = field.locator('[data-card-id]').first();
    const [f, c] = await Promise.all([field.boundingBox(), card.boundingBox()]);
    expect(c).not.toBeNull(); expect(f).not.toBeNull();
    expect(c!.width).toBeGreaterThanOrEqual(150);
    expect(c!.height).toBeGreaterThanOrEqual(130);
    expect(c!.y).toBeGreaterThanOrEqual(f!.y);
    expect(c!.y + c!.height).toBeLessThanOrEqual(f!.y + f!.height);
  }
});
