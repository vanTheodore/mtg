import { expect, test, type Page } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';
import { checkpoint } from './support/e2e-checkpoint';

/**
 * UX-PRIORITY 1.0 · Phase-owned priority controls, seat-scoped preferences,
 * explicit pass sessions, Resolve All Own, cancellation and privacy handoff.
 *
 * All transitions here use the isolated real Phase GameScenario WASM. Tests
 * inspect engine snapshots and wait for revision changes; the UI never predicts
 * a recommendation, legal action or resolution boundary.
 */
async function openScenario(page: Page, id: string, handoffMode: 'turn' | 'every' = 'turn', debug = false) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript((mode) => {
    // Compatibility input: this is migrated to temporary P0 Full Control for
    // the fixture, preventing an automatic pass from racing the test setup.
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', mode);
  }, handoffMode);
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}${debug ? '&e2e-debug=1' : ''}`);
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-waiting', /.+/, { timeout: 30_000 });
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
  return createBoardDriver(page);
}

const panel = (page: Page) => page.locator('section[aria-label="Decisión pendiente"]');
const advanced = (page: Page) => panel(page).locator('[data-advanced-surface]');
const applied = async (page: Page) => Number(await page.locator('.app').getAttribute('data-actions-applied'));

async function openMoreOptions(page: Page) {
  const details = panel(page).locator('details[data-decision-tiers]');
  if (!(await details.evaluate((node: HTMLDetailsElement) => node.open))) {
    await details.locator('summary').click();
  }
  await expect(advanced(page)).toBeVisible();
}

async function waitForPrioritySync(page: Page, mode: string, stops?: number) {
  const controls = advanced(page);
  await expect(controls).toHaveAttribute('data-engine-priority-mode', mode, { timeout: 30_000 });
  await expect(controls).toHaveAttribute('data-priority-sync', 'synced', { timeout: 30_000 });
  if (stops !== undefined) await expect(controls).toHaveAttribute('data-engine-stop-count', String(stops), { timeout: 30_000 });
  // A follow-up Phase action (for example, a recommendation queued after mode
  // sync) can still be in flight even though the preference itself is synced.
  // Wait for the controls' disabled guard to clear before issuing the next mode.
  await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false', { timeout: 30_000 });
}

test('modos temporales y alcances por asiento se sincronizan con Phase', async ({ page }) => {
  test.setTimeout(180_000);
  page.setDefaultTimeout(15_000);
  checkpoint('abrir la fixture priority-stack');
  await openScenario(page, 'priority-stack');
  checkpoint('abrir opciones avanzadas');
  await openMoreOptions(page);
  const controls = advanced(page);
  const tierDisclosure = panel(page).locator('details[data-decision-tiers]');
  await expect(tierDisclosure).toHaveJSProperty('open', true);
  checkpoint('sincronizar el modo FullControl inicial');
  await waitForPrioritySync(page, 'FullControl', 0);

  const standard = controls.locator('button[data-priority-mode="Standard"]');
  checkpoint('enviar y sincronizar Standard');
  await standard.click();
  await expect(standard).toHaveAttribute('aria-pressed', 'true');
  await waitForPrioritySync(page, 'Standard', 0);
  checkpoint('conservar abierta Más opciones tras sincronizar Standard');
  await expect(tierDisclosure).toHaveJSProperty('open', true);

  const skipLow = controls.locator('button[data-priority-mode="SkipLowUseWindows"]');
  checkpoint('enviar y sincronizar SkipLowUseWindows');
  await skipLow.click();
  await expect(skipLow).toHaveAttribute('aria-pressed', 'true');
  await waitForPrioritySync(page, 'SkipLowUseWindows', 0);
  checkpoint('conservar abierta Más opciones tras sincronizar SkipLowUseWindows');
  await expect(tierDisclosure).toHaveJSProperty('open', true);

  const full = controls.locator('button[data-priority-mode="FullControl"]');
  checkpoint('activar y sincronizar FullControl temporal');
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'true');
  await waitForPrioritySync(page, 'FullControl', 0);
  checkpoint('conservar abierta Más opciones tras sincronizar FullControl');
  await expect(tierDisclosure).toHaveJSProperty('open', true);
  // Full Control is the temporary in-game override, never a persisted mode.
  const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('mesa:priorityPreferences') ?? '{}'));
  expect(persisted['0']).toEqual({ mode: 'SkipLowUseWindows', stops: {} });

  checkpoint('desactivar FullControl y restaurar SkipLowUseWindows');
  await full.click();
  await expect(full).toHaveAttribute('aria-pressed', 'false');
  await waitForPrioritySync(page, 'SkipLowUseWindows', 0);
  checkpoint('conservar abierta Más opciones tras restaurar SkipLowUseWindows');
  await expect(tierDisclosure).toHaveJSProperty('open', true);

  checkpoint('abrir controles de paradas de fase');
  await controls.locator('[data-open-phase-stops]').click();
  const currentStop = page.locator('.stop-bar button[data-step="PreCombatMain"]');
  await expect(currentStop).toBeFocused();
  for (const scope of ['AllTurns', 'OwnTurn', 'OpponentsTurns']) {
    checkpoint(`enviar y sincronizar parada ${scope}`);
    await currentStop.click();
    await expect(currentStop).toHaveAttribute('data-stop-scope', scope);
    await waitForPrioritySync(page, 'SkipLowUseWindows', 1);
    await expect(tierDisclosure).toHaveJSProperty('open', true);
  }
  // P0 is active in this Phase fixture, so an opponents-only stop is configured
  // but does not claim that the current P0 window is stopped.
  await expect(page.locator('.stop-bar .state')).toHaveAttribute('data-active', 'false');
  checkpoint('desactivar y sincronizar la parada de fase');
  await currentStop.click();
  await expect(currentStop).toHaveAttribute('data-stop-scope', 'off');
  await waitForPrioritySync(page, 'SkipLowUseWindows', 0);
  await expect(tierDisclosure).toHaveJSProperty('open', true);

  checkpoint('comprobar las preferencias persistidas finales');
  const finalPreferences = await page.evaluate(() => JSON.parse(localStorage.getItem('mesa:priorityPreferences') ?? '{}'));
  expect(finalPreferences['0']).toEqual({ mode: 'SkipLowUseWindows', stops: {} });
});

test('pasar hasta una frontera es explícito y protege la mano del siguiente asiento', async ({ page }) => {
  test.setTimeout(180_000);
  await openScenario(page, 'priority-empty');
  await openMoreOptions(page);
  await waitForPrioritySync(page, 'FullControl', 0);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  await expect(panel(page).locator('button[data-auto-pass-until="EndOfCurrentTurn"]')).toBeVisible();

  const before = await applied(page);
  checkpoint('handoff: enviar pase explícito hasta una frontera');
  await panel(page).locator('button[data-auto-pass-until="EndOfCurrentTurn"]').click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(before);
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1', { timeout: 30_000 });
  checkpoint('handoff: confirmar que la barrera cubre las superficies privadas');
  await expect(page.locator('.handoff'), 'el pase explícito no debe revelar la mano P1 sin confirmar').toBeVisible();
  await expect(page.locator('.app main[data-board-region]')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('section[aria-label^="Tu mano"]')).toHaveCount(0);
  await expect(page.locator('.handoff')).toContainText('Jugador 2');

  checkpoint('handoff: confirmar el diálogo de privacidad');
  await page.locator('.handoff button').click();
  await expect(page.locator('.handoff')).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  await expect(page.locator('section[aria-label^="Tu mano"] .fallback-name')).toContainText('Spectral Sailor');
});

test('handoff estricto oculta y después identifica la mano privada del asiento siguiente', async ({ page }) => {
  test.setTimeout(180_000);
  checkpoint('handoff estricto: preparar el escenario');
  await openScenario(page, 'priority-empty', 'every');
  const outgoingTiers = panel(page).locator('details[data-decision-tiers]');
  await expect(outgoingTiers).toHaveJSProperty('open', false);
  await outgoingTiers.locator('summary').click();
  await expect(outgoingTiers).toHaveJSProperty('open', true);
  const pass = page.locator('[data-decision-primary]');
  await expect(pass).toContainText('Pasar');
  const before = await applied(page);
  checkpoint('handoff estricto: pasar prioridad');
  await pass.click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(before);
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  await expect(page.locator('.handoff')).toBeVisible();
  await expect(page.locator('details[data-decision-tiers]')).toHaveCount(0);
  await expect(page.locator('.app main[data-board-region]')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('section[aria-label^="Tu mano"]')).toHaveCount(0);
  await expect(page.locator('text=Spectral Sailor')).toHaveCount(0);

  checkpoint('handoff estricto: confirmar antes de montar la vista entrante');
  await page.locator('.handoff button').click();
  await expect(page.locator('.handoff')).toHaveCount(0);
  const incomingTiers = panel(page).locator('details[data-decision-tiers]');
  await expect(incomingTiers).toHaveAttribute('data-open-by-default', 'false');
  await expect(incomingTiers).toHaveJSProperty('open', false);
  checkpoint('handoff estricto: verificar la superficie privada entrante');
  await expect(page.locator('section[aria-label^="Tu mano"] .fallback-name')).toContainText('Spectral Sailor');
});

test('Resolve All propio no solicita consentimiento compartido', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'priority-resolve-own', 'turn', true);
  const beforeCast = await applied(page);
  const bolt = driver.hand.locator('[data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
  await expect(bolt).toBeVisible();
  checkpoint('stack response: Lightning Bolt visible en la mano inicial');
  await driver.clickCard(bolt);
  checkpoint('stack response: Lightning Bolt seleccionado sin salir de prioridad');
  const cast = panel(page).locator('button').filter({ hasText: 'Lanzar Lightning Bolt' }).first();
  await expect(cast).toBeVisible();
  await cast.click();
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'TargetSelection');
  const targets = panel(page).locator('details[data-target-list]');
  if (!(await targets.evaluate((node: HTMLDetailsElement) => node.open))) await targets.locator('summary').click();
  const opponent = targets.locator('button').filter({ hasText: /^Elegir Jugador 2$/ }).first();
  await expect(opponent).toBeVisible();
  await opponent.click();
  checkpoint('stack response: Phase aceptó el objetivo del hechizo inicial');
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeCast);
  await expect(page.locator('section[aria-label="Pila"] ol li')).toHaveCount(1);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');

  await openMoreOptions(page);
  const resolve = panel(page).locator('button[data-resolve-all-own]');
  await expect(resolve).toBeVisible();
  const beforeResolve = await applied(page);
  await resolve.click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeResolve);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  await expect(page.locator('[data-resolve-all]')).toHaveCount(0);
  await expect(page.locator('section[aria-label="Pila"] ol li')).toHaveCount(1);
  const handoff = page.locator('.handoff');
  await expect(handoff, 'Resolve All Own pasa P0 pero no revela la mano privada de P1').toBeVisible();
  await expect(page.locator('.app main[data-board-region]')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('section[aria-label^="Tu mano"]')).toHaveCount(0);
  await handoff.locator('button').click();
  checkpoint('stack response: confirmar la privacidad del asiento con prioridad');

  const responseCard = driver.hand.locator('[data-card-id]').filter({ hasText: 'Counterspell' }).first();
  await expect(responseCard).toBeVisible();
  checkpoint('stack response: carta Counterspell visible antes de responder');
  await openMoreOptions(page);
  const full = advanced(page).locator('button[data-priority-mode="FullControl"]');
  await full.click();
  await waitForPrioritySync(page, 'FullControl', 0);
  checkpoint('stack response: Full Control sincronizado con Phase');

  await driver.clickCard(responseCard);
  checkpoint('stack response: interacción de selección terminada');
  const decision = panel(page);
  const selectedPrompt = decision.locator('[aria-label="Carta seleccionada: Counterspell"]');
  const debugState = await decision.evaluate((element) => ({
    waiting: element.getAttribute('data-waiting'),
    viewer: element.getAttribute('data-debug-viewer'),
    priority: element.getAttribute('data-debug-priority'),
    revision: element.getAttribute('data-debug-revision'),
    selectedId: element.getAttribute('data-debug-selected-id'),
    selectedObjectId: element.getAttribute('data-debug-selected-object-id'),
    selectedObjectPresent: element.getAttribute('data-debug-selected-object-present'),
    byObjectKey: element.getAttribute('data-debug-by-object-key'),
    actionCount: element.getAttribute('data-debug-selected-action-count'),
    castCount: element.getAttribute('data-debug-cast-count'),
    actionTypes: element.getAttribute('data-debug-action-types'),
    globalActionCount: element.getAttribute('data-debug-global-action-count'),
    globalCastObjectIds: element.getAttribute('data-debug-global-cast-object-ids')
  }));
  if (debugState.waiting !== 'Priority' || debugState.viewer !== debugState.priority) {
    checkpoint('diagnóstico: la decisión o el asiento activo cambió durante selección');
  } else if (debugState.selectedObjectPresent !== 'true') {
    checkpoint('diagnóstico: la selección de Counterspell no llegó al modelo del panel');
  } else if (debugState.byObjectKey !== 'true') {
    checkpoint('diagnóstico: el objeto seleccionado no tiene clave en legal.by_object');
  } else if (debugState.castCount === '0' && JSON.parse(debugState.globalCastObjectIds ?? '[]').includes(Number(debugState.selectedId))) {
    checkpoint('diagnóstico: CastSpell está en legal.actions pero falta en legal.by_object');
  } else if (debugState.castCount === '0') {
    checkpoint('diagnóstico: el snapshot legal de Phase/bridge no contiene CastSpell para Counterspell');
  } else {
    checkpoint('diagnóstico: CastSpell está proyectado; revisar rama DOM/nombre accesible');
  }
  await expect(selectedPrompt, `Diagnóstico E2E acotado: ${JSON.stringify(debugState)}`).toBeVisible();
  const castResponse = selectedPrompt.locator('button').filter({ hasText: 'Lanzar Counterspell' }).first();
  await expect(castResponse).toBeVisible();
  checkpoint('stack response: Phase publica Lanzar Counterspell');
  const beforeResponse = await applied(page);
  await castResponse.click();
  checkpoint('stack response: se envió la acción legal de Counterspell');
  // Counterspell has one legal target in this fixture. Phase can choose it as
  // part of CastSpell and return directly to Priority, or request an explicit
  // target choice; both are valid engine paths and must leave it on the stack.
  await expect.poll(async () => {
    const waiting = await page.locator('.app').getAttribute('data-waiting');
    const stackCount = await page.locator('section[aria-label="Pila"] ol li').count();
    return waiting === 'TargetSelection' || (waiting === 'Priority' && stackCount === 2);
  }, { timeout: 15_000 }).toBe(true);
  const afterCast = await page.locator('.app').evaluate((element) => ({
    waiting: element.getAttribute('data-waiting'),
    viewer: element.getAttribute('data-viewer'),
    actionsApplied: element.getAttribute('data-actions-applied'),
    stackCount: document.querySelectorAll('section[aria-label="Pila"] ol li').length
  }));
  checkpoint(afterCast.waiting === 'TargetSelection'
    ? 'diagnóstico: Phase solicitó selección explícita del objetivo de Counterspell'
    : 'diagnóstico: Phase autoeligió el objetivo y publicó dos objetos en la pila');
  if (afterCast.waiting === 'TargetSelection') {
    const responseTargets = panel(page).locator('details[data-target-list]');
    if (!(await responseTargets.evaluate((node: HTMLDetailsElement) => node.open))) await responseTargets.locator('summary').click();
    const boltOnStack = responseTargets.locator('button').filter({ hasText: /Elegir Lightning Bolt/ }).first();
    await expect(boltOnStack).toBeVisible();
    checkpoint('diagnóstico: Phase presentó Lightning Bolt como objetivo accesible');
    await boltOnStack.click();
    checkpoint('stack response: Phase aceptó el objetivo Lightning Bolt');
  }
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeResponse);
  checkpoint('diagnóstico: la respuesta Counterspell avanzó la revisión de Phase');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  checkpoint('diagnóstico: Phase devolvió la partida a prioridad');
  const returnedViewer = await page.locator('.app').getAttribute('data-viewer');
  const returnedPriority = await panel(page).getAttribute('data-debug-priority');
  checkpoint(returnedViewer === '1' && returnedPriority === '1'
    ? 'diagnóstico: el controlador de Counterspell conserva prioridad tras lanzarlo'
    : returnedViewer === returnedPriority
      ? 'diagnóstico: Phase concedió prioridad a otro asiento tras el lanzamiento'
      : 'diagnóstico: snapshot de prioridad y viewer del cliente discrepan');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  const stack = page.locator('section[aria-label="Pila"] ol li');
  await expect(stack).toHaveCount(2);
  await expect(stack.filter({ hasText: 'Counterspell' }).first()).toContainText('Lightning Bolt');
  await expect(page.locator('section[aria-label="Pila"]')).toHaveAttribute('data-empty', 'false');
  checkpoint('stack response: dos objetos reales visibles en orden inverso');

  // Inspect the actual response object and its Phase-published spell target.
  // Opening a target's card view is read-only: it must not dispatch a game action.
  const stackPanel = page.locator('section[aria-label="Pila"]');
  const responseEntry = stackPanel.getByRole('button', { name: /Se resolverá primero: Counterspell/ });
  const beforeInspect = await applied(page);
  checkpoint('stack inspect: enfocar la respuesta superior por teclado');
  await responseEntry.focus();
  await page.keyboard.press('Enter');
  await expect(responseEntry).toHaveAttribute('aria-pressed', 'true');
  await expect(stackPanel).toContainText('Objetivos publicados por Phase');
  checkpoint('stack inspect: mostrar el objetivo publicado por Phase');
  const inspectTarget = stackPanel.getByRole('button', { name: /Inspeccionar objetivo .*Lightning Bolt/ });
  await expect(inspectTarget).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('stack-response-selected-1440.png'), animations: 'disabled' });
  checkpoint('stack inspect: abrir inspección de objetivo sin acción');
  await inspectTarget.click();
  const inspection = page.getByRole('dialog', { name: 'Carta ampliada' });
  await expect(inspection).toBeVisible();
  await expect(inspection.locator('h2')).toContainText('Lightning Bolt');
  checkpoint('stack inspect: validar el nombre autorizado del objetivo');
  await page.screenshot({ path: testInfo.outputPath('stack-target-inspection-1440.png'), animations: 'disabled' });
  expect(await applied(page)).toBe(beforeInspect);
  await inspection.getByRole('button', { name: 'Cerrar' }).click();
  expect(await applied(page)).toBe(beforeInspect);
  checkpoint('stack inspect: cerrar vista sin cambiar acciones de Phase');
});

test('una pila vacía no se presenta como Resolve All satisfactorio', async ({ page }) => {
  await openScenario(page, 'priority-empty');
  await openMoreOptions(page);
  await expect(page.locator('section[aria-label="Pila"]')).toHaveAttribute('data-empty', 'true');
  await expect(panel(page).locator('button[data-resolve-all-own]')).toHaveCount(0);
  await expect(panel(page)).not.toContainText('pila resuelta');
});

test('CancelAutoPass revoca la sesión propia publicada por Phase', async ({ page }) => {
  test.setTimeout(180_000);
  await openScenario(page, 'priority-auto-pass');
  const cancel = page.locator('[data-decision-cancel="cancel-auto-pass"]');
  await expect(cancel).toBeVisible({ timeout: 30_000 });
  await expect(cancel).toContainText('Cancelar pase hasta la frontera de turno');
  const before = await applied(page);
  await cancel.click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(before);
  await expect(cancel).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
});
