import { expect, test } from '@playwright/test';

// Synthetic stress positions exercise layout and input only. They are not
// evidence that this position was reached in a real game or matches Phase.
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 844, height: 390 }]) {
  test(`los permanentes densos se alcanzan sin recorte horizontal ${viewport.width}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=3&tokens=0&mirror=1');
    for (const side of ['player', 'opponent']) {
      const field = page.locator(`section.battlefield[data-side="${side}"]`);
      const lands = field.locator('[data-zone="lands"] [data-card-id]');
      await expect(lands).toHaveCount(6);
      // Phase deliberately staggers identical cards. Their centers cannot all
      // receive a pointer until the player opens each real group control.
      // Expand rather than force-clicking through another permanent, then
      // require every individual card to be reachable by pointer and keyboard.
      const groups = field.locator('[data-zone="lands"] [data-phase-group-mode]');
      for (const group of await groups.all()) {
        const expand = group.getByRole('button', { name: /^Expandir grupo/ });
        await expand.scrollIntoViewIfNeeded();
        await expand.click();
        await expect(group).toHaveAttribute('data-phase-group-mode', 'expanded');
      }
      const scrollport = field.locator('.middle-scroll');
      const scrollable = await scrollport.evaluate(el => el.scrollHeight > el.clientHeight + 1 && ['auto', 'scroll'].includes(getComputedStyle(el).overflowY));
      if (scrollable) {
        await expect(scrollport).toHaveAttribute('tabindex', '0');
        await scrollport.evaluate(el => { el.scrollTop = 0; });
        await scrollport.focus();
        await page.keyboard.press('End');
        await expect.poll(() => scrollport.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
      }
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
