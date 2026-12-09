import { expect, test } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';

// Phase uses a full-hand drawer on touch screens, not the former scrolling
// fan. Preserve the original guarantees: every individual identity has a
// >=44px hit area, receives a real touch, and causes the expected interaction.
// The presentation stress fixture is scripted; the last test uses real Phase.
test.describe('mano densa sin objetivos diminutos', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const count of [7, 30]) {
    test(`${count} cartas a 320 px: cada identidad recibe el toque`, async ({ page }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 320, height: 800 });
      await page.route('**/api.scryfall.com/**', route => route.abort());
      await page.goto(`/stress?hand=${count}&tokens=0&actions=1`);
      await expect.poll(() => page.evaluate(async () => {
        const path = '/src/lib/game/session.svelte.ts';
        return (await import(/* @vite-ignore */ path)).session.snapshot !== null;
      })).toBe(true);
      // Presentation-only fixture: suppress its scripted offers so every touch
      // has the same observable inspect result without mutating the card list.
      await page.evaluate(async () => {
        const path = '/src/lib/game/session.svelte.ts';
        const {session} = await import(/* @vite-ignore */ path);
        if (session.snapshot) session.snapshot = {...session.snapshot, legal:{...session.snapshot.legal, by_object:{}}};
      });
      const trigger = page.getByRole('button', { name: `Mano ${count}, ver toda la mano` });
      const drawer = page.getByRole('dialog', { name: `Mano (${count})` });
      const inspected = page.getByRole('dialog', { name: 'Carta ampliada' });
      await trigger.tap();
      const cards = drawer.locator('[data-card-id]');
      await expect(cards).toHaveCount(count);
      const ids = await cards.evaluateAll(els => els.map(el => el.getAttribute('data-card-id')));
      expect(new Set(ids).size).toBe(count);
      for (const id of ids) {
        const card = drawer.locator(`[data-card-id="${id}"]`);
        await card.scrollIntoViewIfNeeded();
        const hit = await card.evaluate(el => {
          const r = el.getBoundingClientRect();
          const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { width: r.width, height: r.height, inside: !!target && (target === el || el.contains(target)) };
        });
        expect(hit.width, `ancho ${id}`).toBeGreaterThanOrEqual(44);
        expect(hit.height, `alto ${id}`).toBeGreaterThanOrEqual(44);
        expect(hit.inside, `carta ${id} tapada`).toBe(true);
        await card.tap();
        await expect(inspected.locator(`[data-card-id="${id}"]`)).toBeVisible();
        await inspected.getByRole('button', {name:'Cerrar'}).tap();
        await expect(inspected).not.toBeVisible();
        await trigger.tap();
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    });
  }

  test('las alternativas de una carta siguen alcanzables en el drawer', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=30&tokens=0&actions=1');
    await page.getByRole('button', {name:'Mano 30, ver toda la mano'}).tap();
    const drawer = page.getByRole('dialog', {name:'Mano (30)'});
    const card = drawer.locator('[data-card-id="1002"]');
    await card.scrollIntoViewIfNeeded();
    await card.tap();
    const chooser = drawer.getByRole('region', {name:'Acciones de Insectile Aberration'});
    const options = chooser.getByRole('button');
    await expect(options).toHaveCount(4); // three offers plus Cancel
    for (let i = 0; i < 3; i++) {
      const option = options.nth(i);
      await option.scrollIntoViewIfNeeded();
      await expect(option).toBeVisible();
      const hit = await option.evaluate(el => {
        const r = el.getBoundingClientRect();
        const target = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return {width:r.width,height:r.height,inside:target === el || el.contains(target)};
      });
      expect(hit.width).toBeGreaterThanOrEqual(44);
      expect(hit.height).toBeGreaterThanOrEqual(44);
      expect(hit.inside, `alternativa ${i} recortada o tapada`).toBe(true);
    }
  });

  test('a 320 px se lanza la carta y Phase recibe el objetivo', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-cast');
    const driver = createBoardDriver(page);
    await driver.waitForDecision(90_000);
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
    await page.getByRole('button', {name:/ver toda la mano/}).tap();
    const drawer = page.getByRole('dialog', {name:/Mano \(/});
    const card = drawer.locator('[data-card-id]').filter({hasText:'Lightning Bolt'}).first();
    await card.scrollIntoViewIfNeeded();
    // Phase drawer dispatches a unique legal cast directly, rather than
    // presenting the former inline quick-action button.
    await card.tap();
    await expect(drawer).not.toBeVisible();
    const target = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
    await expect(target).toBeVisible({ timeout: 30_000 });
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await target.tap();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
});
