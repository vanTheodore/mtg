import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * UX-COMBAT-DECLARATION 1.1 · dos vías completas, autoridad estricta y combate
 * complejo declarado desde un teléfono.
 *
 * Qué certifica esta matriz (y con qué la certifica):
 *
 * A · La hoja es una vía **completa** de ataque: lista de atacantes elegibles
 *     derivada de Phase, destino elegido y cambiado dentro de la hoja, contador,
 *     restricciones y confirmación, sin tocar el campo.
 * B · *Roving tabindex* real: se comprueba `document.activeElement`, no el
 *     `tabindex`; flechas/Inicio/Fin/Enter/Espacio y supervivencia del foco.
 * C · Autoridad estricta: el asiento ajeno no recibe ni un control y el panel
 *     de espera no monopoliza la ventana.
 * D · Selección intermedia compartida: una bloqueadora elegida en la hoja se
 *     completa en el campo y al revés; quitar y limpiar desde ambas superficies.
 * E · Semántica: `block_requirements` de amenaza es una condición, no una
 *     obligación; el veredicto lo da Phase y la prueba lo lee del motor.
 * F · Escenarios reales: multi-bloqueo, amenaza con 0/1/2 bloqueadoras,
 *     capacidad múltiple, rechazo y corrección.
 * G · Ocho viewports canónicos, táctil real, axe, temas y movimiento reducido.
 * H · Capturas y filas comparativas.
 *
 * Los fixtures canónicos los escribe el generador Rust en CI; los `combat-decl-*`
 * los deriva `scripts/derive-combat-fixtures.ts` a partir de estados que Phase
 * serializó (ver el encabezado de ese script). Cuando un fixture no existe en el
 * entorno, la prueba se marca como *skipped* y publica la fila: nunca un verde
 * falso.
 */

const CANONICAL = [
  { width: 320, height: 844, slug: '320x844' },
  { width: 375, height: 812, slug: '375x812' },
  { width: 390, height: 844, slug: '390x844' },
  { width: 768, height: 1024, slug: '768x1024' },
  { width: 844, height: 390, slug: '844x390' },
  { width: 1280, height: 720, slug: '1280x720' },
  { width: 1440, height: 900, slug: '1440x900' },
  { width: 1920, height: 1080, slug: '1920x1080' }
] as const;

const EVIDENCE = 'evidence/ux-combat-declaration';

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  console.log(`::notice title=UX-COMBAT-DECLARATION ${label}::${JSON.stringify(value)}`);
}

async function open(page: Page, id: string): Promise<string | null> {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  const app = page.locator('.app');
  await expect(app).toBeVisible({ timeout: 30_000 });
  const waiting = async () => {
    const value = ((await app.getAttribute('data-waiting')) ?? '').trim();
    return value === '' || value === 'none' ? null : value;
  };
  try {
    await expect.poll(waiting, { timeout: 15_000 }).not.toBeNull();
  } catch {
    return null;
  }
  return waiting();
}

/**
 * Un fixture ausente no es un verde: en CI la prueba falla. En local, donde el
 * generador Rust puede no estar disponible, se publica la fila y se marca.
 */
function requireFixture(id: string, waiting: string | null): void {
  if (waiting) return;
  ROWS.push({ group: 'fixture', id, missing: true });
  const message = `fixture ${id} ausente: ejecuta bun run e2e:scenarios`;
  if (process.env.CI) throw new Error(message);
  test.skip(true, message);
}

const sheet = (page: Page) => page.locator('section[aria-label^="Declaración"]');
const waitingSheet = (page: Page) => page.locator('[data-combat-waiting]');
const panel = (page: Page) => page.locator('section[aria-label="Decisión pendiente"]');
const confirmButton = (page: Page) => page.locator('[data-origin="draft"]');
const pairs = (page: Page, label: string) => page.locator(`ul[aria-label="${label}"]`);
const applied = async (page: Page) => Number((await page.locator('.app').getAttribute('data-actions-applied')) ?? '-1');
const log = (page: Page) => page.locator('[aria-label="Registro de la partida"]');

/** Estado del documento en una lectura: nada se pulsa desde aquí. */
async function readSurface(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('section[aria-label^="Declaración"]');
    const decision = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
    const controls = section ? [...section.querySelectorAll<HTMLElement>('button, [role="button"]')] : [];
    const sizes = controls.map((control) => {
      const rect = control.getBoundingClientRect();
      return { w: Math.round(rect.width), h: Math.round(rect.height) };
    });
    const lists = section
      ? [...section.querySelectorAll<HTMLElement>('[data-combat-list]')].map((list) => ({
          name: list.getAttribute('data-combat-list'),
          scrollHeight: list.scrollHeight,
          clientHeight: list.clientHeight,
          overflowY: getComputedStyle(list).overflowY
        }))
      : [];
    return {
      hasSheet: Boolean(section),
      sheetLabel: section?.getAttribute('aria-label') ?? null,
      controls: controls.length,
      minHeight: sizes.length ? Math.min(...sizes.map((size) => size.h)) : null,
      minWidth: sizes.length ? Math.min(...sizes.map((size) => size.w)) : null,
      sub44: sizes.filter((size) => size.h < 44 || size.w < 44).length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      panelRatio: decision ? Number((decision.getBoundingClientRect().height / window.innerHeight).toFixed(3)) : null,
      sheetHeight: section ? Math.round(section.getBoundingClientRect().height) : null,
      sheetScroll: section ? section.scrollHeight - section.clientHeight : null,
      lists,
      confirm: document.querySelector('[data-origin="draft"]')?.textContent?.trim() ?? null,
      confirmVisible: (() => {
        const button = document.querySelector<HTMLElement>('[data-origin="draft"]');
        if (!button) return false;
        const rect = button.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && rect.top >= 0 && rect.bottom <= window.innerHeight;
      })(),
      count: document.querySelector('[data-combat-count]')?.textContent?.trim() ?? null,
      declarationControls: document.querySelectorAll(
        '[data-origin="draft"], [data-combat-attacker], [data-combat-blocker], [data-combat-assign], [data-combat-destination]'
      ).length,
      waitingNote: Boolean(document.querySelector('[data-combat-waiting]')),
      inertControls: Boolean(document.querySelector('[data-combat-inert-controls]')),
      conditions: [...document.querySelectorAll('[data-combat-condition]')].map((node) => (node.textContent ?? '').trim()),
      warnings: [...document.querySelectorAll('[data-combat-warning]')].map((node) => (node.textContent ?? '').trim()),
      errors: [...document.querySelectorAll('[data-combat-error]')].map((node) => (node.textContent ?? '').trim())
    };
  });
}

/** `document.activeElement`, no el `tabindex`. */
async function activeElement(page: Page) {
  return page.evaluate(() => {
    const element = document.activeElement as HTMLElement | null;
    if (!element) return { tag: null, id: null, text: null, list: null };
    return {
      tag: element.tagName,
      id: element.getAttribute('data-combat-blocker') ?? element.getAttribute('data-combat-attacker') ?? element.getAttribute('data-combat-assign') ?? null,
      text: (element.textContent ?? '').trim().slice(0, 40),
      list: element.closest('[data-combat-list]')?.getAttribute('data-combat-list') ?? null
    };
  });
}

/** Tabulaciones hasta que el foco entra en el elemento indicado. */
/** Destino elegido y número de destinos ofrecidos, leídos del documento. */
async function readChosenTarget(page: Page): Promise<{ destinationsAfterSelect: number; chosenTarget: string }> {
  return page.evaluate(() => ({
    destinationsAfterSelect: document.querySelectorAll('[data-combat-destination]').length,
    chosenTarget: (document.querySelector('ul[aria-label="Atacantes elegidos"]')?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .trim()
  }));
}

async function tabUntil(page: Page, selector: string, limit = 40): Promise<number | null> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  for (let tabs = 1; tabs <= limit; tabs += 1) {
    await page.keyboard.press('Tab');
    if (await page.evaluate((value) => Boolean(document.activeElement?.matches(value)), selector)) return tabs;
  }
  return null;
}

test.beforeAll(() => {
  mkdirSync(EVIDENCE, { recursive: true });
});

test.afterAll(() => {
  const payload = { rows: ROWS.length, canonical: CANONICAL.map((viewport) => viewport.slug), data: ROWS };
  try {
    writeFileSync(`${EVIDENCE}/rows.json`, `${JSON.stringify(payload, null, 2)}\n`);
  } catch {
    // El directorio puede no existir si el shard no ejecutó la matriz.
  }
  notice('evidence', payload);
});

/* ------------------------------------------------------------------ */
/* A · la hoja declara un ataque completo sin tocar el campo           */
/* ------------------------------------------------------------------ */

test('A · ataque completo desde la hoja, sin tocar el campo · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const waiting = await open(page, 'combat-decl-two-attackers');
  requireFixture('combat-decl-two-attackers', waiting);

  const list = page.locator('ul[aria-label="Atacantes elegibles"]');
  await expect(list).toBeVisible();
  const rows = page.locator('[data-combat-attacker]');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('[data-combat-count]')).toHaveText('0 de 2');
  await expect(confirmButton(page)).toHaveText('No atacar');

  // 0) Teclado, con Espacio: mismo efecto que el toque, sin ratón.
  await rows.nth(0).focus();
  await page.keyboard.press(' ');
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press(' ');
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'false');

  // 1) Un toque declara el primero (un solo destino legal: se elige por ti).
  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-combat-count]')).toHaveText('1 de 2');
  await expect(confirmButton(page)).toHaveText(/^Confirmar ataque \(1\)/);

  // 2) El mismo gesto lo deselecciona: la edición es reversible.
  await rows.nth(0).click();
  await expect(rows.nth(0)).toHaveAttribute('aria-pressed', 'false');
  await expect(confirmButton(page)).toHaveText('No atacar');

  // 3) Declaración doble y confirmación, todo dentro de la hoja.
  await rows.nth(0).click();
  await rows.nth(1).click();
  await expect(page.locator('[data-combat-count]')).toHaveText('2 de 2');
  await expect(pairs(page, 'Atacantes elegidos')).toContainText('2/2 Vanilla');
  const before = await applied(page);
  await confirmButton(page).click();
  await expect.poll(() => applied(page), { timeout: 20_000 }).toBeGreaterThan(before);
  const logText = await log(page).innerText();
  const surface = await readSurface(page);
  ROWS.push({ group: 'attackers', step: 'sheet-complete', viewport: '390x844', before, after: await applied(page), ...surface });
  expect(logText).toMatch(/Atacan 2\/2 Vanilla, 3\/3 Vanilla/i);
});

/* ------------------------------------------------------------------ */
/* B · roving tabindex con foco real                                   */
/* ------------------------------------------------------------------ */

test('B · teclado: foco real, flechas, Inicio/Fin y asignación · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const waiting = await open(page, 'combat-decl-two-blockers');
  requireFixture('combat-decl-two-blockers', waiting);

  // La medición de 1.0 usa el enlace de salto: se conserva el mismo método para
  // que «tabulaciones hasta seleccionar» y «tabulaciones hasta confirmar» sean
  // comparables, y se publica aparte el orden de documento ingenuo.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Tab');
  const skip = await page.evaluate(() => Boolean(document.activeElement?.matches('[data-skip-to-decision]')));
  expect(skip, 'el enlace de salto es la primera parada').toBe(true);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => document.activeElement?.id ?? null)).toBe('decision-pendiente');

  const tabsToBlockers = await tabUntil(page, '[data-combat-blocker]');
  expect(tabsToBlockers).not.toBeNull();
  const first = await activeElement(page);
  expect(first.id).toBe('2');
  expect(first.list).toBe('blockers');

  // Flechas: el foco del documento se mueve de verdad.
  await page.keyboard.press('ArrowDown');
  const down = await activeElement(page);
  expect(down.id).toBe('101');
  await page.keyboard.press('ArrowUp');
  expect((await activeElement(page)).id).toBe('2');
  await page.keyboard.press('End');
  const end = await activeElement(page);
  expect(end.id).toBe('101');
  await page.keyboard.press('Home');
  expect((await activeElement(page)).id).toBe('2');

  // Enter activa la criatura enfocada (selección intermedia, sin confirmar).
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-combat-blocker="2"]')).toHaveAttribute('aria-pressed', 'true');
  const hint = page.locator('[data-combat-hint]');
  await expect(hint).toBeVisible();

  // El foco no se pierde: pasa al segundo paso (los atacantes legales), que es
  // lo que evita tener que recorrer el documento hacia atrás.
  await expect.poll(async () => (await activeElement(page)).list, { timeout: 5_000 }).toBe('assignable');
  const tabsToAssign = 0;
  const assignFocus = await activeElement(page);
  expect(assignFocus.id).not.toBeNull();
  await page.keyboard.press('Enter');
  await expect(pairs(page, 'Bloqueos elegidos')).toContainText('2/3 Vanilla bloquea a 2/2 Vanilla');

  const before = await applied(page);
  const tabsToConfirm = await tabUntil(page, '[data-origin="draft"]');
  expect(tabsToConfirm).not.toBeNull();
  expect(tabsToConfirm ?? 99).toBeLessThanOrEqual(6);
  await page.keyboard.press('Enter');
  await expect.poll(() => applied(page), { timeout: 20_000 }).toBeGreaterThan(before);

  ROWS.push({
    group: 'keyboard',
    step: 'full-declaration',
    viewport: '390x844',
    skipLink: true,
    tabsToBlockers,
    tabsToAssign,
    tabsToConfirm,
    before,
    after: await applied(page),
    logLine: (await log(page).innerText()).split('\n').filter((line) => /bloquea a/i.test(line)).slice(-1)[0] ?? null
  });
});

/* ------------------------------------------------------------------ */
/* C · autoridad estricta en el asiento ajeno                          */
/* ------------------------------------------------------------------ */

test('C · la autoridad sigue al actor publicado, no a un asiento fijo · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const waiting = await open(page, 'combat-decl-other-seat');
  requireFixture('combat-decl-other-seat', waiting);
  const sheetEl = page.locator('section[data-combat-authority]');
  await expect(sheetEl).toHaveAttribute('data-combat-authority', 'actor');
  await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
  const surface = await readSurface(page);
  expect(surface.declarationControls).toBeGreaterThan(0);
  expect(surface.waitingNote).toBe(false);
  const before = await applied(page);
  await confirmButton(page).click();
  await expect.poll(() => applied(page), { timeout: 20_000 }).toBeGreaterThan(before);
  ROWS.push({ group: 'authority', step: 'published-actor', viewport: '390x844', ...surface, applied: await applied(page) });
});

test('C · el asiento que no decide no recibe controles y no monopoliza · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const waiting = await open(page, 'declare-blockers-away');
  if (!waiting) {
    ROWS.push({ group: 'authority', step: 'away-seat', missing: 'declare-blockers-away', note: 'lo genera CI con el asiento fijado en el motor' });
    test.skip(true, 'el gemelo *-away lo genera CI: el asiento del motor no se puede fijar sin el pin del WASM');
    return;
  }
  await expect(waitingSheet(page)).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  const surface = await readSurface(page);
  expect(surface.declarationControls).toBe(0);
  expect(surface.waitingNote).toBe(true);
  expect(surface.inertControls).toBe(true);
  // G: la espera pasiva no se queda con la ventana (antes medía 0.904).
  expect(surface.panelRatio ?? 1).toBeLessThan(0.6);
  const labels = await panel(page).locator('button:enabled').allInnerTexts();
  expect(labels.filter((label) => /^(No atacar|No bloquear|Confirmar)/i.test(label.trim()))).toEqual([]);
  ROWS.push({ group: 'authority', step: 'away-seat', viewport: '390x844', waiting, ...surface });
});

/* ------------------------------------------------------------------ */
/* D · selección intermedia compartida entre hoja y campo              */
/* ------------------------------------------------------------------ */

test('D · la selección empieza en una superficie y termina en la otra', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const waiting = await open(page, 'combat-decl-two-blockers');
  requireFixture('combat-decl-two-blockers', waiting);

  const blockerCards = page.locator('section.battlefield[data-side="player"] [data-card-id]');
  const attackerCard = page.locator('[data-combat-role="Atacando"]').first();
  const blockerSheet = page.locator('[data-combat-blocker="2"]');

  // 1) Hoja → campo: elegir la bloqueadora en la hoja la marca en el tablero.
  await blockerSheet.click();
  await expect(blockerSheet).toHaveAttribute('aria-pressed', 'true');
  await expect(blockerCards.first()).toHaveAttribute('aria-pressed', 'true');
  // …y el atacante se elige en el campo.
  await attackerCard.click();
  await expect(pairs(page, 'Bloqueos elegidos')).toContainText('bloquea a');

  // 2) Campo → hoja: elegir la segunda bloqueadora en el campo.
  const secondCard = blockerCards.nth(1);
  await secondCard.click();
  await expect(secondCard).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('[data-combat-blocker="101"]')).toHaveAttribute('aria-pressed', 'true');
  // La asignación se completa desde la hoja.
  await page.locator('[data-combat-assign]').first().click();
  const pairRows = pairs(page, 'Bloqueos elegidos').locator('li');
  await expect(pairRows).toHaveCount(2);

  // 3) Editar desde la hoja: quitar el primer par.
  await pairs(page, 'Bloqueos elegidos').getByRole('button').first().click();
  await expect(pairRows).toHaveCount(1);

  // 4) Ninguna confirmación accidental al abrir opciones de la mesa.
  const before = await applied(page);
  const disclosure = page.locator('[data-combat-inert-controls] summary');
  if (await disclosure.count()) await disclosure.click();
  expect(await applied(page)).toBe(before);
  await expect(pairRows).toHaveCount(1);

  // 5) Limpiar el borrador lo deja vacío y sin selección fantasma.
  await page.locator('[data-combat-clear]').click();
  await expect(pairs(page, 'Bloqueos elegidos')).toContainText('No has elegido bloqueos');
  await expect(confirmButton(page)).toHaveText(/^No bloquear/);
  await expect(blockerSheet).toHaveAttribute('aria-pressed', 'false');

  ROWS.push({
    group: 'sync',
    step: 'sheet-and-field',
    viewport: '1280x720',
    pairsAfterField: 2,
    remainingAfterRemove: 1,
    cleared: true,
    appliedUnchanged: (await applied(page)) === before
  });
});

/* ------------------------------------------------------------------ */
/* E · amenaza: condición publicada, veredicto del motor               */
/* ------------------------------------------------------------------ */

test('E · amenaza con cero, una y dos bloqueadoras; rechazo y corrección', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const waiting = await open(page, 'combat-decl-menace');
  requireFixture('combat-decl-menace', waiting);

  // Cero bloqueadoras: condición latente, sin errores ni bloqueo de la salida.
  const starting = await readSurface(page);
  expect(starting.conditions.join(' ')).toContain('mientras no se bloquee, la condición no se aplica');
  expect(starting.errors).toEqual([]);
  await expect(confirmButton(page)).toHaveText(/^No bloquear/);

  // Una bloqueadora: la condición pasa a exigible, y el motor decide.
  await page.locator('[data-combat-blocker="2"]').click();
  await page.locator('[data-combat-assign]').first().click();
  const one = await readSurface(page);
  expect(one.conditions.join(' ')).toContain('necesita 2 bloqueadoras si se bloquea; hay 1');
  expect(one.errors).toEqual([]);
  await expect(confirmButton(page)).toHaveText(/^Confirmar bloqueos \(1\)/);

  const beforeOne = await applied(page);
  await confirmButton(page).click();
  await expect
    .poll(
      async () => page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((node) => (node.textContent ?? '').trim()).join(' | ')),
      { timeout: 20_000 }
    )
    .toMatch(/Phase no acepta esa elección/);
  const afterOne = await applied(page);
  const rejected = afterOne === beforeOne;
  // El borrador no se destruye por un rechazo: el par sigue a la vista.
  await expect(pairs(page, 'Bloqueos elegidos')).toContainText('bloquea a');
  await expect(page.locator('[data-combat-blocker="2"]')).toHaveAttribute('aria-pressed', 'false');

  // Dos bloqueadoras: la condición se cumple y la declaración entra.
  await page.locator('[data-combat-blocker="102"]').click();
  await page.locator('[data-combat-assign]').first().click();
  await expect(confirmButton(page)).toHaveText(/^Confirmar bloqueos \(2\)/);
  const beforeTwo = await applied(page);
  await confirmButton(page).click();
  await expect.poll(() => applied(page), { timeout: 20_000 }).toBeGreaterThan(beforeTwo);

  ROWS.push({
    group: 'menace',
    step: 'zero-one-two',
    viewport: '1280x720',
    latent: starting.conditions[0] ?? null,
    oneBlockerCondition: one.conditions[0] ?? null,
    oneBlockerRejected: rejected,
    draftPreservedAfterRejection: rejected,
    twoBlockersApplied: await applied(page),
    logLine: (await log(page).innerText()).split('\n').filter((line) => /bloquea a/i.test(line)).slice(-1)[0] ?? null
  });
  // La semántica que se certifica: amenaza no obliga a bloquear, pero si se
  // bloquea exige dos. Con un solo bloqueo Phase rechaza.
  expect(rejected).toBe(true);
});

/* ------------------------------------------------------------------ */
/* F · fixtures canónicos de CI: superficie real, no sólo la ventana   */
/* ------------------------------------------------------------------ */

for (const id of [
  'combat-multi-block',
  'combat-multi-block-attackers',
  'combat-banding-blocker',
  'combat-planeswalker',
  'declare-attackers',
  'declare-blockers'
]) {
  // Una prueba por fixture: cada una cabe en su presupuesto y, si una falla, el
  // resto sigue certificándose. No todos declaran (el reparto de daño no pasa por
  // la hoja), así que la fila registra **qué ventana es** en vez de suponerlo.
  test(`F · fixture canónico ${id}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width: 1280, height: 720 });
    const waiting = await open(page, id);
    if (!waiting) {
      ROWS.push({ group: 'canonical-fixtures', fixture: id, missing: true });
      if (process.env.CI) throw new Error(`fixture ${id} ausente en CI`);
      test.skip(true, `fixture ${id} ausente en local`);
      return;
    }
    const surface = await readSurface(page);
    const rows = await page.locator('[data-combat-list] > li').count();
    const declaration = waiting === 'DeclareAttackers' || waiting === 'DeclareBlockers';
    // En una ventana de ataque, elegir un atacante publica su destino: con uno
    // solo legal lo escribe en la fila elegida; con varios, la lista de destinos.
    // La interacción va por el elemento (no por el puntero) para que la medición
    // no dependa de qué está encima en ese viewport.
    let destinationsAfterSelect = 0;
    let chosenTarget = '';
    let selected = false;
    if (waiting === 'DeclareAttackers') {
      const picked = await page.evaluate(() => {
        const first = document.querySelector<HTMLElement>('[data-combat-attacker]');
        if (!first) return false;
        first.click();
        return true;
      });
      if (picked) {
        // Un atacante puede estar en la lista y no ser seleccionable en este
        // estado (restricción publicada por Phase). La fila registra si se pudo
        // elegir; sólo entonces se certifica el destino.
        await page.waitForTimeout(500);
        const countText = (await page.locator('[data-combat-count]').innerText().catch(() => '')).trim();
        selected = countText !== '' && !/^0 de/.test(countText);
        ({ destinationsAfterSelect, chosenTarget } = await readChosenTarget(page));
        // Con varios destinos legales (planeswalker + jugador) hay que elegir uno:
        // se elige el primero desde la hoja y se vuelve a leer el destino.
        if (destinationsAfterSelect > 0 && !/ataca a/i.test(chosenTarget)) {
          await page.evaluate(() => document.querySelector<HTMLElement>('[data-combat-destination]')?.click());
          await expect.poll(async () => (await readChosenTarget(page)).chosenTarget, { timeout: 10_000 }).toMatch(/ataca a/i);
          ({ destinationsAfterSelect, chosenTarget } = await readChosenTarget(page));
        }
      }
    }
    ROWS.push({
      group: 'canonical-fixtures',
      fixture: id,
      waiting,
      declaration,
      rows,
      blockers: await page.locator('[data-combat-blocker]').count(),
      attackers: await page.locator('[data-combat-attacker]').count(),
      destinationsAfterSelect,
      selected,
      chosenTarget: chosenTarget.slice(0, 60),
      conditions: surface.conditions.length,
      confirm: surface.confirm
    });
    if (declaration) {
      expect(surface.waitingNote, `${id}: el asiento que decide no debe ver un aviso de espera`).toBe(false);
      expect(surface.confirm, `${id}: falta la confirmación de la declaración`).not.toBeNull();
      expect(rows, `${id}: la hoja no describe ninguna fila`).toBeGreaterThan(0);
      if (waiting === 'DeclareAttackers' && selected) {
        expect(chosenTarget, `${id}: el atacante elegido no nombra su destino`).toMatch(/ataca a/i);
      }
    }
  });
}

/* ------------------------------------------------------------------ */
/* G · ocho viewports, táctil, axe, temas y movimiento reducido        */
/* ------------------------------------------------------------------ */

test('G · ocho viewports canónicos: geometría, alcance y desplazamiento', async ({ page }) => {
  for (const viewport of CANONICAL) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const waiting = await open(page, 'combat-decl-two-blockers');
    requireFixture('combat-decl-two-blockers', waiting);
    const surface = await readSurface(page);
    expect(surface.overflow, `${viewport.slug}: desbordamiento horizontal`).toBe(0);
    expect(surface.sub44, `${viewport.slug}: controles por debajo de 44 px`).toBe(0);
    expect(surface.confirmVisible, `${viewport.slug}: la confirmación no es alcanzable`).toBe(true);
    // Alcance real del campo cuando se presenta como vía directa.
    const reach = await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>('section.battlefield[data-side="player"] [data-card-id]')];
      const hits = cards.map((card) => {
        const rect = card.getBoundingClientRect();
        const points: [number, number][] = [
          [rect.left + rect.width / 2, rect.top + rect.height / 2],
          [rect.left + rect.width / 4, rect.top + rect.height / 2],
          [rect.left + (rect.width * 3) / 4, rect.top + rect.height / 2]
        ];
        const reachable = points.filter(([x, y]) => {
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return false;
          const top = document.elementFromPoint(x, y);
          return Boolean(top && (top === card || card.contains(top)));
        }).length;
        return reachable / points.length;
      });
      return { cards: cards.length, min: hits.length ? Math.min(...hits) : null };
    });
    // ¿Bloquear exige desplazarse entre superficies? Se elige la bloqueadora y se
    // mide si la fila de asignación queda visible sin tocar el desplazamiento.
    await page.locator('[data-combat-blocker]').first().click();
    const assignView = await page.evaluate(() => {
      const sheetEl = document.querySelector<HTMLElement>('section[data-combat-authority]');
      const assign = document.querySelector<HTMLElement>('[data-combat-assign]');
      if (!sheetEl || !assign) return { present: false, visible: false, needsScroll: null, scrollY: window.scrollY };
      const box = assign.getBoundingClientRect();
      const frame = sheetEl.getBoundingClientRect();
      const inViewport = box.top >= 0 && box.bottom <= window.innerHeight;
      return {
        present: true,
        visible: inViewport && box.top >= frame.top - 1 && box.bottom <= frame.bottom + 1,
        needsScroll: Math.max(0, Math.round(box.top - frame.top)),
        scrollY: window.scrollY,
        assignHeight: Math.round(box.height)
      };
    });
    // Bloquear no puede exigir desplazarse entre las dos superficies.
    expect(assignView.present, `${viewport.slug}: falta el paso de asignación`).toBe(true);
    expect(assignView.visible, `${viewport.slug}: la asignación no es alcanzable sin desplazarse`).toBe(true);
    expect(assignView.scrollY, `${viewport.slug}: el documento se desplazó para bloquear`).toBe(0);
    ROWS.push({ group: 'geometry', step: 'canonical', viewport: viewport.slug, reach, assignView, ...surface });
  }
});

test.describe('G · táctil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('G · declaración completa con touchscreen.tap · 390x844', async ({ page }) => {
    const waiting = await open(page, 'combat-decl-two-blockers');
    requireFixture('combat-decl-two-blockers', waiting);
    const tapCenter = async (locator: ReturnType<Page['locator']>) => {
      const box = await locator.boundingBox();
      if (!box) throw new Error('sin caja');
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    };
    const scrollBefore = await page.evaluate(() => window.scrollY);
    await tapCenter(page.locator('[data-combat-blocker="2"]'));
    await expect(page.locator('[data-combat-blocker="2"]')).toHaveAttribute('aria-pressed', 'true');
    await tapCenter(page.locator('[data-combat-assign]').first());
    await expect(pairs(page, 'Bloqueos elegidos')).toContainText('bloquea a');
    const scrollAfter = await page.evaluate(() => window.scrollY);
    const before = await applied(page);
    const started = Date.now();
    await tapCenter(confirmButton(page));
    await expect.poll(() => applied(page), { timeout: 20_000 }).toBeGreaterThan(before);
    const confirmLatencyMs = Date.now() - started;
    ROWS.push({
      group: 'touch',
      step: 'tap-declaration',
      viewport: '390x844',
      before,
      after: await applied(page),
      tapsToBlock: 2,
      scrollDelta: scrollAfter - scrollBefore,
      confirmLatencyMs,
      ...(await readSurface(page))
    });
  });
});

test('G · axe, tema claro/oscuro y movimiento reducido · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const results: Row[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
    await page.addInitScript((theme) => localStorage.setItem('mesa:theme', theme), scheme);
    const waiting = await open(page, 'combat-decl-two-blockers');
    requireFixture('combat-decl-two-blockers', waiting);
    await page.locator('[data-combat-blocker="2"]').click();
    const surface = await readSurface(page);
    expect(surface.overflow, `${scheme}: desbordamiento`).toBe(0);
    const axe = await new AxeBuilder({ page }).analyze();
    const serious = axe.violations
      .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
      .map((violation) => `${violation.id} (${violation.nodes.length})`);
    results.push({ theme: scheme, violations: serious, panelRatio: surface.panelRatio, overflow: surface.overflow });
    expect(serious, `violaciones axe en tema ${scheme}`).toEqual([]);
  }
  ROWS.push({ group: 'a11y', step: 'axe-theme-motion', viewport: '390x844', results });
});

/* ------------------------------------------------------------------ */
/* H · capturas                                                        */
/* ------------------------------------------------------------------ */

test('H · capturas de escritorio, móvil y combate denso', async ({ page }, testInfo: TestInfo) => {
  const shots = [
    { fixture: 'combat-decl-two-blockers', width: 1440, height: 900, name: 'desktop-1440x900' },
    { fixture: 'combat-decl-two-blockers', width: 390, height: 844, name: 'phone-390x844' },
    { fixture: 'combat-decl-two-attackers', width: 844, height: 390, name: 'phone-landscape-844x390' },
    { fixture: 'combat-decl-wide-blocker', width: 390, height: 844, name: 'dense-wide-blocker-390x844' }
  ];
  const captured: string[] = [];
  for (const shot of shots) {
    await page.setViewportSize({ width: shot.width, height: shot.height });
    const waiting = await open(page, shot.fixture);
    if (!waiting) continue;
    if (shot.fixture === 'combat-decl-two-blockers') {
      await page.locator('[data-combat-blocker="2"]').click();
      await page.locator('[data-combat-assign]').first().click();
    }
    const path = `${EVIDENCE}/${shot.name}.png`;
    await page.screenshot({ path, fullPage: false });
    captured.push(path);
  }
  ROWS.push({ group: 'screenshots', step: 'capture', files: captured });
  expect(captured.length).toBeGreaterThan(0);
});
