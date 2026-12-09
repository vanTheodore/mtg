import { expect, test, type Page } from '@playwright/test';
import {
  ENGINE_ACTION_OP,
  installEngineWorkerTrace,
  readEngineWorkerTrace,
  type WorkerTraceRequest,
  type WorkerTraceResponse
} from './support/engine-worker-trace';

/** Hand is inline like Phase; fixture tests exercise presentation only. */
test.use({ hasTouch: true });
const SIZES = [
  { width: 320, height: 844 }, { width: 375, height: 844 },
  { width: 390, height: 844 }, { width: 844, height: 390 }
] as const;

async function fixture(page: Page, cards: number, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.route('**/cards.scryfall.io/**', (route) => route.abort());
  await page.goto(`/stress?hand=${cards}&tokens=0&mirror=0`);
  await expect(page.locator('.hand-zone')).toBeVisible();
}

for (const size of SIZES) {
  test(`mano en línea sin desborde y con toque efectivo — ${size.width}×${size.height}`, async ({ page }) => {
    await fixture(page, 15, size);
    const cards = page.locator('.hand-zone .hand-card [data-card-id]');
    await expect(cards).toHaveCount(15);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    // Verify real hit testing on every card after scrolling, not just boxes or
    // DOM presence. Moving focus lifts a card in the overlapping fan.
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await card.focus();
      expect(await card.evaluate(element => {
        const r = element.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return !!hit && element.contains(hit);
      }), `carta inaccesible a ${size.width}×${size.height}`).toBe(true);
    }
  });
}

test('quince cartas son legibles y la última es alcanzable en el drawer móvil', async ({ page }, testInfo) => {
  await scriptedActions(page, 15);
  const fan = page.locator('.hand-zone .hand-card [data-card-id]');
  await expect(fan).toHaveCount(15);
  await page.getByRole('button', { name: /ver toda la mano/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Mano (15)' });
  const cards = drawer.locator('[data-card-id]');
  await expect(cards).toHaveCount(15);
  const ids = await cards.evaluateAll(elements => elements.map(e => e.getAttribute('data-card-id')));
  expect(new Set(ids).size).toBe(15);
  const widths = await cards.evaluateAll(elements => elements.map(e => e.getBoundingClientRect().width));
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(70);
  await cards.last().scrollIntoViewIfNeeded();
  await cards.last().focus();
  await expect(cards.last()).toBeFocused();
  await expect(cards.last()).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath('drawer-hand-15-390.png') });
  await testInfo.attach('drawer-hand-15-390.json', { body: JSON.stringify({ widths, ids }), contentType: 'application/json' });
});

test('inspeccionar no despacha y Escape cierra el detalle', async ({ page }) => {
  await scriptedActions(page, 7);
  const card = page.locator('.hand-zone .hand-card').first();
  const before = await page.locator('.app').getAttribute('data-actions-applied');
  await card.locator('[data-card-id]').focus();
  await page.keyboard.press('Tab');
  const inspect = card.getByRole('button', { name: /^Ampliar / });
  await expect(inspect).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Carta ampliada' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Forest' })).toBeVisible();
  expect(await page.locator('.app').getAttribute('data-actions-applied')).toBe(before);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(inspect).toBeFocused();
});

test('la mano vacía lo dice, no se rompe', async ({ page }) => {
  await fixture(page, 0, { width: 390, height: 844 });
  await expect(page.locator('.hand-zone .empty-hand')).toHaveText(/vacía/i);
  await expect(page.locator('.hand-zone [data-card-id]')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('la mano conserva sus cartas al girar y al ampliar a escritorio', async ({ page }) => {
  await fixture(page, 10, { width: 390, height: 844 });
  const zone = page.locator('.hand-zone');
  const original = await zone.elementHandle();
  for (const size of [{ width: 844, height: 390 }, { width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await expect(zone.locator('.hand-card [data-card-id]')).toHaveCount(10);
    expect(await zone.evaluate((element, previous) => element === previous, original)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    const last = zone.locator('.hand-card [data-card-id]').last();
    await last.focus();
    await expect(last).toBeFocused();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
  }
});

/**
 * UX-HAND 1.1 — the part of the suite that needs real Phase.
 *
 * Two engines, deliberately separate:
 *
 *  - **Scripted legality** (`/stress?actions=1`): the fixture publishes an
 *    explicit `legal.by_object` per card and answers dispatches through a stub
 *    client. It is not a rules engine; it exists so the hand's own contracts —
 *    "ambiguous actions must not be guessed", "an activation is never
 *    invisible", "a rejection keeps the selection available" — can be asserted without
 *    pretending to be Phase.
 *  - **Real WASM** (`/?autostart`): the guarantees that only Phase can make.
 *    These must FAIL when the engine is missing, never skip: a suite that goes
 *    green because nothing ran is the thing this milestone exists to prevent.
 *    Set `MESA_ENGINE_REQUIRED=0` only to run the rest of the file on purpose.
 */

const ENGINE_REQUIRED = process.env.MESA_ENGINE_REQUIRED !== '0';

async function scriptedActions(page: Page, cards = 12, query = '') {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.route('**/cards.scryfall.io/**', (route) => route.abort());
  await page.goto(`/stress?hand=${cards}&tokens=0&mirror=0&actions=1${query}`);
  await expect(page.locator('.hand-zone [data-card-id]').first()).toBeVisible();
}

/** Fixed actions in /stress are a scripted UI fixture, not Phase rules. */
test.describe('legalidad explícita (fixture con acciones)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  async function drawer(page: Page, count = 6) {
    await scriptedActions(page, count);
    await page.getByRole('button', {name:/ver toda la mano/}).tap();
    const panel = page.getByRole('dialog', {name:`Mano (${count})`});
    await expect(panel).toBeVisible();
    return panel;
  }

  test('una carta con lanzamiento y activación no se ejecuta de un toque', async ({ page }) => {
    const panel=await drawer(page);
    const card=panel.locator('[data-card-id="1002"]');
    const before=await page.locator('.app').getAttribute('data-actions-applied');
    await card.tap();
    const choice=panel.getByRole('region',{name:'Acciones de Insectile Aberration'});
    await expect(choice).toBeVisible();
    await expect(card.locator('[data-ability-choice-ring]')).toHaveCount(1);
    const labels=(await choice.locator('button').allInnerTexts()).map(t=>t.trim());
    expect(labels.filter(text=>/^Lanzar/.test(text))).toHaveLength(1);
    expect(labels.filter(text=>/^Activar/.test(text))).toEqual(['Activar · Ciclar · {2} y Descartar 1 carta','Activar · Girar un permanente']);
    expect(await page.locator('.app').getAttribute('data-actions-applied')).toBe(before);
    await choice.getByRole('button',{name:'Cancelar'}).tap();
    await expect(choice).toHaveCount(0);
    await expect(card.locator('[data-ability-choice-ring]')).toHaveCount(0);
    expect(await page.locator('.app').getAttribute('data-actions-applied')).toBe(before);
  });

  test('una habilidad activada sigue visible y accionable', async ({ page }) => {
    const panel=await drawer(page);
    const card=panel.locator('[data-card-id="1004"]');
    await card.tap();
    const activation=panel.getByRole('region',{name:'Acciones de Insectile Aberration'}).getByRole('button',{name:/Activar.*Ciclar/});
    await expect(activation).toBeVisible();
    await expect(activation).toBeEnabled();
    await expect(card.locator('[data-ability-choice-ring]')).toHaveCount(1);
  });

  test('las alternativas del mismo lanzamiento se identifican', async ({ page }) => {
    const panel=await drawer(page);
    const card=panel.locator('[data-card-id="1003"]');
    await card.tap();
    const choice=panel.getByRole('region',{name:'Acciones de Lightning Bolt'});
    const labels=(await choice.locator('button').allInnerTexts()).map(t=>t.trim()).filter(t=>/^Lanzar/.test(t));
    await expect(card.locator('[data-ability-choice-ring]')).toHaveCount(1);
    expect(labels).toHaveLength(2);
    expect(new Set(labels).size).toBe(2);
    expect(labels.join(' | ')).toContain('Adventure');
    expect(labels.join(' | ')).toContain('alternativa');
  });

  test('la proyección no duplica ni pierde acciones publicadas', async ({ page }) => {
    // Unique non-consuming offers dispatch directly like Phase. Ambiguous or
    // consuming offers require an explicit chooser; an empty offer inspects.
    for (const [id, expected] of [[1000,1],[1001,1],[1002,3],[1003,2],[1004,1],[1005,0]] as const) {
      const panel=await drawer(page);
      await page.evaluate(async () => {
        const path='/src/lib/game/session.svelte.ts';
        const {session}=await import(/* @vite-ignore */path);
        const client=session.client;
        const original=client.action.bind(client);
        (window as any).drawerRequests=[];
        client.action=async (...args:any[])=>{
          if(!['SetPriorityPassingMode','SetPhaseStops'].includes(args[1]?.type)) (window as any).drawerRequests.push(args[1]);
          return original(...args);
        };
      });
      await panel.locator(`[data-card-id="${id}"]`).tap();
      const chooser=panel.locator('section.choices');
      if(id===1000 || id===1001) {
        await expect(panel).not.toBeVisible();
        await expect.poll(()=>page.evaluate(()=>(window as any).drawerRequests.length)).toBe(1);
        const requests=await page.evaluate(()=>(window as any).drawerRequests);
        expect(requests[0].data.object_id).toBe(id);
        expect(requests[0].type).toBe(id===1000?'PlayLand':'CastSpell');
      } else if(expected) {
        await expect(chooser.locator('button:not(:text-is("Cancelar"))'),`acciones del objeto ${id}`).toHaveCount(expected);
        expect(await page.evaluate(()=>(window as any).drawerRequests)).toEqual([]);
      } else {
        await expect(panel).not.toBeVisible();
        await expect(page.getByRole('dialog',{name:'Carta ampliada'})).toBeVisible();
        expect(await page.evaluate(()=>(window as any).drawerRequests)).toEqual([]);
      }
    }
  });
});

/**
 * UX-HAND 1.1 contracts that do not need a specific card: the press contract
 * itself. They use the same deterministic deck, so "there is a legal action"
 * is a fact of the deck, not luck of the shuffle.
 */

/** Load a raw engine state emitted by Phase's GameScenario runner. */
async function startGameScenario(page: Page, id: string, strictHandoff = false) {
  await page.addInitScript((strict) => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', strict ? 'every' : 'turn');
  }, strictHandoff);
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  await expect(page.locator('.hand-zone'), `no se montó el estado GameScenario ${id}`).toBeVisible({ timeout: 120_000 });
  await expect(page.locator('.app')).toHaveAttribute('data-phase', 'PreCombatMain');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
}

/**
 * UX-HAND 1.2 — B. Deterministic scenarios.
 *
 * A random opening hand cannot be a precondition: on one seed it holds Lightning
 * Bolt, on the next it does not, and the run that "passed" proved nothing. These
 * scenarios build the deck through the product's own builder and read every
 * number back from Phase.
 *
 * Layer: **real engine** (`/?autostart`, WASM from CI). The deck is a list of
 * card names; what a card may do, what a target is worth and what a payment
 * costs are Phase's answers, never this file's.
 *
 * Deck (40 cards, both seats identical, so a seat change changes identity and
 * not shape):
 *   - **Mountain** — the deterministic mana. Playing the deck's own land is a
 *     special action: it needs a main phase but no mana, so 14 copies make one
 *     available without depending on the shuffle.
 *   - **Lightning Bolt** — the deterministic cast that needs a target and, at
 *     `Manual`, a payment.
 *   - **Savannah Lions** — the deterministic permanent, so the board really gains
 *     a card.
 */
const SCENARIO_DECK = ['14 Mountain', '12 Lightning Bolt', '14 Savannah Lions'].join('\n');

/** The seat dialog is the product's privacy guard: the player passes it. */
async function passSeat(page: Page) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const handoff = page.locator('.handoff');
    if (!(await handoff.isVisible().catch(() => false))) return;
    await handoff.locator('button').first().tap({ timeout: 3_000 }).catch(() => {});
    await page.waitForTimeout(250);
  }
}

/**
 * Select a real player target directly from the seat bar.
 *
 * UX-TARGETING 1.0 also publishes the same sentence inside the announcement's
 * candidate list, so the locator is scoped to the seat: this helper exists to
 * prove the *board* path works, not the list.
 */
async function choosePlayerTarget(page: Page, playerNumber: number) {
  const target = page.locator(
    `section[aria-label="Jugador ${playerNumber}"] button.targetable`
  );
  await expect(target, `Phase no publicó al Jugador ${playerNumber} como objetivo`).toBeVisible();
  await target.tap();
}

/** Pass one actual priority window through the rendered legal action. */
async function passPriority(page: Page) {
  const pass = page.locator('section[aria-label="Decisión pendiente"] button:visible').filter({ hasText: /^Pasar/ }).first();
  await expect(pass, 'Phase no publicó Pasar prioridad').toBeVisible();
  await pass.tap();
  await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false');
}

/** Import the deterministic deck through the builder and start the game. */
async function startScenarioDeck(page: Page) {
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Mesa', exact: true })).toBeVisible();
  // This control belongs to the lobby; Phase's in-game HUD no longer exposes it.
  const autoPass = page.getByRole('checkbox', { name: 'Pase recomendado por Phase (se desactiva con Control total)' });
  await autoPass.uncheck();
  await expect(autoPass).not.toBeChecked();
  await page.getByRole('button', { name: 'Mis mazos' }).click();
  await page.getByRole('button', { name: 'Importar lista' }).click();
  await page.getByLabel(/Pega una lista/).fill(SCENARIO_DECK);
  await page.getByRole('button', { name: 'Convertir lista' }).click();
  await expect(page.getByTestId('deck-total')).toHaveText('40 cartas');
  await page.getByRole('button', { name: 'Jugar con este mazo' }).click();
  // Hard engine guard: without WASM these scenarios would go green proving
  // nothing, so they FAIL. `MESA_ENGINE_REQUIRED=0` is the only word that lets a
  // local run skip them, and CI never sets it.
  const engineMissing = page.getByText(/No se pudo descargar el motor WASM/);
  await expect
    .poll(async () => (await engineMissing.count()) > 0 || (await page.locator('.hand-zone').count()) > 0, { timeout: 240_000 })
    .toBe(true);
  if (await engineMissing.count()) {
    const reason = 'el motor WASM no está disponible: los escenarios deterministas son la garantía funcional y no pueden omitirse';
    if (ENGINE_REQUIRED) throw new Error(reason);
    test.skip(true, reason);
  }
  await expect(page.locator('section[aria-label^="Tu mano"] [data-card-id]').first()).toBeVisible({ timeout: 240_000 });
  // Auto-pass OFF, and verified: it hides the priority window the scenarios act
  // in, and with it on a test races the engine — the CI run of 45592511329
  // measured exactly that, a control that appeared and was gone before the click
  // landed. Off, every window is answered on purpose by `waitForMain`.
  await expect.poll(() => page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts';
    const {session}=await import(/* @vite-ignore */ path);
    return session.fullControl;
  })).toBe(true);
}

/**
 * Advance to a main phase, deterministically.
 *
 * `data-waiting` is the *decision* the engine is asking for, not the step: it
 * reads `Priority` in every priority window of the turn, upkeep and main phase
 * alike. A CI run of 473c598 proved the consequence — the loop never recognised
 * a main phase, passed priority through the whole turn, hit `DiscardToHandSize`
 * and repeated. The step is published too (`data-phase`), and it is the step the
 * assertion reads.
 *
 * Auto-pass is off for these scenarios, so every window waits for us; nothing
 * moves behind the test's back. Fails — never skips — naming the windows it
 * went through.
 */
const MAIN_PHASES = ['PreCombatMain', 'PostCombatMain'];

async function waitForMain(page: Page, budget = 120_000) {
  const deadline = Date.now() + budget;
  const seen: string[] = [];
  const panel = page.locator('section[aria-label="Decisión pendiente"]');
  const state = () =>
    page.evaluate(() => {
      const app = document.querySelector('.app');
      const context = document.querySelector<HTMLElement>('[data-decision-context]');
      const line = document.querySelector('section[aria-label="Decisión pendiente"] .phase')?.textContent ?? '';
      const viewer = Number(app?.getAttribute('data-viewer') ?? -1);
      // DecisionContext publishes the engine's seats. The old regex read the
      // first «Jugador N» in the line, which is the active player, not always
      // the viewer; a strict handoff could swap the visible seat before the
      // helper measured it. «Main» means our own main phase, not that we also
      // hold priority in it: a response window belongs to the other seat.
      const active = Number(context?.getAttribute('data-active-player') ?? -1);
      const priority = Number(context?.getAttribute('data-priority-player') ?? -1);
      const viewerPriority = context?.getAttribute('data-viewer-priority') === 'true';
      const activeFromLine = /Jugador\s+(\d+)/.exec(line)?.[1];
      const mine = active >= 0
        ? active === viewer
        : activeFromLine === undefined
          ? viewerPriority
          : Number(activeFromLine) - 1 === viewer;
      return {
        waiting: app?.getAttribute('data-waiting') ?? 'desconocida',
        phase: app?.getAttribute('data-phase') ?? 'desconocida',
        viewer, active, priority, viewerPriority, mine,
        line: line.trim().replace(/\s+/g, ' ').slice(0, 120)
      };
    });
  while (Date.now() < deadline) {
    // A strict seat dialog makes the board inert; dismiss it before reading the
    // decision or trying to press one of its controls.
    await passSeat(page);
    const now = await state();
    // Our own main phase: in the opponent's we hold no priority and no card of
    // ours is legal, so returning there would only make the caller spin.
    if (MAIN_PHASES.includes(now.phase) && now.mine) return now.phase;
    const label = `${now.phase}/${now.waiting}${now.mine ? '' : ' (ajeno)'}`;
    if (!seen.includes(label)) seen.push(label);
    const keep = panel.locator('button:visible').filter({ hasText: /Conservar|^Mantener/ }).or(
      page.locator('button[aria-label*="Conservar"]')
    ).first();
    const pass = panel.locator('button:visible').filter({ hasText: /^Pasar/ }).first();
    if (await keep.count()) {
      await keep.tap({ timeout: 5_000 }).catch(() => {});
    } else if (now.waiting === 'DiscardToHandSize') {
      // CR 514.1 asks for an exact number of cards: mark that many, then confirm
      // with the prompt's own button — the count is the engine's, not ours.
      const prompt = page.locator('[data-discard="cleanup"]');
      if (await prompt.count()) {
        const cards = prompt.locator('li, button');
        const needed = (await prompt.innerText()).match(/\((\d+)\/(\d+)\)/);
        const count = needed ? Number(needed[2]) : 1;
        for (let i = 0; i < count; i += 1) await cards.nth(i).tap({ timeout: 5_000 }).catch(() => {});
        const confirm = prompt.locator('button.primary').first();
        if (await confirm.count()) await confirm.tap({ timeout: 5_000 }).catch(() => {});
      }
    } else if (await pass.count()) {
      await pass.tap({ timeout: 5_000 }).catch(() => {});
    }
    await page.waitForTimeout(120);
  }
  const last = await state();
  throw new Error(
    `no se llegó a una fase principal (ventanas vistas: ${seen.join(', ') || 'ninguna'}; ` +
    `último: ${last.phase}/${last.waiting}, viewer=${last.viewer}, activo=${last.active}, ` +
    `prioridad=${last.priority}, viewerPriority=${last.viewerPriority}, línea="${last.line}")`
  );
}

/** Reach the actual inline hand in the requested Phase window. */
async function openScenarioHand(page: Page, reachMain = true) {
  if (reachMain) await waitForMain(page);
  await passSeat(page);
  await expect(page.locator('.hand-zone')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => page.locator('.hand-zone .hand-card [data-card-id]').count(), { timeout: 30_000 }).toBeGreaterThan(0);
}

async function openMobileHand(page: Page) {
  await page.getByRole('button', {name:/ver toda la mano/}).filter({visible:true}).first().tap();
  const drawer=page.getByRole('dialog',{name:/Mano \(/});
  await expect(drawer).toBeVisible();
  return drawer;
}

async function selectHandCard(page: Page, name: string) {
  const drawer=await openMobileHand(page);
  const card=drawer.locator('[data-card-id]').filter({hasText:name}).first();
  await expect(card, `la mano no ofreció ${name}`).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  return card;
}

test.describe('contrato de despacho (motor real, mazo determinista)', () => {
  test.use({ isMobile: true, viewport: { width: 390, height: 844 } });
  // Starting the deck (catalog packs + WASM) plus advancing to a real priority
  // window does not fit in Playwright's 120 s default on CI.
  test.beforeEach(() => test.setTimeout(420_000));

  test('jugar desde la mano ejecuta una acción legal del motor', async ({ page }) => {
    await startScenarioDeck(page);
    await openScenarioHand(page);
    const applied=()=>page.evaluate(()=>Number(document.querySelector('.app')?.getAttribute('data-actions-applied') ?? -1));
    const hand=page.locator('section[aria-label^="Tu mano"] .hand-card [data-card-id]');
    const before={applied:await applied(), hand:await hand.count()};
    const card=await selectHandCard(page,'Mountain');
    await card.tap(); // Phase dispatches the unique offer immediately.
    await expect.poll(applied,{timeout:30_000}).toBe(before.applied+1);
    await expect.poll(()=>hand.count(),{timeout:30_000}).toBe(before.hand-1);
  });

  test('doble pulsación produce exactamente un despacho aceptado', async ({ page }) => {
    await installEngineWorkerTrace(page);
    await startScenarioDeck(page);
    await openScenarioHand(page);
    const applied=()=>page.evaluate(()=>Number(document.querySelector('.app')?.getAttribute('data-actions-applied') ?? -1));
    const hand=page.locator('section[aria-label^="Tu mano"] .hand-card [data-card-id]');
    const before={applied:await applied(), hand:await hand.count()};
    const card=await selectHandCard(page,'Mountain');
    const traceStart=(await readEngineWorkerTrace(page)).length;
    await card.dblclick({delay:0});
    await expect.poll(applied,{timeout:30_000}).toBe(before.applied+1);
    await expect.poll(()=>hand.count()).toBe(before.hand-1);
    await expect(page.locator('.app')).toHaveAttribute('data-busy','false');
    const trace=(await readEngineWorkerTrace(page)).slice(traceStart);
    const requests=trace.filter((entry): entry is WorkerTraceRequest => entry.kind==='request' && entry.op===ENGINE_ACTION_OP &&
      (entry.payload as {action?:{type?:string}} | undefined)?.action?.type==='PlayLand');
    expect(requests,'la doble pulsación no debe enviar una segunda acción al Worker').toHaveLength(1);
    const replies=trace.filter((entry): entry is WorkerTraceResponse => entry.kind==='response' && requests.some(r=>r.id===entry.id));
    expect(replies).toHaveLength(1);
    expect(replies[0]?.reply?.ok).toBe(true);
  });

  test('el contador que se mide es el del motor, no uno inventado por la prueba', async ({ page }) => {
    await startScenarioDeck(page);
    const marker=page.locator('.app[data-actions-applied]');
    await expect(marker).toHaveCount(1);
    const applied=Number(await marker.getAttribute('data-actions-applied'));
    expect(Number.isInteger(applied)).toBe(true);
    await openScenarioHand(page);
    const card=await selectHandCard(page,'Mountain');
    await card.tap();
    await expect.poll(()=>page.evaluate(()=>Number(document.querySelector('.app')?.getAttribute('data-actions-applied') ?? -1)),{timeout:30_000}).toBeGreaterThan(applied);
  });

});

/**
 * UX-HAND 1.2 — B. Five deterministic scenarios.
 *
 * Each one starts from a Phase GameScenario fixture emitted by the native
 * runner, with its hand, phase and mana already arranged. There is no `skip`,
 * no draw loop and no fallback path: missing state/control/action is a failure.
 */
test.describe('escenarios deterministas (Phase GameScenario, motor real)', () => {
  test.use({ isMobile: true, viewport: { width: 390, height: 844 } });

  test('1 · lanzamiento con objetivo: elegirlo y ver el daño', async ({ page }) => {
    await startGameScenario(page, 'target-cast');
    await openScenarioHand(page);
    const bolt = await selectHandCard(page, 'Lightning Bolt');
    const before = Number(await page.locator('[data-player-id="1"]').getAttribute('data-life'));
    await bolt.tap();

    const app = page.locator('.app');
    await expect(app).toHaveAttribute('data-waiting', 'TargetSelection');
    await choosePlayerTarget(page, 2);
    await expect(app).toHaveAttribute('data-waiting', 'Priority');
    await expect(page.locator('[data-player-id="0"]')).toHaveAttribute('data-mana-total', '0');

    // Auto-pass is deliberately off in GameScenario tests. Let both players
    // receive and pass the real priority window so Phase resolves the stack.
    await passPriority(page);
    await expect(app).toHaveAttribute('data-viewer', '1');
    await passPriority(page);
    await expect
      .poll(async () => Number(await page.locator('[data-player-id="1"]').getAttribute('data-life')))
      .toBe(before - 3);
  });

  test('2 · pago manual: pagar el maná y completar el lanzamiento', async ({ page }) => {
    await startGameScenario(page, 'manual-payment');
    const handBefore = await page.locator('.hand-zone [data-card-id]').count();
    await openScenarioHand(page);
    const bolt = await selectHandCard(page, 'Lightning Bolt');
    await expect(bolt).toHaveCount(1);
    const manual = page.getByRole('dialog',{name:/Mano \(/}).getByRole('button', { name: 'Lanzar Lightning Bolt con maná manual' });
    await expect(manual, 'la prueba requiere y no sustituye el modo de pago manual').toHaveCount(1);
    await manual.tap();

    const app = page.locator('.app');
    // CR 601.2c chooses targets before CR 601.2h pays costs.
    await expect(app).toHaveAttribute('data-waiting', 'TargetSelection');
    await choosePlayerTarget(page, 2);
    await expect(app).toHaveAttribute('data-waiting', 'ManaPayment');

    // One legal mana action is dispatched by session.selectObject itself.
    // Tapping the real Mountain must turn it and add red mana without a second,
    // redundant "Produce red" button.
    const mountain = page.locator('section.battlefield[data-side="player"] [data-card-id]').filter({ hasText: 'Mountain' }).first();
    await expect(mountain, 'el estado preparado no tiene su fuente real de maná').toHaveCount(1);
    await page.getByRole('button', { name: /Ver mesa/ }).tap();
    await mountain.tap({ timeout: 10_000 });
    await expect(mountain).toHaveClass(/tapped/);
    await expect(page.locator('[data-player-id="0"] [aria-label="Rojo: 1"]')).toBeVisible();
    await expect(app).toHaveAttribute('data-waiting', 'ManaPayment');

    const panel = page.locator('section[aria-label="Decisión pendiente"]');
    const confirm = panel.getByRole('button', { name: 'Confirmar pago' });
    await expect(confirm).toBeVisible();
    await confirm.tap();
    await expect(app).toHaveAttribute('data-waiting', 'Priority');
    await expect(page.locator('[data-player-id="0"]')).toHaveAttribute('data-mana-total', '0');
    await expect.poll(() => page.locator('.hand-zone [data-card-id]').count()).toBe(handBefore - 1);
    await expect(page.locator('.floating-alert.error')).toHaveCount(0);
  });

  test('3 · cancelación real: la carta vuelve a la mano y el estado se restaura', async ({ page }) => {
    await startGameScenario(page, 'cancel-cast');
    const handBefore = await page.locator('.hand-zone [data-card-id]').count();
    const appliedBefore = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await openScenarioHand(page);
    await selectHandCard(page, 'Lightning Bolt');
    const manual = page.getByRole('dialog',{name:/Mano \(/}).getByRole('button', { name: 'Lanzar Lightning Bolt con maná manual' });
    await expect(manual).toHaveCount(1);
    await manual.tap();
    const app = page.locator('.app');
    await expect(app).toHaveAttribute('data-waiting', 'TargetSelection');
    await choosePlayerTarget(page, 2);
    await expect(app).toHaveAttribute('data-waiting', 'ManaPayment');

    const panel = page.locator('section[aria-label="Decisión pendiente"]');
    const cancel = panel.locator('button').filter({ hasText: 'Cancelar lanzamiento' });
    await expect(cancel, 'Phase no publicó la cancelación del lanzamiento').toHaveCount(1);
    await cancel.tap();
    await expect.poll(() => page.locator('.hand-zone [data-card-id]').count()).toBe(handBefore);
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(appliedBefore);
    await expect(panel).not.toContainText(/Cancelar lanzamiento/);
    const mountain = page.locator('section.battlefield[data-side="player"] [data-card-id]').filter({ hasText: 'Mountain' }).first();
    await expect(mountain).not.toHaveClass(/tapped/);
    await expect(page.locator('[data-player-id="0"]')).toHaveAttribute('data-mana-total', '0');
  });

  test('5 · cambio de asiento durante la inspección: comparar identificadores', async ({ page }) => {
    // El fixture arranca en la fase principal de P0 y, tras ceder prioridad,
    // P1 recibe una ventana de respuesta en esa misma fase con prioridad
    // propia. Ninguno de los dos estados es «fase principal del asiento que
    // mira», así que `waitForMain` aquí sólo giraría hasta agotar el margen:
    // la comparación de identidades no depende de esa condición.
    test.setTimeout(180_000);
    await startGameScenario(page, 'privacy-handoff', true);
    const viewerBefore = await page.locator('.app').getAttribute('data-viewer');
    await openScenarioHand(page, false);
    const oldIds = await page.locator('.hand-zone .hand-card [data-card-id]').evaluateAll(cards => cards.map(card => card.getAttribute('data-card-id')));
    expect(oldIds).toEqual([expect.any(String)]);
    const card = await selectHandCard(page, 'Lightning Bolt');
    await card.focus();
    await page.keyboard.press('Shift+Enter');
    await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
    // Real Phase pass during inspection; strict handoff must hide both the old
    // private identities and the inspector before revealing the new seat.
    await expect(page.locator('.app')).toHaveAttribute('data-priority-sync-pending', 'false');
    await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false');
    await page.evaluate(() => window.dispatchEvent(new Event('mesa:e2e-pass-priority')));
    await expect(page.locator('.app')).toHaveAttribute('data-viewer', '1', { timeout: 15_000 });
    expect(await page.locator('.app').getAttribute('data-viewer')).not.toBe(viewerBefore);
    await expect(page.locator('.handoff')).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeHidden();
    await expect(page.locator('.hand-zone .hand-card [data-card-id]')).toHaveCount(0);
    await passSeat(page);
    await openScenarioHand(page, false);
    const newIds = await page.locator('.hand-zone .hand-card [data-card-id]').evaluateAll(cards => cards.map(card => card.getAttribute('data-card-id')));
    expect(newIds.length).toBeGreaterThan(0);
    expect(newIds.filter(id => oldIds.includes(id))).toEqual([]);
  });
});

test.describe('rechazo explícito (fixture, cliente guionizado)', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('4 · rechazo explícito: mensaje, selección y reintento', async ({ page }) => {
    await scriptedActions(page, 12, '&reject=1');
    const applied = () => page.evaluate(() => Number(document.querySelector('.app')?.getAttribute('data-actions-applied') ?? -1));
    // Phase closes the mobile drawer on dispatch; reopening must retain the
    // same published offer after the scripted refusal, not a stale selection.
    const play = async () => {
      const panel = await openMobileHand(page);
      await panel.locator('[data-card-id="1000"]').tap();
      await expect(panel).not.toBeVisible();
    };
    await play();
    await expect.poll(applied).toBeGreaterThan(0);
    await expect(page.locator('.app')).toHaveAttribute('data-busy', 'false');
    const afterFirst = await applied();
    await play();
    const error = page.getByRole('alert');
    await expect(error).toContainText(/no acepta/i);
    expect(await applied()).toBe(afterFirst);
    await play();
    await expect.poll(applied).toBe(afterFirst + 1);
    await expect(error).toHaveCount(0);
  });
});

test.describe('navegación por teclado del drawer de mano', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Tab y Shift+Tab alcanzan la carta y sus controles, sin duplicar la mano', async ({ page }) => {
    await scriptedActions(page, 6);
    const trigger = page.getByRole('button', {name:/ver toda la mano/});
    await trigger.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', {name:'Mano (6)'});
    const cards = drawer.locator('[data-card-id]');
    await expect(cards).toHaveCount(6);
    const first = cards.first();
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press('Tab');
    const inspect = drawer.locator('.drawer-card').first().getByRole('button', {name:/^Ampliar /});
    await expect(inspect).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(first).toBeFocused();
    // Each identity occurs once within the modal; the underlying fan remains
    // in the DOM but the native modal makes it inert while the drawer is open.
    await expect(drawer.locator('[data-card-id="1000"]')).toHaveCount(1);
    await page.locator('.hand-zone .hand-card [data-card-id="1000"]').focus();
    await expect(first).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(drawer).not.toBeVisible();
    await expect(trigger).toBeFocused();
  });
});
