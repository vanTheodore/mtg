import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// target-cast is an engine fixture, not a naturally reached twin-game state.
// The cast and resulting target selection are sent to the actual Phase WASM.
for (const width of [390, 1440]) {
  test(`${width === 390 ? 'drawer móvil' : 'abanico de escritorio'} despacha un lanzamiento y libera la selección de objetivo a ${width}`, async ({page}) => {
    await page.setViewportSize({width, height: width === 390 ? 844 : 900});
    await page.addInitScript(() => localStorage.setItem('mesa:autoPass','off'));
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-cast');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30000});
    const a11y = await new AxeBuilder({page}).analyze();
    expect(a11y.violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => v.id)).toEqual([]);
    if (width === 390) {
      const badge = page.getByRole('button',{name:/ver toda la mano/});
      await expect(badge).toBeVisible();
      await badge.click();
      const drawer = page.getByRole('dialog',{name:/Mano \(/});
      await expect(drawer).toBeVisible();
      await drawer.locator('[data-card-id]').filter({hasText:'Lightning Bolt'}).click();
      await expect(drawer).not.toBeVisible();
    } else {
      // Phase keeps the full-hand badge inside the portrait action rail; on
      // desktop the same engine action is reached through the fanned card.
      await page.locator('.bottom-hand-dock [data-card-id]').filter({hasText:'Lightning Bolt'}).click();
      await page.getByRole('button',{name:'Lanzar Lightning Bolt'}).click();
    }
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','TargetSelection',{timeout:30000});
    const target = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
    await expect(target).toBeVisible();
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await target.click();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
}
