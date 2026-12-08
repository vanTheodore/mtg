import { expect, test } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';

async function open(page: import('@playwright/test').Page, scenario: string, width: number, height = 844) {
  await page.setViewportSize({ width, height });
  await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${scenario}`);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', /.+/, { timeout: 30_000 });
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
  return createBoardDriver(page);
}

test('pila vacía compacta conserva a mano decisión, campo y acceso a mano en la matriz responsive', async ({ page }, testInfo) => {
  const viewports = [
    { width: 320, height: 844 }, { width: 375, height: 812 },
    { width: 390, height: 844 }, { width: 768, height: 1024 },
    { width: 1024, height: 768 }, { width: 1280, height: 720 },
    { width: 1440, height: 900 }, { width: 1920, height: 1080 }
  ];
  for (const { width, height } of viewports) {
    await open(page, 'priority-empty', width, height);
    const stack = page.locator('section[aria-label="Pila"]');
    await expect(stack).toHaveAttribute('data-empty', 'true');
    await expect(stack).toBeHidden(); // La pila vacía no ocupa espacio en el riel flotante.
    await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
    await expect(page.locator('[data-board-region] section[aria-label^="Tu campo de batalla"]')).toBeVisible();
    await expect(page.locator('section[aria-label^="Tu mano"]')).toBeVisible();
    const layout = await page.locator('.app').evaluate((node) => ({
      clientWidth: node.clientWidth,
      scrollWidth: node.scrollWidth,
      stackHeight: node.querySelector('.stack')?.getBoundingClientRect().height ?? 0,
      decisionTop: node.querySelector('.decision')?.getBoundingClientRect().top ?? 0,
      battlefieldTop: node.querySelector('[aria-label^="Tu campo de batalla"]')?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY,
      battlefieldBottom: node.querySelector('[aria-label^="Tu campo de batalla"]')?.getBoundingClientRect().bottom ?? 0,
      viewportHeight: window.innerHeight
    }));
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.clientWidth + 1);
    expect(layout.stackHeight).toBeLessThan(48);
    expect(layout.decisionTop).toBeGreaterThanOrEqual(0);
    expect(layout.battlefieldBottom).toBeGreaterThan(0);
    expect(layout.battlefieldTop).toBeLessThan(layout.viewportHeight);
    await page.screenshot({ path: testInfo.outputPath(`stack-empty-${width}.png`), animations: 'disabled' });
  }
});

test('una respuesta real de Phase se inspecciona con teclado sin despachar una acción', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const driver = await open(page, 'priority-resolve-own', 1440, 900);
  const handBolt = driver.hand.locator('[data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
  await expect(handBolt).toBeVisible();
  await driver.clickCard(handBolt);
  const decision = page.locator('section[aria-label="Decisión pendiente"]');
  await decision.locator('button').filter({ hasText: 'Lanzar Lightning Bolt' }).first().click();
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'TargetSelection');
  // UX-TARGETING 1.0: the announcement is always visible — no drawer to open.
  await decision.locator('[data-target-choice]').filter({ hasText: 'Jugador 2' }).first().click();
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');

  const stack = page.locator('section[aria-label="Pila"]');
  await expect(stack).toHaveAttribute('data-empty', 'false');
  const rows = stack.locator('ol[aria-label*="resolución"] > li');
  await expect(rows).toHaveCount(1);
  const pending = rows.getByRole('button', { name: /Se resolverá primero: Lightning Bolt/ });
  await expect(pending).toBeVisible();
  const panelBounds = await stack.boundingBox();
  expect(panelBounds!.x).toBeGreaterThanOrEqual(0);
  expect(panelBounds!.x + panelBounds!.width).toBeLessThanOrEqual(1440);
  const before = Number(await driver.app.getAttribute('data-actions-applied'));
  await pending.focus();
  await page.keyboard.press('Enter');
  await expect(pending).toHaveAttribute('aria-pressed', 'true');
  const publishedTargets = page.locator('.inspection[aria-label="Detalles de Lightning Bolt"] [aria-label="Objetivos publicados por Phase"]');
  await expect(publishedTargets).toBeVisible();
  // Phase publishes the target identity in its own vocabulary: Mesa asked to
  // target its second seat, which Phase names `Player 1` (zero-based) until a
  // game log sets player names. The panel shows that label verbatim instead of
  // inventing a translation, so the expectation follows the DTO.
  await expect(publishedTargets.locator('.target')).toHaveText('Player 1');
  // Visibility alone does not detect an absolutely positioned callout clipped
  // by the scroll rail. Its center must actually be hit-testable.
  const callout = page.locator('[data-stack-callout]');
  await expect(callout).toHaveAttribute('data-placement', 'board');
  const panelBox = await stack.boundingBox();
  const calloutBox = await callout.boundingBox();
  expect(calloutBox!.x + calloutBox!.width).toBeLessThanOrEqual(panelBox!.x);
  await expect.poll(() => callout.evaluate((node) => {
    const r = node.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return !!hit && (hit === node || node.contains(hit));
  })).toBe(true);
  await expect(page.locator('.board-overlay .arc[data-kind="stack"]')).toHaveCount(1, { timeout: 10_000 });
  expect(Number(await driver.app.getAttribute('data-actions-applied'))).toBe(before);

  await page.screenshot({ path: testInfo.outputPath('stack-response-inspection-1440.png'), animations: 'disabled' });
  await pending.focus();
  await page.keyboard.press('Space');
  await expect(pending).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Enter');
  await expect(callout).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar detalles' }).focus();
  await page.keyboard.press('Escape');
  await expect(callout).toHaveCount(0);
  await expect(pending).toBeFocused();
  expect(Number(await driver.app.getAttribute('data-actions-applied'))).toBe(before);
});
