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
  for (const { width, count } of [{ width: 1440, count: 30 }, { width: 320, count: 7 }]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/stress?hand=${count}&tokens=0`);
    const scroller = page.getByRole('region', { name: 'Mano de prueba' }).locator('.hand-scroll');
    if (width === 320) await expect(scroller).toHaveClass(/scrollable/);
    const cards = scroller.locator('[data-card-id]');
    await expect(cards).toHaveCount(count);
    for (let i = 0; i < count; i++) {
      await cards.nth(i).scrollIntoViewIfNeeded();
      await cards.nth(i).focus();
      await expect(cards.nth(i)).toBeFocused();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  }
});
