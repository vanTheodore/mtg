import { expect, test, type Page } from '@playwright/test';

// Phase uses a fanned hand and a full-screen mobile drawer. Check both the
// inline keyboard path and the original dense-hand drawer guarantees.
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

  test('treinta cartas del drawer se recorren y siguen siendo legibles y pulsables', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    // The drawer needs a viewer snapshot; this fixture publishes scripted
    // legality only and does not claim to execute real game rules.
    await page.goto('/stress?hand=30&tokens=0&mirror=1&actions=1');
    const trigger = page.getByRole('button', {name: /ver toda la mano/});
    await expect(trigger).toBeVisible();
    await trigger.tap();
    const drawer = page.getByRole('dialog', {name: /Mano \(/});
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', {name:'Cerrar'})).toBeFocused();
    // Native modal isolation prevents a click from reaching the covered board.
    expect(await page.evaluate(() => document.querySelector('dialog.hand-drawer')?.matches(':modal'))).toBe(true);
    const cards = drawer.locator('[data-card-id]');
    await expect(cards).toHaveCount(30);
    const geometry = await drawer.locator('.grid').evaluate(element => ({
      overflow: document.documentElement.scrollWidth - innerWidth,
      documentHeight: document.documentElement.scrollHeight,
      viewportHeight: innerHeight,
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      widths: [...element.querySelectorAll<HTMLElement>('[data-card-id]')].map(card => card.getBoundingClientRect().width),
    }));
    expect(geometry.overflow).toBeLessThanOrEqual(1);
    expect(geometry.documentHeight).toBeLessThan(geometry.viewportHeight * 2.2);
    expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.clientWidth + 1);
    expect(geometry.scrollHeight).toBeGreaterThan(geometry.clientHeight);
    expect(Math.min(...geometry.widths)).toBeGreaterThan(147);
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
    await expect(trigger).toBeFocused();
    await trigger.tap();
    await expect(drawer).toBeVisible();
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
    await expect(drawer).not.toBeVisible();
    await expect(page.getByRole('dialog', {name:'Carta ampliada'})).toBeVisible();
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

test.describe('herramientas del drawer móvil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 800 } });
  test('la herramienta de la primera carta recibe el toque sin quedar bajo la cabecera', async ({page}) => {
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=7&tokens=0&actions=1');
    await page.getByRole('button', {name:/ver toda la mano/}).tap();
    const drawer = page.getByRole('dialog', {name:/Mano \(/});
    const first = drawer.locator('.drawer-card').first();
    await first.locator('[data-card-id]').focus();
    const inspect = first.getByRole('button', {name:/^Ampliar /});
    await expect(inspect).toHaveCSS('opacity','1');
    const box = await inspect.boundingBox();
    expect(box).not.toBeNull();
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);
    const hits = await inspect.evaluate(el => {
      const r=el.getBoundingClientRect(); const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return hit === el || el.contains(hit);
    });
    expect(hits, 'el control no debe quedar recortado ni debajo de la cabecera').toBe(true);
    await inspect.tap();
    await expect(page.getByRole('dialog', {name:'Carta ampliada'})).toBeVisible();
  });
});
