import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api.scryfall.com/**', route => route.abort());
});

test('ambos campos espejan criaturas y tierras y conservan sus objetos', async ({ page }) => {
  await page.goto('/stress?hand=3&tokens=0&mirror=1');
  for (const [side, first, last] of [['player', 'creatures', 'middle'], ['opponent', 'middle', 'creatures']] as const) {
    const field = page.locator(`section.battlefield[data-side="${side}"]`);
    const zones = field.locator(':scope > [data-zone]');
    await expect(zones.first()).toHaveAttribute('data-zone', first);
    await expect(zones.last()).toHaveAttribute('data-zone', last);
    const creatures = field.locator('[data-zone="creatures"] [data-card-id]');
    const lands = field.locator('[data-zone="lands"] [data-card-id]');
    await expect(creatures).toHaveCount(4);
    await expect(lands).toHaveCount(6);
    const [front, back] = await Promise.all([creatures.first().boundingBox(), lands.first().boundingBox()]);
    expect(front).not.toBeNull(); expect(back).not.toBeNull();
    if (side === 'player') expect(front!.y).toBeLessThan(back!.y);
    else expect(back!.y).toBeLessThan(front!.y);
  }
  await page.getByRole('button', { name: 'Ajustes' }).click();
  await page.getByRole('combobox', { name: 'Tema' }).selectOption('light');
  await expect(page.locator('[data-side="player"] [data-zone="lands"] [data-card-id]')).toHaveCount(6);
});

test('la agrupación permite acceder a cada ficha y volver a contraer', async ({ page }) => {
  await page.goto('/stress?hand=3&tokens=12');
  const field = page.locator('section.battlefield[data-side="player"]');
  const expand = field.getByRole('button', { name: /Expandir grupo Soldier Token × 12/ });
  await expect(expand).toHaveAttribute('aria-expanded', 'false');
  const representative = field.locator('[data-card-id="3000"]');
  await representative.evaluate(el => { (window as unknown as { savedCard: Element }).savedCard = el; });
  await expand.click();
  await expect(field.locator('[data-card-id]')).toHaveCount(22);
  expect(await representative.evaluate(el => (window as unknown as { savedCard: Element }).savedCard === el)).toBe(true);
  const collapse = field.getByRole('button', { name: 'Agrupar Soldier Token' });
  await expect(collapse).toHaveAttribute('aria-expanded', 'true');
  await collapse.click();
  await expect(expand).toBeVisible();
  expect(await representative.evaluate(el => (window as unknown as { savedCard: Element }).savedCard === el)).toBe(true);
});

test('tierras sin apoyo siguen visibles sin desbordamiento en ambos asientos', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stress?hand=3&tokens=0&mirror=1');
  for (const side of ['player', 'opponent']) {
    const field = page.locator(`section.battlefield[data-side="${side}"]`);
    await expect(field.locator('[data-zone="support"]')).toHaveCount(0);
    const lands = field.locator('[data-zone="lands"] [data-card-id]');
    await expect(lands).toHaveCount(6);
    for (let i = 0; i < 6; i++) await expect(lands.nth(i)).toBeVisible();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
