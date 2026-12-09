import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';
import { checkpoint } from './support/e2e-checkpoint';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

/**
 * UX-PRIORITY 1.0 · Phase-owned priority controls, seat-scoped preferences,
 * explicit pass sessions, Resolve All Own, cancellation and privacy handoff.
 *
 * All transitions here use the isolated real Phase GameScenario WASM. Tests
 * inspect engine snapshots and wait for revision changes; the UI never predicts
 * a recommendation, legal action or resolution boundary.
 */
const configuredHandoffMode = new WeakMap<Page, 'turn' | 'every'>();
const scryfallRoutes = new WeakSet<Page>();

async function openScenario(page: Page, id: string, handoffMode: 'turn' | 'every' = 'turn') {
  await page.setViewportSize({ width: 1440, height: 900 });
  if (configuredHandoffMode.get(page) !== handoffMode) {
    await page.addInitScript((mode) => {
      // Compatibility input: this is migrated to temporary P0 Full Control for
      // the fixture, preventing an automatic pass from racing the test setup.
      localStorage.setItem('mesa:autoPass', 'off');
      localStorage.setItem('mesa:handoffMode', mode);
    }, handoffMode);
    configuredHandoffMode.set(page, handoffMode);
  }
  if (!scryfallRoutes.has(page)) {
    await page.route('**/api.scryfall.com/**', (route) => route.abort());
    scryfallRoutes.add(page);
  }
  await page.goto(`/?e2e-scenario=${id}`);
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

test('UP-144: el pase usa la oferta ligada de Phase y recibe su respuesta', async ({ page }) => {
  await installEngineWorkerTrace(page);
  await openScenario(page, 'priority-empty');
  await openMoreOptions(page);
  await waitForPrioritySync(page, 'FullControl', 0);
  const pass = page.locator('[data-decision-primary]');
  await expect(pass).toBeEnabled();
  const before = await applied(page);
  const previous = await readEngineWorkerTrace(page);
  const offered = [...previous].reverse().find((entry) => entry.kind === 'response' && entry.reply?.waiting === 'Priority') as WorkerTraceResponse | undefined;
  expect(offered?.reply?.pass_submission, 'Phase debe emitir una oferta ligada en esta ventana').toBeTruthy();
  const start = previous.length;
  await pass.click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(before);
  const trace = (await readEngineWorkerTrace(page)).slice(start);
  const requests = trace.filter((entry): entry is WorkerTraceRequest => entry.kind === 'request'
    && entry.op === ENGINE_ACTION_OP
    && (entry.payload as { action?: { type?: string } })?.action?.type === 'PassPriority');
  expect(requests).toHaveLength(1);
  const request = requests[0]!;
  const payload = request.payload as { expected_revision?: number; pass_submission?: { interactionId?: unknown; response?: unknown } };
  expect(payload.expected_revision).toEqual(expect.any(Number));
  expect(payload.pass_submission?.interactionId).toBeTruthy();
  expect(payload.pass_submission?.response).toBeTruthy();
  expect(payload.pass_submission).toEqual(offered?.reply?.pass_submission);
  const replies = trace.filter((entry) => entry.kind === 'response' && entry.id === request.id && entry.workerId === request.workerId);
  expect(replies).toHaveLength(1);
  expect(replies[0]?.kind === 'response' && replies[0].reply?.ok).toBe(true);
});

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
  await expect(page.getByRole('region', { name: 'Tu mano · Jugador 2' }).getByRole('button', { name: /^Spectral Sailor/ })).toBeVisible();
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
  await expect(page.getByRole('region', { name: 'Tu mano · Jugador 2' }).getByRole('button', { name: /^Spectral Sailor/ })).toBeVisible();
});

async function putCounterspellOnStack(page: Page) {
  const driver = await openScenario(page, 'priority-resolve-own', 'every');
  const beforeCast = await applied(page);
  const bolt = driver.hand.locator('[data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
  await expect(bolt).toBeVisible();
  await driver.clickCard(bolt);
  const cast = panel(page).locator('button').filter({ hasText: 'Lanzar Lightning Bolt' }).first();
  await expect(cast).toBeVisible();
  await cast.click();
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'TargetSelection');
  // UX-TARGETING 1.0: no drawer; the candidate list is part of the announcement.
  const opponent = panel(page).locator('[data-target-choice]').filter({ hasText: 'Jugador 2' }).first();
  await expect(opponent).toBeVisible();
  await opponent.click();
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
  const handoff = page.locator('.handoff');
  await expect(handoff, 'Resolve All Own pasa P0 pero no revela la mano privada de P1').toBeVisible();
  await expect(page.locator('.app main[data-board-region]')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('section[aria-label^="Tu mano"]')).toHaveCount(0);
  await expect(page.locator('section[aria-label="Pila"]')).toHaveCount(0);
  await handoff.locator('button').click();
  await expect(page.locator('section[aria-label="Pila"] ol li')).toHaveCount(1);
  const responseCard = driver.hand.locator('[data-card-id]').filter({ hasText: 'Counterspell' }).first();
  await expect(responseCard).toBeVisible();
  await openMoreOptions(page);
  const full = advanced(page).locator('button[data-priority-mode="FullControl"]');
  await full.click();
  await waitForPrioritySync(page, 'FullControl', 0);
  await driver.clickCard(responseCard);

  const castResponse = panel(page).locator('button').filter({ hasText: 'Lanzar Counterspell' }).first();
  await expect(castResponse).toBeVisible();
  const beforeResponse = await applied(page);
  await castResponse.click();
  await expect.poll(async () => {
    const waiting = await page.locator('.app').getAttribute('data-waiting');
    const stackCount = await page.locator('section[aria-label="Pila"] ol li').count();
    return waiting === 'TargetSelection' || (waiting === 'Priority' && stackCount === 2);
  }, { timeout: 15_000 }).toBe(true);
  if (await page.locator('.app').getAttribute('data-waiting') === 'TargetSelection') {
    const boltOnStack = panel(page).locator('[data-target-choice]').filter({ hasText: 'Lightning Bolt' }).first();
    await expect(boltOnStack).toBeVisible();
    await boltOnStack.click();
  }
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeResponse);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  const stackPanel = page.locator('section[aria-label="Pila"]');
  const stack = stackPanel.locator('ol li');
  await expect(stack).toHaveCount(2);
  await expect(stack.nth(0).getByRole('button')).toHaveAccessibleName(/Se resolverá primero: Counterspell/);
  await expect(stack.nth(1).getByRole('button')).toHaveAccessibleName(/Posición 2: Lightning Bolt/);
  await expect(stackPanel).toHaveAttribute('data-empty', 'false');
  return stackPanel;
}

async function expectPointerSurface(page: Page, locator: import('@playwright/test').Locator, label: string) {
  await locator.evaluate((element) => element.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const hit = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const actual = document.elementFromPoint(x, y);
    const center = element.closest('.middle > .center');
    const centerRect = center?.getBoundingClientRect();
    return {
      belongsToTarget: !!actual && (actual === element || element.contains(actual)),
      actual: actual ? `${actual.tagName.toLowerCase()}.${typeof actual.className === 'string' ? actual.className : ''}` : null,
      center: centerRect ? { x: centerRect.x, y: centerRect.y, width: centerRect.width, height: centerRect.height, scrollHeight: center!.scrollHeight } : null,
      rail: (() => { const n = element.closest('.right-floating-dock') as HTMLElement | null; const r = n?.getBoundingClientRect(); return n && r ? { top: r.top, bottom: r.bottom, height: r.height, scrollHeight: n.scrollHeight, scrollTop: n.scrollTop, overflow: getComputedStyle(n).overflowY } : null; })(),
      target: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    };
  });
  expect(hit.belongsToTarget, `${label}: centro del control fuera de la superficie interactiva: ${JSON.stringify(hit)}`).toBe(true);
}

async function inspectStackResponse(page: Page, stackPanel: import('@playwright/test').Locator, input: 'mouse' | 'touch') {
  const before = await applied(page);
  const responseRow = stackPanel.getByRole('button', { name: /Se resolverá primero: Counterspell/ });
  await expectPointerSurface(page, responseRow, 'inspección de Counterspell');
  if (input === 'touch') await responseRow.scrollIntoViewIfNeeded();
  if (input === 'mouse') {
    await responseRow.click();
  } else {
    const box = await responseRow.boundingBox();
    expect(box, 'la fila de Counterspell debe tener área táctil visible').not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  }
  const selectedEntryId = await responseRow.getAttribute('data-stack-entry-id');
  expect(selectedEntryId, 'Phase stack-entry ID must be a decimal object identity').toMatch(/^\d+$/);
  // Rows only: the open inspection section also carries `data-stack-entry-id`
  // for the same identity, and counting it as a third row is not a duplicate.
  const entryIdentities = await stackPanel.locator('ol li > button[data-stack-entry-id]').evaluateAll((rows) => rows.map((row) => row.getAttribute('data-stack-entry-id')));
  expect(entryIdentities).toHaveLength(2);
  expect(new Set(entryIdentities).size, 'visible stack rows must keep distinct Phase identities').toBe(entryIdentities.length);
  await expect(responseRow).toHaveAttribute('aria-pressed', 'true');
  await expect(responseRow).toHaveAttribute('data-stack-entry-id', selectedEntryId!);
  const details = page.locator('.inspection[aria-label="Detalles de Counterspell"]');
  await expect(details).toHaveAttribute('data-stack-entry-id', selectedEntryId!);
  await expect(details.locator('[aria-label="Objetivos publicados por Phase"]')).toBeVisible();
  const target = details.getByRole('button', { name: 'Inspeccionar objetivo Lightning Bolt' });
  await expect(target).toBeVisible();
  await expectPointerSurface(page, target, 'inspección del objetivo publicado por Phase');
  if (input === 'touch') await target.scrollIntoViewIfNeeded();
  const targetObjectId = await target.getAttribute('data-target-object-id');
  expect(targetObjectId, 'Phase-published target must have a decimal object identity').toMatch(/^\d+$/);
  await expect(target).toHaveAttribute('data-target-object-id', targetObjectId!);
  if (input === 'mouse') {
    await target.click();
  } else {
    const box = await target.boundingBox();
    expect(box, 'el objetivo publicado debe tener área táctil visible').not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  }
  const dialog = page.getByRole('dialog', { name: 'Carta ampliada' });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('h2')).toHaveText('Lightning Bolt');
  await expect(dialog.locator('[data-card-id]').first()).toHaveAttribute(
    'data-card-id', await target.getAttribute('data-target-object-id') ?? ''
  );
  const closeDialog = dialog.getByRole('button', { name: 'Cerrar' });
  await expectPointerSurface(page, closeDialog, 'cierre de la inspección ampliada');
  if (input === 'touch') await closeDialog.scrollIntoViewIfNeeded();
  if (input === 'mouse') {
    await closeDialog.click();
  } else {
    const box = await closeDialog.boundingBox();
    expect(box).not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  }
  const closeDetails = page.getByRole('button', { name: 'Cerrar detalles' });
  await expectPointerSurface(page, closeDetails, 'cierre de los detalles de Counterspell');
  if (input === 'touch') await closeDetails.scrollIntoViewIfNeeded();
  if (input === 'mouse') {
    await closeDetails.click();
  } else {
    const box = await closeDetails.boundingBox();
    expect(box).not.toBeNull();
    await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
  }
  await expect(responseRow).toHaveAttribute('aria-pressed', 'false');
  await expect(details).toHaveCount(0);
  expect(await applied(page)).toBe(before);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
}

async function capturePriorityContext(page: Page) {
  return page.evaluate(() => {
    const app = document.querySelector<HTMLElement>('.app');
    const decision = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
    const stack = document.querySelector<HTMLElement>('section[aria-label="Pila"]');
    const preference = JSON.parse(localStorage.getItem('mesa:priorityPreferences') ?? '{}');
    const viewer = Number(app?.dataset.viewer);
    return {
      activeSeat: viewer,
      activePlayer: app?.dataset.activePlayer ?? null,
      prioritySeat: app?.dataset.priorityPlayer ?? null,
      priorityMode: document.querySelector<HTMLElement>('[data-advanced-surface]')?.dataset.enginePriorityMode
        ?? preference[String(viewer)]?.mode ?? null,
      decision: decision ? {
        published: decision.dataset.waiting ?? null,
        controls: Array.from(decision.querySelectorAll<HTMLButtonElement>('button')).filter((button) => !button.disabled).map((button) => ({
          text: button.innerText.trim().replace(/\s+/g, ' ').slice(0, 100),
          key: button.dataset.decisionPrimary ?? button.dataset.decisionAction ?? null
        }))
      } : null,
      revision: Number(app?.dataset.actionsApplied ?? -1),
      automaticPassesAccepted: Number(app?.dataset.autoPasses ?? 0),
      autoPassPending: app?.dataset.autoPassPending ?? null,
      priorityPassPending: app?.dataset.priorityPassPending ?? null,
      handoff: !!document.querySelector('.handoff'),
      stack: {
        count: stack ? Number(stack.dataset.count) : null,
        objects: Array.from(stack?.querySelectorAll<HTMLElement>('[data-stack-entry-id]') ?? []).map((row) => ({
          id: row.dataset.stackEntryId ?? null,
          label: row.getAttribute('aria-label')
        }))
      }
    };
  });
}

/**
 * Confirms every privacy handoff published right now, one button at a time.
 *
 * Phase can publish the next seat's handoff in the same commit that answers the
 * previous one, so waiting for the node to disappear is a race: the check waits
 * for the handoff (or the viewer) to actually change, and stops as soon as no
 * handoff is published.
 */
async function confirmHandoffs(page: Page, limit = 4) {
  const handoffState = () => page.evaluate(() => {
    const handoff = document.querySelector<HTMLElement>('.handoff');
    const app = document.querySelector<HTMLElement>('.app');
    return {
      handoff: handoff ? (handoff.querySelector('h2')?.textContent ?? '').trim() : null,
      viewer: app?.dataset.viewer ?? null
    };
  });
  for (let attempt = 0; attempt < limit; attempt++) {
    const handoff = page.locator('.handoff');
    if (!(await handoff.isVisible().catch(() => false))) return;
    const before = await handoffState();
    await handoff.locator('button').click();
    await expect.poll(async () => {
      const now = await handoffState();
      return now.handoff === null || now.handoff !== before.handoff || now.viewer !== before.viewer;
    }, { timeout: 15_000, message: `the handoff confirmed for ${JSON.stringify(before)} must publish a new seat` }).toBe(true);
  }
}

async function resolveCounterspellAndContinue(page: Page, testInfo?: TestInfo) {
  const p1Pass = panel(page).locator('[data-decision-primary]');
  const beforePriority = await capturePriorityContext(page);
  const manualP1Pass = p1Pass.filter({ hasText: 'Pasar' });
  if (beforePriority.activeSeat === 1 && beforePriority.prioritySeat === '1' && await manualP1Pass.isVisible().catch(() => false)) {
    await manualP1Pass.click();
    await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforePriority.revision);
  } else {
    // No manual pass was published: the only acceptable alternative is an
    // advance Phase itself accepted, proven by its own counters.
    const advancedByPhase = await expect.poll(async () => {
      const current = await capturePriorityContext(page);
      return current.prioritySeat === '0'
        && (current.revision > beforePriority.revision || current.automaticPassesAccepted > beforePriority.automaticPassesAccepted);
    }, { timeout: 5_000, message: `Phase should either publish P1's pass or advance priority itself; before=${JSON.stringify(beforePriority)} after=${JSON.stringify(await capturePriorityContext(page))}` }).toBe(true).then(() => true).catch(() => false);
    if (!advancedByPhase) {
      throw new Error(`No legal manual pass was published and Phase did not prove an accepted automatic pass: ${JSON.stringify({ before: beforePriority, current: await capturePriorityContext(page) })}`);
    }
  }
  const afterP1Pass = await capturePriorityContext(page);
  expect(afterP1Pass.prioritySeat, `P1 pass must hand priority to P0: ${JSON.stringify(afterP1Pass)}`).toBe('0');
  const p0Handoff = page.locator('.handoff');
  await expect(p0Handoff, `the privacy handoff to P0 must remain visible: ${JSON.stringify(afterP1Pass)}`).toBeVisible();
  await expect(page.locator('.app main[data-board-region]')).toHaveAttribute('aria-hidden', 'true');
  await p0Handoff.locator('button').click();
  // Seat 0's window may be answered by Mesa or already filled by Phase's own
  // pass; confirming whatever handoff Phase publishes next is the only honest
  // expectation, and no control is clicked on a seat that is not being shown.
  await confirmHandoffs(page);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');

  // Seat 0 keeps its own Phase preference: with Standard it may pass its window
  // automatically, which resolves the stack without any Mesa dispatch. Both
  // outcomes are legal; the test proves whichever Phase publishes instead of
  // fabricating a manual pass, and never clicks a control that is not there.
  const beforeResolution = await capturePriorityContext(page);
  const p0Pass = panel(page).locator('[data-decision-primary]').filter({ hasText: 'Pasar' });
  const manualWindow = await expect.poll(async () => {
    const current = await capturePriorityContext(page);
    if (current.handoff || current.stack.count === 0) return 'automatic';
    return (await p0Pass.isVisible().catch(() => false)) ? 'manual' : 'waiting';
  }, { timeout: 30_000, message: `P0 must either publish a pass or have it accepted by Phase; before=${JSON.stringify(beforeResolution)} current=${JSON.stringify(await capturePriorityContext(page))}` })
    .not.toBe('waiting').then(() => p0Pass.isVisible().catch(() => false)).catch(() => false);

  let manualDispatches = 0;
  if (manualWindow) {
    // Phase can close that window (its own pass, or the next handoff) between
    // the poll and the click. A bounded attempt keeps the expectation without
    // hanging on a control that no longer exists; the proof below then has to
    // come from Phase's published counters.
    const clicked = await p0Pass.click({ timeout: 5_000 }).then(() => true).catch(() => false);
    if (clicked) {
      manualDispatches = 1;
      await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeResolution.revision);
    }
  }

  // Resolution is Phase's: the stack drains, then any handoff produced by the
  // seat change is confirmed before the next legal action is offered.
  let afterResolution: Awaited<ReturnType<typeof capturePriorityContext>> | undefined;
  await expect.poll(async () => {
    await confirmHandoffs(page);
    const current = await capturePriorityContext(page);
    if (!current.handoff && current.decision?.published === 'Priority' && current.stack.count === 0) {
      afterResolution = current;
      return true;
    }
    return false;
  }, { timeout: 30_000 }).toBe(true);
  if (!afterResolution) throw new Error('Phase did not publish the resolved stack and a visible priority decision together');
  // The proof window starts when P1's pass handed priority to P0: seat 0's
  // window may be answered by Mesa or filled by Phase before the UI settles.
  const provenAdvance = afterResolution.revision > afterP1Pass.revision
    || afterResolution.automaticPassesAccepted > afterP1Pass.automaticPassesAccepted;
  expect(provenAdvance,
    `The stack drained only through a Phase-accepted advance; afterP1Pass=${JSON.stringify(afterP1Pass)} after=${JSON.stringify(afterResolution)}`).toBe(true);
  expect(afterResolution.revision - beforeResolution.revision)
    .toBeGreaterThanOrEqual(manualDispatches);
  expect(afterResolution.stack.count).toBe(0);

  const history = page.locator('section[aria-label="Registro de la partida"]');
  // The compact log itself lives inside the game-menu disclosure.
  const gameMenu = page.locator('.game-menu');
  // A later accepted automatic pass can replace this surface with a privacy
  // handoff even after the resolved snapshot was read. Cross the real dialog
  // and retry a bounded click rather than waiting behind an overlay forever.
  await expect.poll(async () => {
    await confirmHandoffs(page);
    if (await gameMenu.getAttribute('open') !== null) return true;
    await gameMenu.locator(':scope > summary').click({ timeout: 2_000 }).catch(() => {});
    return await gameMenu.getAttribute('open') !== null;
  }, { timeout: 30_000, message: 'Open the game menu through any privacy handoff after resolution' }).toBe(true);
  await history.locator('details summary').click();
  await expect(history).toContainText('Lightning Bolt fue contrarrestado.');
  if (testInfo) await page.screenshot({ path: testInfo.outputPath('stack-counterspell-resolved-1440.png'), animations: 'disabled' });
  checkpoint('stack response: Phase resolvió Counterspell y retiró Lightning Bolt de la pila');

  const nextAction = panel(page).locator('[data-decision-primary]');
  await expect(nextAction).toBeVisible();
  const beforeNextAction = await applied(page);
  await nextAction.click();
  await expect.poll(() => applied(page), { timeout: 30_000 }).toBeGreaterThan(beforeNextAction);
  checkpoint('stack response: la interacción posterior vuelve a ejecutar una acción legal');
}

test('Resolve All propio no solicita consentimiento compartido', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const stackPanel = await putCounterspellOnStack(page);

  // Targets are deliberately inspect-on-demand: first inspect the actual
  // response row, then assert its Phase-published spell target.
  // Opening a target's card view is read-only: it must not dispatch a game action.
  const responseEntry = stackPanel.getByRole('button', { name: /Se resolverá primero: Counterspell/ });
  const beforeInspect = await applied(page);
  checkpoint('stack inspect: preparar enfoque teclado de la respuesta superior');
  await responseEntry.focus();
  checkpoint('stack inspect: respuesta superior recibió foco');
  await page.keyboard.press('Enter');
  checkpoint('stack inspect: Enter activó la inspección de la respuesta');
  await expect(responseEntry).toHaveAttribute('aria-pressed', 'true');
  checkpoint('stack inspect: la selección accesible quedó marcada');
  const responseDetails = page.locator('.inspection[aria-label="Detalles de Counterspell"]');
  await expect(responseDetails).toBeVisible();
  await expect(responseDetails.locator('[aria-label="Objetivos publicados por Phase"]')).toBeVisible();
  await expect(responseEntry).toHaveAttribute('data-stack-entry-id', /^\d+$/);
  const inspectTarget = responseDetails.getByRole('button', { name: 'Inspeccionar objetivo Lightning Bolt' });
  await expect(inspectTarget).toBeVisible();
  await expect(inspectTarget).toHaveAttribute('data-target-object-id', /^\d+$/);
  await expect(responseDetails.locator('.target')).toHaveCount(1);
  checkpoint('stack inspect: mostrar el objetivo publicado por Phase dentro de Counterspell');
  await page.screenshot({ path: testInfo.outputPath('stack-response-selected-1440.png'), animations: 'disabled' });
  checkpoint('stack inspect: abrir inspección de objetivo sin acción');
  await inspectTarget.click();
  const inspection = page.getByRole('dialog', { name: 'Carta ampliada' });
  await expect(inspection).toBeVisible();
  await expect(inspection.locator('h2')).toHaveText('Lightning Bolt');
  await expect(inspection.locator('[data-card-id]').first()).toHaveAttribute(
    'data-card-id', await inspectTarget.getAttribute('data-target-object-id') ?? ''
  );
  checkpoint('stack inspect: validar la identidad publicada del objetivo');
  await page.screenshot({ path: testInfo.outputPath('stack-target-inspection-1440.png'), animations: 'disabled' });
  expect(await applied(page)).toBe(beforeInspect);
  await inspection.getByRole('button', { name: 'Cerrar' }).click();
  expect(await applied(page)).toBe(beforeInspect);
  await expect(responseDetails).toBeVisible();
  await page.getByRole('button', { name: 'Cerrar detalles' }).click();
  expect(await applied(page)).toBe(beforeInspect);
  await expect(responseDetails).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  checkpoint('stack inspect: cerrar detalles sin cambiar decisión ni consumir prioridad');
  await resolveCounterspellAndContinue(page, testInfo);
});

for (let repetition = 1; repetition <= 20; repetition += 1) {
  test(`respuesta Counterspell repetición ${repetition} de 20: lanzar, inspeccionar, resolver y recuperar`, async ({ page }) => {
    // Each repetition is a whole journey: two real casts, a touch/mouse
    // inspection with three dialogs and Phase's resolution. Under a sharded
    // 2-worker Chromium box the default 120 s is not a correctness budget, and
    // every assertion below keeps its own (much shorter) waits.
    test.setTimeout(240_000);
    const stackPanel = await putCounterspellOnStack(page);
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
    await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
    await expect(stackPanel.locator('ol li')).toHaveCount(2);
    await expect(stackPanel.locator('ol li').first().getByRole('button'))
      .toHaveAccessibleName(/Se resolverá primero: Counterspell/);
    await inspectStackResponse(page, stackPanel, 'mouse');
    await resolveCounterspellAndContinue(page);
  });
}

test.describe('inspección táctil de la respuesta', () => {
  test.use({ hasTouch: true });
  test('tap inspecciona Counterspell y su objetivo sin alterar prioridad, luego Phase resuelve', async ({ page }) => {
    const stackPanel = await putCounterspellOnStack(page);
    await page.setViewportSize({ width: 390, height: 844 });
    const before = await applied(page);
    await inspectStackResponse(page, stackPanel, 'touch');
    expect(await applied(page)).toBe(before);
    await page.setViewportSize({ width: 1440, height: 900 });
    await resolveCounterspellAndContinue(page);
  });
});

test('pila activa e hit-testing en la matriz responsive 320–1920 px', async ({ page }, testInfo) => {
  // Eight full inspections, resolution, and an eleven-entry stack share this
  // journey; retain the per-interaction limits but allow the sharded runner time.
  test.setTimeout(240_000);
  const stackPanel = await putCounterspellOnStack(page);
  const viewports = [
    { width: 320, height: 844 }, { width: 375, height: 812 },
    { width: 390, height: 844 }, { width: 768, height: 1024 },
    { width: 1024, height: 768 }, { width: 1280, height: 720 },
    { width: 1440, height: 900 }, { width: 1920, height: 1080 }
  ];
  for (const [index, { width, height }] of viewports.entries()) {
    const theme = index % 2 === 0 ? 'light' : 'dark';
    await page.getByLabel('Menú de partida').click();
    await page.getByRole('button', { name: 'Ajustes' }).click({ timeout: 5_000 });
    await page.getByRole('combobox', { name: 'Tema' }).selectOption(theme);
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    await page.getByRole('button', { name: 'Cerrar' }).click();
    await page.getByLabel('Menú de partida').click();
    await page.setViewportSize({ width, height });
    await expect(stackPanel).toBeVisible();
    await expect(stackPanel.locator('ol li')).toHaveCount(2);
    const dimensions = await page.locator('.layout').evaluate((node) => ({ client: node.clientWidth, scroll: node.scrollWidth }));
    expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.client + 1);
    await inspectStackResponse(page, stackPanel, 'mouse');
    await page.screenshot({ path: testInfo.outputPath(`stack-counterspell-${width}.png`), animations: 'disabled' });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await resolveCounterspellAndContinue(page);

  // Phase's scenario has eleven real casts, now grouped into four visual rows.
  // Check that projection first; suppress only the grouping DTO synthetically
  // afterwards to stress scrolling eleven individually addressable entries.
  const longDriver = await openScenario(page, 'priority-long-stack');
  const longStack = page.locator('section[aria-label="Pila"]');
  await expect(longStack).toHaveAttribute('data-count', '11');
  await expect(longStack.locator('ol li')).toHaveCount(4);
  const ids = await longStack.locator('ol li > button[data-stack-entry-id]').evaluateAll((buttons) =>
    buttons.flatMap((button) => (button.getAttribute('data-stack-member-ids') ?? '').split(' ').filter(Boolean)));
  expect(new Set(ids).size).toBe(11);
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const snapshot = session.snapshot!;
    session.snapshot = { ...snapshot, derived: { ...snapshot.derived, stack_display_groups: [] } };
  });
  const longRows = longStack.locator('ol li');
  await expect(longRows).toHaveCount(11);
  // The next-to-resolve entry is drawn at the bottom of Phase's fan, even
  // though accessible DOM order starts with it.
  const topRow = longRows.first().getByRole('button');
  // Ungrouping moves the keyed rows; wait for the actual scroll extent rather
  // than measuring midway through the layout transition.
  await expect.poll(async () => longStack.locator('.stack-list').evaluate(node => node.scrollHeight > node.clientHeight), { timeout: 3_000 }).toBe(true);
  await expectPointerSurface(page, topRow, 'siguiente entrada de la pila extensa');
  const rail = await longStack.locator('.stack-list').evaluate((node) => ({ client: node.clientHeight, scroll: node.scrollHeight, top: node.scrollTop }));
  expect(rail.scroll).toBeGreaterThan(rail.client);
  expect(rail.top).toBeGreaterThan(0);
  const longName = longRows.filter({ hasText: 'Swords to Plowshares' }).getByRole('button').first();
  await expect(longName).toContainText('Swords to Plowshares');
  await expectPointerSurface(page, longName, 'nombre extenso de carta en la pila');
  const beforeInspection = await applied(page);
  await longName.click();
  await expect(longName).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.inspection[aria-label="Detalles de Swords to Plowshares"]')).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('stack-long-names-expanded-1440.png'), animations: 'disabled' });
  await page.getByRole('button', { name: 'Cerrar detalles' }).click();
  expect(await applied(page)).toBe(beforeInspection);
  expect(await longDriver.app.getAttribute('data-waiting')).toBe('Priority');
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
