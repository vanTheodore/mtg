import { expect, test } from '@playwright/test';

// Synthetic stress positions exercise layout and input only. They are not
// evidence that this position was reached in a real game or matches Phase.
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  test(`los permanentes densos se alcanzan sin recorte horizontal ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=3&tokens=0&mirror=1');
    for (const side of ['player', 'opponent']) {
      const field = page.locator(`section.battlefield[data-side="${side}"]`);
      const lands = field.locator('[data-zone="lands"] [data-card-id]');
      await expect(lands).toHaveCount(6);
      for (const card of await lands.all()) {
        await card.scrollIntoViewIfNeeded();
        const hit = await card.evaluate(element => {
          const box = element.getBoundingClientRect();
          const field = element.closest('section.battlefield')!.getBoundingClientRect();
          const x = box.left + box.width / 2, y = box.top + box.height / 2;
          const target = document.elementFromPoint(x, y);
          return { x, y, fieldLeft: field.left, fieldRight: field.right,
            hit: target === element || element.contains(target) };
        });
        expect(hit.x).toBeGreaterThanOrEqual(hit.fieldLeft);
        expect(hit.x).toBeLessThanOrEqual(hit.fieldRight);
        expect(hit.hit, `${side}: centro de tierra obstruido ${JSON.stringify(hit)}`).toBe(true);
        await card.focus();
        await expect(card).toBeFocused();
      }
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  });
}
