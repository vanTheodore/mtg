import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
});

test('la mano de 7 cartas usa abanico en escritorio y conserva el foco', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/stress?hand=7&tokens=0');
  const hand = page.getByRole('region', { name: 'Mano de prueba' });
  const fan = hand.locator('.hand-scroll');
  await expect(fan).toHaveClass(/fan/);
  const cards = fan.locator('[data-card-id]');
  await expect(cards).toHaveCount(7);
  await expect.poll(() => fan.locator('.hand-card').first().evaluate(el => getComputedStyle(el).transform)).not.toBe('none');
  for (let i = 0; i < 7; i++) {
    await cards.nth(i).focus();
    await expect(cards.nth(i)).toBeFocused();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('las manos densas se desplazan sin duplicar cartas ni perder foco', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto('/stress?hand=30&tokens=0');
  const cards = page.getByRole('region', { name: 'Mano de prueba' }).locator('.hand-scroll [data-card-id]');
  await expect(cards).toHaveCount(30);
  expect(new Set(await cards.evaluateAll(els => els.map(el => el.getAttribute('data-card-id')))).size).toBe(30);
  for (let i = 0; i < 30; i++) {
    await cards.nth(i).focus();
    await expect(cards.nth(i)).toBeFocused();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);

  // At phone widths Phase exposes the same identities in its modal grid.
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto('/stress?hand=7&tokens=0&actions=1');
  await page.getByRole('button', {name: /ver toda la mano/}).click();
  const drawer = page.getByRole('dialog', {name: /Mano \(/});
  const items = drawer.locator('[data-card-id]');
  await expect(items).toHaveCount(7);
  for (let i = 0; i < 7; i++) {
    await items.nth(i).scrollIntoViewIfNeeded();
    await items.nth(i).focus();
    await expect(items.nth(i)).toBeFocused();
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});
