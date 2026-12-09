import { expect, test, type Locator, type Page } from '@playwright/test';
import { logBoardFailureDiagnostics } from './support/failure-diagnostics.ts';
import { createBoardDriver } from './support/board-driver.ts';

test.afterEach(async ({ page }, info) => logBoardFailureDiagnostics(page, info));

/** La mano móvil usa el drawer de Phase. Dedo y teclado parten de una
 * partida real y comprueban que la misma carta llega al motor. */

/**
 * A real finger, no autoscroll: the coordinates are taken once, the viewport is
 * checked first, and the tap lands wherever those pixels are. Playwright's
 * `locator.tap()` scrolls the element into view on its own, so it can never
 * prove that a player holding the phone can reach a control without scrolling.
 */
async function fingerTap(page: Page, selector: Locator) {
  const box = (await selector.boundingBox()) ?? { x: 0, y: 0, width: 0, height: 0 };
  const viewport = page.viewportSize()!;
  expect(box.width, 'el control no tiene caja').toBeGreaterThan(0);
  expect(box.y, 'el control está por encima del viewport').toBeGreaterThanOrEqual(-1);
  expect(box.y + box.height, 'el control cae por debajo del viewport sin desplazar').toBeLessThanOrEqual(
    viewport.height + 1
  );
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function revision(page: Page): Promise<number> {
  return Number(await page.locator('.app').getAttribute('data-actions-applied'));
}

/** The seat dialog is the product's privacy guard: the player passes it. */
async function passSeat(page: Page) {
  const driver = createBoardDriver(page);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const handoff = page.locator('.handoff');
    if (!(await handoff.isVisible().catch(() => false))) break;
    await handoff.locator('button').first().tap({ timeout: 3_000 }).catch(() => {});
    await handoff.waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {});
  }
  // A handoff can be followed immediately by another seat's privacy barrier.
  // Wait until Phase's next decision is actually visible before tapping it.
  if (!(await page.locator('.game-over').isVisible().catch(() => false))) {
    await driver.waitForDecision(30_000);
  }
}

async function tapDecisionButton(page: Page, label: RegExp | string): Promise<boolean> {
  const driver = createBoardDriver(page);
  await driver.settleSeat();
  const button = page
    .locator('section[aria-label="Decisión pendiente"] button:visible')
    .filter({ hasText: label })
    .first();
  if (!(await button.count())) {
    const more = page.locator('details[data-decision-tiers] > summary');
    if (await more.isVisible()) await more.tap();
  }
  if (!(await button.count())) return false;
  const before = await revision(page);
  await button.tap({ timeout: 4_000 });
  await expect.poll(() => revision(page), { timeout: 15_000 }).toBeGreaterThan(before);
  if (!(await page.locator('.game-over').isVisible().catch(() => false))) {
    await driver.waitForDecision(30_000);
  }
  return true;
}

async function playFromHand(page: Page, input: 'touch' | 'keyboard' = 'touch') {
  await page.goto('/?autostart');
  await createBoardDriver(page).waitForDecision(180_000);
  await expect(page.locator('section[aria-label^="Tu mano"] [data-card-id]').first()).toBeVisible({
    timeout: 180_000
  });

  // Both seats keep their opening hand, passing the device like people do.
  for (let round = 0; round < 4; round += 1) {
    await passSeat(page);
    if (!(await tapDecisionButton(page, 'Conservar mano'))) break;
  }
  await passSeat(page);
  // The hand itself is always mounted (the inline region), so it is the right
  // thing to wait for here. The sheet's action buttons only exist while the
  // sheet is open — polling them before opening it can only ever see zero.
  await expect
    .poll(() => page.locator('.hand-zone [data-card-id]').count(), { timeout: 30_000 })
    .toBeGreaterThan(0);

  const before = {
    revision: await revision(page),
    hand: await page.locator('.hand-zone [data-card-id]').count(),
    field: await page.locator('section.battlefield[data-side="player"] [data-card-id]').count()
  };

  // The Phase mobile fan opens a drawer; choose the same engine-published
  // object inside it, rather than demanding the retired inline quick tray.
  const card = page.locator('.hand-zone .hand-card [data-card-id].playable').first();
  await expect(card).toBeVisible({ timeout: 30_000 });
  const id = await card.getAttribute('data-card-id');
  expect(id).toMatch(/^\d+$/);
  await card.scrollIntoViewIfNeeded();
  if (input === 'touch') await fingerTap(page, card);
  else await card.press('Enter');
  const drawer = page.getByRole('dialog', { name: /Mano \(/ });
  await expect(drawer).toBeVisible();
  const action = drawer.locator(`[data-card-id="${id}"]`);
  await expect(action).toBeVisible();
  await action.scrollIntoViewIfNeeded();
  const box = await action.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.height).toBeGreaterThanOrEqual(44);
  expect(await action.evaluate(el => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return hit === el || el.contains(hit);
  }), 'la carta está tapada').toBe(true);
  if (input === 'touch') await fingerTap(page, action);
  else await action.press('Enter');
  await expect(drawer).not.toBeVisible();
  await expect.poll(() => revision(page), { timeout: 20_000 }).toBeGreaterThan(before.revision);
  await expect.poll(() => page.locator('.hand-zone [data-card-id]').count()).toBe(before.hand - 1);
  await expect.poll(() => page.locator('section.battlefield[data-side="player"] [data-card-id]').count()).toBeGreaterThan(before.field);
  await expect(page.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`)).toBeVisible();
  await passSeat(page);
  expect(await tapDecisionButton(page, /^Pasar/), 'la prioridad no se pudo pasar con el dedo').toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
}

test.describe('teléfono con puntero táctil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('390×844: la acción de la carta en línea juega y Phase la acepta', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', (route) => route.abort());
    await playFromHand(page);
  });

  test('320×800: la mano en el teléfono más estrecho también juega', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await page.route('**/api.scryfall.com/**', (route) => route.abort());
    await playFromHand(page);
  });
  test('390×844: el teclado selecciona y juega desde la misma mano', async ({ page }) => {
    await page.route('**/api.scryfall.com/**', (route) => route.abort());
    await playFromHand(page, 'keyboard');
  });
});
