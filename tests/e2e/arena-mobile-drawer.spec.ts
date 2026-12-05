import { expect, test, type Page } from '@playwright/test';

// Phase's current hand is inline: the fan becomes a horizontal scrollport for
// large hands. Keep the original guarantees (real game, all cards reachable,
// keyboard/inspection, readable dense hand, bounded battlefield), without
// requiring the retired HandSheet implementation.
async function openRealGame(page: Page) {
  await page.goto('/?autostart');
  await expect(page.locator('section[aria-label^="Tu mano"] [data-card-id]').first()).toBeVisible({ timeout: 180_000 });
}

test.describe('teléfono con puntero táctil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('la mano real en línea permite enfocar e inspeccionar sus cartas', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await openRealGame(page);
    const cards = page.locator('.hand-zone .hand-card [data-card-id]');
    expect(await cards.count()).toBeGreaterThan(0);
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await card.focus();
      await expect(card).toBeFocused();
    }
    const first = page.locator('.hand-zone .hand-card').first();
    await first.locator('[data-card-id]').focus();
    await page.keyboard.press('Tab');
    const inspect = first.getByRole('button', { name: /^Ampliar / });
    await expect(inspect).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeHidden();
  });

  test('treinta cartas se recorren horizontalmente y siguen siendo legibles y pulsables', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=30&tokens=0&mirror=1');
    const strip = page.locator('.hand-zone .hand-scroll.scrollable');
    await expect(strip).toBeVisible();
    const cards = strip.locator('[data-card-id]');
    await expect(cards).toHaveCount(30);
    const geometry = await strip.evaluate(element => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      widths: [...element.querySelectorAll<HTMLElement>('[data-card-id]')].map(card => card.getBoundingClientRect().width),
    }));
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.scrollWidth).toBeGreaterThan(geometry.clientWidth);
    expect(Math.min(...geometry.widths)).toBeGreaterThanOrEqual(70);
    const last = cards.last();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    const hit = await last.evaluate(element => {
      const box = element.getBoundingClientRect();
      const under = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return under === element || element.contains(under);
    });
    expect(hit).toBe(true);
    await last.tap();
    await expect(last).toBeFocused();
  });

  test('el campo de batalla conserva cartas legibles sin desbordamiento horizontal', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=30&tokens=0&mirror=1');
    await expect(page.locator('section.battlefield[data-side]')).toHaveCount(2);
    const fields = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('section.battlefield[data-side]')].map(field => {
      const lands = [...field.querySelectorAll<HTMLElement>('.row[data-zone="lands"] [data-card-id]')];
      return { side: field.dataset.side, height: field.getBoundingClientRect().height, widths: lands.map(card => card.getBoundingClientRect().width) };
    }));
    expect(fields).toHaveLength(2);
    for (const field of fields) {
      expect(field.height, `campo ${field.side} demasiado alto`).toBeLessThan(700);
      expect(field.widths.length).toBeGreaterThan(0);
      expect(Math.min(...field.widths)).toBeGreaterThanOrEqual(50);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
});
