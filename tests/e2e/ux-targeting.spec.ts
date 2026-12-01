import { expect, test, type Page } from '@playwright/test';
import { createBoardDriver, type BoardDriver } from './support/board-driver';
import { checkpoint } from './support/e2e-checkpoint';
import { logBoardFailureDiagnostics } from './support/failure-diagnostics.ts';
import {
  ENGINE_ACTION_OP,
  actionTraceLines,
  installEngineWorkerTrace,
  readEngineWorkerTrace,
  type WorkerTraceRequest
} from './support/engine-worker-trace';

/**
 * UX-TARGETING 1.0 · la selección de objetivos, con el motor real.
 *
 * Capa: **motor real**. Cada fixture lo produce `GameScenario` (job
 * `native-integration`) y lo restaura el WASM E2E aislado. Los cuatro fixtures
 * nuevos paran la mesa **una acción antes** del anuncio: el test pulsa «Lanzar»
 * y es Phase quien publica `TargetSelection`, sus ranuras, su `optional` y su
 * conjunto legal. Nada de este archivo escribe un DTO ni una acción legal.
 *
 * Regla de oro del archivo: un test sólo aprueba si `actions_applied` avanza
 * (el motor recibió la acción) **y** el anuncio desaparece. Una prueba que sólo
 * compruebe que un botón existe aprobaría con la implementación borrada.
 */
async function openScenario(page: Page, id: string) {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  const app = page.locator('.app');
  await expect
    .poll(
      async () => {
        const waiting = await app.getAttribute('data-waiting');
        return waiting && waiting !== 'none' ? waiting : null;
      },
      { timeout: 30_000 }
    )
    .not.toBeNull();
  const driver = createBoardDriver(page);
  // Phase's hot-seat boundary is a real dialog the player confirms; until then
  // the surface is inert. Confirm it as often as it is published.
  checkpoint('targeting: confirmar el asiento si Phase lo pide');
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await driver.settleSeat();
    if (!(await page.locator('.handoff').isVisible().catch(() => false))) break;
  }
  checkpoint('targeting: panel de decisión visible');
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
  return driver;
}

// A failed test publishes only the bounded board snapshot the CI annotator
// whitelists (waiting window, panel visibility, button count) — enough to tell a
// missing announcement from a stuck one without leaking private state.
test.afterEach(async ({ page }, info) => {
  await logBoardFailureDiagnostics(page, info);
});

const panel = (page: Page) => page.locator('section[aria-label="Decisión pendiente"]');
const prompt = (page: Page) => page.locator('[data-target-prompt]');
const applied = (page: Page) => page.locator('.app').getAttribute('data-actions-applied');
const appliedNumber = async (page: Page) => Number(await applied(page));

/**
 * Lanza la carta de la mano por la interfaz y llega al anuncio de objetivos que
 * publique Phase. Si Phase pide pago manual primero, se paga con la acción
 * principal publicada — nunca con una acción inventada.
 */
async function castAndReachTargets(page: Page, driver: BoardDriver, cardName?: string) {
  checkpoint('targeting: elegir la carta de la mano');
  const cards = driver.hand.locator('[data-card-id]');
  const card = cardName ? cards.filter({ hasText: cardName }).first() : cards.first();
  await driver.clickCard(card);
  // Named, so the manual-payment entry ("Lanzar … eligiendo el maná
  // manualmente") can never be mistaken for the cast itself.
  const cast = cardName
    ? panel(page).locator('button').filter({ hasText: new RegExp(`^Lanzar ${cardName}`) }).first()
    : panel(page).locator('button').filter({ hasText: /^Lanzar / }).first();
  await expect(cast, 'la carta elegida no ofrece «Lanzar»').toBeVisible({ timeout: 15_000 });
  // `data-busy` is the app's own dispatcher gate: pressing while it is true is a
  // click the product ignores, not a target Phase rejected.
  await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false');
  const before = await appliedNumber(page);
  checkpoint('targeting: lanzar');
  await cast.click();
  await expect.poll(() => appliedNumber(page), { timeout: 15_000 }).toBeGreaterThan(before);
  checkpoint('targeting: esperar el anuncio de Phase');

  await expect
    .poll(
      async () => {
        if (await prompt(page).count()) return 'prompt';
        const waiting = await panel(page).getAttribute('data-waiting');
        if (waiting && ['ManaPayment', 'ManaAbilityManaPayment', 'ManaSourceSelection'].includes(waiting)) {
          const primary = page.locator('[data-decision-primary]');
          if (await primary.count()) await primary.first().click({ timeout: 2_000 }).catch(() => {});
        }
        return 'waiting';
      },
      { timeout: 30_000 }
    )
    .toBe('prompt')
    .catch(async (error) => {
      const app = page.locator('.app');
      const waiting = await panel(page).getAttribute('data-waiting');
      const buttons = await panel(page).locator('button').count();
      const state = await app.evaluate((node) => ({
        applied: node.getAttribute('data-actions-applied') ?? '?',
        viewer: node.getAttribute('data-viewer') ?? '?',
        phase: node.getAttribute('data-phase') ?? '?',
        syncFailed: node.getAttribute('data-priority-sync-failed') ?? '?'
      }));
      checkpoint(`targeting: sin anuncio, ventana=${waiting ?? '?'} botones=${buttons}`);
      checkpoint(`targeting: a=${state.applied} v=${state.viewer} fase=${state.phase} sync=${state.syncFailed}`);
      for (const line of actionTraceLines(await readEngineWorkerTrace(page))) {
        checkpoint(`targeting: ${line}`);
      }
      throw error;
    });
}

/**
 * The product's own settle gate — the same facts the board driver waits for.
 *
 * `data-busy` alone is not enough: Mesa's priority-preference sync
 * (`SetPriorityPassingMode`, `SetPhaseStops`) advances Phase's revision a moment
 * later, and an action captured before that sync is rejected as stale. These
 * four attributes are the app telling us no sync is in flight.
 */
async function ready(page: Page) {
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-busy', 'false');
  await expect(app).toHaveAttribute('data-priority-sync-pending', 'false');
  await expect(app).toHaveAttribute('data-priority-sync-failed', 'false');
  await expect(app).toHaveAttribute('data-auto-pass-pending', 'false');
}

/**
 * Answer the announcement, retrying a dropped click the way a person would.
 *
 * `session.busy` gates dispatch: a click that lands inside the window the app
 * is already using is dropped before it can reach Phase. Retrying is the honest
 * interaction (not a relaxation): the final failure is still "the engine never
 * acknowledged the answer".
 */
async function answerWith(page: Page, locator: import('@playwright/test').Locator, label: string) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await ready(page);
    const before = await appliedNumber(page);
    await locator.click({ timeout: 5_000 }).catch(async () => {
      await locator.click({ force: true, timeout: 2_000 }).catch(() => {});
    });
    try {
      await expect.poll(() => appliedNumber(page), { timeout: 6_000 }).toBeGreaterThan(before);
      return;
    } catch {
      checkpoint(`targeting: ${label} reintento`);
    }
  }
  throw new Error(`Phase no recibió el objetivo (${label})`);
}

/** Confirms the engine applied the answer and the announcement closed. */
async function expectEngineTookTarget(page: Page, before: number) {
  checkpoint('targeting: el motor aplicó la elección');
  await expect.poll(() => appliedNumber(page), { timeout: 15_000 }).toBeGreaterThan(before);
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false');
}

test('hechizo sobre permanente: el campo de batalla es el mecanismo primario y la lista lo refleja', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-cast');
  await castAndReachTargets(page, driver, 'Lightning Bolt');

  // 1. El anuncio dice qué se apunta, a qué clase de cosa y con qué obligación.
  await expect(prompt(page)).toHaveAttribute('data-target-slot', '1/1');
  await expect(prompt(page)).toHaveAttribute('data-target-can-skip', 'false');
  await expect(prompt(page).locator('[data-target-irreversible]')).toBeVisible();
  await expect(prompt(page).locator('[data-target-obligation]')).toHaveAttribute('data-target-obligation', 'mandatory');

  // 2. Las entidades legales se marcan en sus superficies: asientos y campo.
  const targetablePlayers = page.locator('[data-player-target="true"]');
  await expect(targetablePlayers).toHaveCount(2);
  const count = Number(await prompt(page).getAttribute('data-target-count'));
  expect(count).toBeGreaterThan(0);

  // 3. Un toque en el asiento del rival es una selección, no una inspección.
  const before = await appliedNumber(page);
  checkpoint('targeting: asiento del rival');
  await answerWith(page, page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]'), 'asiento');
  await expectEngineTookTarget(page, before);
});

test('la lista accesible elige el mismo objetivo que la superficie, y no duplica el despacho', async ({ page }) => {
  test.setTimeout(180_000);
  await installEngineWorkerTrace(page);
  const driver = await openScenario(page, 'target-cast');
  await castAndReachTargets(page, driver, 'Lightning Bolt');

  const choices = prompt(page).locator('[data-target-choice]');
  expect(await choices.count()).toBeGreaterThan(1);
  // La lista publica los dos jugadores: elegir el primero dispararía el Rayo
  // contra su propio controlador, así que el test elige «Jugador 2».
  const rival = choices.filter({ hasText: 'Jugador 2' }).first();
  await expect(rival).toHaveAttribute('aria-label', 'Elegir Jugador 2 como objetivo');

  const before = await appliedNumber(page);
  await ready(page);
  const traceStart = (await readEngineWorkerTrace(page)).length;
  // Doble pulso: `session.busy` debe dejar pasar exactamente una acción.
  await Promise.all([rival.click({ force: true }), rival.click({ force: true }).catch(() => {})]);
  await expectEngineTookTarget(page, before);

  const trace = (await readEngineWorkerTrace(page)).slice(traceStart);
  const chooses = trace.filter(
    (entry): entry is WorkerTraceRequest =>
      entry.kind === 'request' &&
      entry.op === ENGINE_ACTION_OP &&
      (entry.payload as { action?: { type?: string } } | undefined)?.action?.type === 'ChooseTarget'
  );
  expect(chooses, 'el doble pulso no debe enviar dos ChooseTarget al Worker').toHaveLength(1);
});

test('teclado: Tab y Enter eligen un objetivo real', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-cast');
  await castAndReachTargets(page, driver, 'Lightning Bolt');

  const first = prompt(page).locator('[data-target-choice]').first();
  await first.focus();
  await expect(first).toBeFocused();
  const before = await appliedNumber(page);
  await ready(page);
  checkpoint('targeting: teclado Enter');
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.keyboard.press('Enter');
    try {
      await expect.poll(() => appliedNumber(page), { timeout: 6_000 }).toBeGreaterThan(before);
      break;
    } catch {
      await first.focus();
    }
  }
  await expectEngineTookTarget(page, before);
});

/**
 * The two scenarios whose cards the pinned engine cannot aim (see
 * `docs/UX-TARGETING-1.0.md` §Limitaciones). Phase applies the cast and answers
 * `Priority`: it never publishes a target slot, so there is nothing for an
 * announcement to be *about*.
 *
 * What the interface must do then is the audit's own rule — publish nothing it
 * cannot source — so that is what is asserted: no prompt, no candidate, and no
 * phantom target affordance on the stack row or in the zone viewer. The fixture
 * generator asserts the engine side on every run (`report_cast_target_window`),
 * so when the pin starts publishing these windows the annotation disappears and
 * the full scenario belongs back here.
 */
for (const gap of [
  {
    scenario: 'target-counter-spell',
    card: 'Counterspell',
    surface: 'section[aria-label="Pila"]',
    attribute: 'data-empty',
    expected: 'false',
    affordances: ['[data-stack-target-id]']
  },
  {
    scenario: 'target-graveyard',
    card: 'Raise Dead',
    surface: '.player-bar[data-player-id="0"] [data-zone-pile="graveyard"]',
    attribute: 'data-count',
    expected: '1',
    affordances: ['[data-zone-targets]', '[data-zone-viewer] [data-targetable="true"]']
  }
]) {
  test(`${gap.card}: sin ventana de Phase no se anuncia ningún objetivo`, async ({ page }) => {
    test.setTimeout(180_000);
    const driver = await openScenario(page, gap.scenario);
    await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
    // The target the spell would aim at is on the table; what is missing is
    // Phase's window, and that is the point.
    await expect(page.locator(gap.surface)).toHaveAttribute(gap.attribute, gap.expected);

    const cards = driver.hand.locator('[data-card-id]');
    await driver.clickCard(cards.filter({ hasText: gap.card }).first());
    const cast = panel(page).locator('button').filter({ hasText: new RegExp(`^Lanzar ${gap.card}`) }).first();
    await expect(cast, 'la carta elegida no ofrece «Lanzar»').toBeVisible({ timeout: 15_000 });
    const before = await appliedNumber(page);
    await cast.click();
    // Phase answered: the cast is applied, and it did not ask for a target.
    await expect.poll(() => appliedNumber(page), { timeout: 20_000 }).toBeGreaterThan(before);
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
    checkpoint(`${gap.scenario}: Phase aplicó el lanzamiento sin ventana`);

    await expect(prompt(page)).toHaveCount(0);
    await expect(page.locator('[data-target-choice]')).toHaveCount(0);
    await expect(page.locator('[data-target-other-seat]')).toHaveCount(0);
    await expect(page.locator('[data-target-skip]')).toHaveCount(0);
    for (const selector of gap.affordances) {
      await expect(page.locator(selector), `${selector} no puede existir sin ventana`).toHaveCount(0);
    }
  });
}

test('objetivo opcional: «Sin objetivo» existe porque Phase lo publica, no porque la UI lo decida', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-optional');
  await castAndReachTargets(page, driver, 'Gold Rush');

  await expect(prompt(page)).toHaveAttribute('data-target-optional', 'true');
  await expect(prompt(page)).toHaveAttribute('data-target-can-skip', 'true');
  const skip = prompt(page).locator('[data-target-skip]');
  await expect(skip).toBeVisible();
  await expect(skip).toContainText('omitir');
  // Omitir no es cancelar: no hay ningún control de cancelación en el anuncio.
  await expect(prompt(page)).not.toContainText(/Cancelar lanzamiento/);

  const before = await appliedNumber(page);
  checkpoint('targeting: omitir el objetivo opcional');
  await answerWith(page, skip, 'omitir');
  await expectEngineTookTarget(page, before);
});

test('dos objetivos con restricción: la segunda ranura excluye la primera', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-arc-trail');
  await castAndReachTargets(page, driver, 'Arc Trail');

  await expect(prompt(page)).toHaveAttribute('data-target-slot', '1/2');
  const firstChoices = prompt(page).locator('[data-target-choice]');
  const firstCount = await firstChoices.count();
  expect(firstCount).toBeGreaterThan(1);

  const beforeFirst = await appliedNumber(page);
  checkpoint('targeting: primera ranura');
  await answerWith(page, firstChoices.filter({ hasText: 'Jugador 2' }).first(), 'primera ranura');
  await expect.poll(() => appliedNumber(page), { timeout: 15_000 }).toBeGreaterThan(beforeFirst);

  // Segunda ranura: sigue abierta, ya nombra el primer objetivo y no lo repite.
  await expect(prompt(page)).toHaveAttribute('data-target-slot', '2/2');
  await expect(prompt(page).locator('[data-target-chosen]')).toContainText('Jugador 2');
  const secondChoices = prompt(page).locator('[data-target-choice]');
  await expect(secondChoices.filter({ hasText: 'Jugador 2' })).toHaveCount(0);
  expect(await secondChoices.count()).toBe(firstCount - 1);

  const beforeSecond = await appliedNumber(page);
  checkpoint('targeting: segunda ranura');
  await answerWith(page, secondChoices.first(), 'segunda ranura');
  await expectEngineTookTarget(page, beforeSecond);
});

test.describe('táctil', () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 812 } });

  test('un toque en el asiento elige el objetivo y no hace falta abrir la lista', async ({ page }) => {
    test.setTimeout(180_000);
    await openScenario(page, 'target-cast');
    // At 375×812 the hand lives behind its own sheet: the thumb opens it and
    // presses the card's own play control, which is the path the hand sheet
    // exposes. Nothing here reaches into the session directly.
    checkpoint('targeting: abrir la hoja de mano');
    const trigger = page.locator('.hand-trigger');
    await expect(trigger).toBeVisible({ timeout: 30_000 });
    if (!(await page.locator('.hand-sheet').count())) await trigger.tap();
    await expect(page.locator('.hand-sheet')).toBeVisible();
    const cell = page.locator('.hand-sheet .sheet-cell').filter({ hasText: 'Lightning Bolt' }).first();
    const play = cell.locator('.sheet-play');
    await expect(play, 'Phase no publicó el lanzamiento').toHaveCount(1);
    const beforeCast = await appliedNumber(page);
    checkpoint('targeting: lanzar desde la hoja');
    await play.tap();
    await expect.poll(() => appliedNumber(page), { timeout: 20_000 }).toBeGreaterThan(beforeCast);
    await expect(prompt(page)).toBeVisible({ timeout: 30_000 });
    const button = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
    const box = await button.boundingBox();
    expect(box, 'el asiento del rival no tiene geometría').not.toBeNull();
    // Objetivo táctil real: lado menor ≥ 44 px.
    expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(44);

    const before = await appliedNumber(page);
    checkpoint('targeting: toque en el asiento');
    await ready(page);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await button.tap();
      try {
        await expect.poll(() => appliedNumber(page), { timeout: 6_000 }).toBeGreaterThan(before);
        break;
      } catch {
        await ready(page);
      }
    }
    await expectEngineTookTarget(page, before);
  });
});

test('privacidad: un anuncio de otro asiento no ofrece ningún control', async ({ page }) => {
  // El laboratorio es un fixture de *interfaz*: sirve para probar la guarda que
  // el motor correcto no produce (una ventana dirigida a otro asiento).
  await page.goto('/ux?scene=targetAway');
  checkpoint('privacidad: laboratorio cargado');
  const away = page.locator('[data-target-other-seat]');
  await expect(away).toHaveCount(1);
  checkpoint('privacidad: aviso de otro asiento publicado');
  await expect(away).toBeVisible();
  await expect(away).toHaveAttribute('data-target-chooser', '1');
  await expect(page.locator('[data-target-prompt]')).toHaveCount(0);
  await expect(page.locator('[data-target-choice]')).toHaveCount(0);
  await expect(page.locator('[data-target-skip]')).toHaveCount(0);
  await expect(away.locator('button')).toHaveCount(0);
});

test('privacidad con motor real: sin ventana de objetivos no se anuncia nada', async ({ page }) => {
  test.setTimeout(180_000);
  await openScenario(page, 'target-counter-spell');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
  await expect(prompt(page)).toHaveCount(0);
  await expect(page.locator('[data-target-other-seat]')).toHaveCount(0);
});
