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
 * `native-integration`) y lo restaura el WASM E2E aislado. Los fixtures de
 * objetivo paran la mesa **una acción antes** del anuncio: el test pulsa
 * «Lanzar» y es Phase quien publica `TargetSelection`, sus ranuras, su
 * `optional` y su conjunto legal. Nada de este archivo escribe un DTO ni una
 * acción legal.
 *
 * UX-TARGETING 1.1: la pila, el cementerio y el exilio se certifican en positivo
 * (dos objetivos legales por ranura, exigido por el generador), y los dos
 * fixtures `target-away-*` enseñan la misma ventana real a los dos asientos.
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
 * UX-TARGETING 1.1 · las tres familias de objetivo que 1.0 no pudo demostrar.
 *
 * 1.0 cerró estos escenarios con una aserción *negativa* («no hay anuncio»)
 * porque el fixture dejaba **un solo objetivo legal** y Phase ejecutaba el
 * lanzamiento sin preguntar: `auto_select_targets_for_ability` devuelve
 * `Some(targets)` cuando el conjunto legal admite una única asignación
 * (`game/ability_utils.rs`, CR 601.2c). No era una familia sin implementar; era
 * una mesa sin decisión. El generador de fixtures ahora exige dos objetivos
 * legales por ranura obligatoria (`report_cast_target_window`) y estos tres tests
 * son la certificación **positiva**: el anuncio sale de Phase, la superficie del
 * objetivo es la del juego (pila, visor del cementerio, visor del exilio) y la
 * elección vuelve al motor.
 */
test('pila: una carta en la pila es un objetivo y Phase pregunta cuál', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-counter-spell');
  // El objetivo existe antes del anuncio: dos hechizos del rival en la pila.
  await expect(page.locator('section[aria-label="Pila"] [data-stack-entry-id]')).toHaveCount(2);
  await castAndReachTargets(page, driver, 'Counterspell');

  await expect(prompt(page)).toHaveAttribute('data-target-slot', '1/1');
  await expect(prompt(page)).toHaveAttribute('data-target-can-skip', 'false');
  await expect(prompt(page).locator('[data-target-obligation]')).toHaveAttribute('data-target-obligation', 'mandatory');
  // La pila es la superficie: exactamente las dos cartas legales se ofrecen.
  await expect(page.locator('[data-stack-target-id]')).toHaveCount(2);
  // Y la lista accesible publica esas mismas dos, ni una más.
  const choices = prompt(page).locator('[data-target-choice]');
  await expect(choices).toHaveCount(2);

  const before = await appliedNumber(page);
  checkpoint('targeting: contrarrestar desde la lista');
  await answerWith(page, choices.first(), 'pila');
  await expectEngineTookTarget(page, before);
});

test('cementerio: una carta del cementerio se elige en su visor y vuelve al motor', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-graveyard');
  const pile = page.locator('.player-bar[data-player-id="0"] [data-zone-pile="graveyard"]');
  await expect(pile).toHaveAttribute('data-count', '2');
  await castAndReachTargets(page, driver, 'Raise Dead');

  await expect(prompt(page)).toHaveAttribute('data-target-can-skip', 'false');
  const choices = prompt(page).locator('[data-target-choice]');
  await expect(choices).toHaveCount(2);

  // La superficie del cementerio es su visor: dos cartas marcadas como objetivo.
  checkpoint('targeting: abrir el cementerio');
  await pile.click();
  const viewer = page.locator('[data-zone-viewer="graveyard"]');
  await expect(viewer).toBeVisible();
  await expect(viewer).toHaveAttribute('data-zone-targets', '2');
  const cards = viewer.locator('[data-targetable="true"]');
  await expect(cards).toHaveCount(2);

  const before = await appliedNumber(page);
  checkpoint('targeting: elegir la carta del cementerio');
  await answerWith(page, cards.first(), 'cementerio');
  await expectEngineTookTarget(page, before);
});

test('exilio: una carta del exilio se elige en su visor y vuelve al motor', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-exile');
  const pile = page.locator('.player-bar[data-player-id="0"] [data-zone-pile="exile"]');
  await expect(pile).toHaveAttribute('data-count', '2');
  await castAndReachTargets(page, driver, 'Pull from Eternity');

  await expect(prompt(page)).toHaveAttribute('data-target-can-skip', 'false');
  await expect(prompt(page).locator('[data-target-choice]')).toHaveCount(2);

  checkpoint('targeting: abrir el exilio');
  await pile.click();
  const viewer = page.locator('[data-zone-viewer="exile"]');
  await expect(viewer).toBeVisible();
  await expect(viewer).toHaveAttribute('data-zone-targets', '2');
  const cards = viewer.locator('[data-targetable="true"]');
  await expect(cards).toHaveCount(2);

  const before = await appliedNumber(page);
  checkpoint('targeting: elegir la carta del exilio');
  await answerWith(page, cards.first(), 'exilio');
  await expectEngineTookTarget(page, before);
});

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

/**
 * UX-TARGETING 1.1 · privacidad y autoridad sobre la mesa **real**.
 *
 * `target-away-real` es un estado de Phase que se serializa *dentro* del anuncio
 * de P1 (P1 lanza su Rayo) y se proyecta para P0 con `viewer: 0` — la única cosa
 * que `current_viewer` nunca produce sola. El par de fixtures fija las dos
 * mitades del contrato: con el asiento autorizado la ventana existe y se puede
 * responder (`target-away-own`), y con el otro asiento la misma ventana no ofrece
 * ni un control (`target-away-real`).
 */
test('privacidad: el asiento autorizado sí recibe la ventana real completa', async ({ page }) => {
  test.setTimeout(180_000);
  const driver = await openScenario(page, 'target-away-own');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'TargetSelection');
  // Ningún aviso de «otro asiento»: la ventana es de quien mira.
  await expect(page.locator('[data-target-other-seat]')).toHaveCount(0);
  await expect(prompt(page)).toBeVisible();
  const choices = prompt(page).locator('[data-target-choice]');
  await expect(choices).toHaveCount(2);

  const before = await appliedNumber(page);
  checkpoint('privacidad: el asiento autorizado responde');
  await answerWith(page, choices.first(), 'asiento autorizado');
  await expectEngineTookTarget(page, before);
  void driver;
});

test('privacidad: la mesa real no ofrece ningún control del asiento que no decide', async ({ page }) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/?e2e-scenario=target-away-real');
  const app = page.locator('.app');
  checkpoint('privacidad: cargar la mesa');
  await expect(app).toHaveAttribute('data-waiting', 'TargetSelection', { timeout: 30_000 });
  await expect(app).toHaveAttribute('data-viewer', '0');
  checkpoint('privacidad: la ventana es de otro asiento');

  // 1. El aviso nombra al asiento que decide y no contiene ni un botón.
  const away = page.locator('[data-target-other-seat]');
  await expect(away).toHaveCount(1);
  await expect(away).toHaveAttribute('data-target-chooser', '1');
  await expect(away.locator('button')).toHaveCount(0);
  checkpoint('privacidad: aviso inerte');

  // 2. Ninguna superficie publica candidatos ni objetivos: ni lista, ni omitir,
  //    ni pila, ni asiento, ni campo, ni visores de zona.
  for (const selector of [
    '[data-target-prompt]',
    '[data-target-choice]',
    '[data-target-skip]',
    '[data-stack-target-id]',
    '[data-player-target="true"]',
    '[data-targetable="true"]'
  ]) {
    // The selector itself is static text, so it is safe in a checkpoint — and it
    // is the fastest way for a future failure to say *which* surface leaked.
    checkpoint(`privacidad: ${selector} debe estar vacío`);
    await expect(page.locator(selector), `${selector} no puede existir para un asiento sin autoridad`).toHaveCount(0);
  }
  checkpoint('privacidad: cero controles de objetivo');

  // 3. La mano del asiento que decide no aparece en esta vista.
  await expect(page.locator('section[aria-label^="Tu mano"] [data-card-id]')).toHaveCount(0);

  // 4. La mesa no avanza: la ventana sigue siendo del otro asiento y este
  //    asiento no tiene nada que despachar.
  //
  //    Deliberadamente NO se usa `data-actions-applied` como prueba de
  //    autoridad: el arranque envía al motor la sincronización de preferencias
  //    (`SetPriorityPassingMode`, `SetPhaseStops`, auto-pass), que son acciones
  //    aplicadas y avanzan ese contador sin que este asiento haya decidido nada.
  //    Lo que se mide es la ventana y los controles, que es lo que importa.
  await page.waitForTimeout(1_000);
  await expect(app).toHaveAttribute('data-waiting', 'TargetSelection');
  await expect(app).toHaveAttribute('data-viewer', '0');
  await expect(app).toHaveAttribute('data-busy', 'false');
  await expect(page.locator('[data-target-choice]')).toHaveCount(0);
  checkpoint('privacidad: sin controles ni avance tras 1 s');
});
