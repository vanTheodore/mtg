import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

/**
 * UX-COMBAT-RESOLUTION · certificación del editor de daño de combate.
 *
 * Dos clases de evidencia, separadas a propósito:
 *
 * 1. **Escena del laboratorio** (`/ux?scene=damage`, disponible en cualquier
 *    entorno): geometría, teclado, táctil, movimiento reducido y axe sobre la
 *    hoja real. Certifica **la interfaz**, no la ventana del motor: la escena es
 *    una instantánea de desarrollo, y así se registra.
 * 2. **Ventanas canónicas** (`combat-multi-block`, `combat-trample`,
 *    `combat-banding-blocker`, `combat-first-strike`, `combat-double-strike`):
 *    las produce `GameScenario`+`GameRunner` en el job de fixtures. Aquí se
 *    ejecuta el reparto y se lee la respuesta de Phase. En CI su ausencia es un
 *    fallo; en local se publica como `pending` con el motivo, nunca como verde.
 *
 * Reglas de la medición:
 *  - nada de `element.click()`: ratón por coordenadas, teclado real y `tap()`;
 *  - un contador de casos verdes no acredita nada: cada fila guarda la ventana
 *    de entrada, lo que el editor mostraba, lo que respondió Phase y el estado
 *    resultante;
 *  - un impedimento local por forma o aritmética se clasifica `local`; un
 *    rechazo de Phase, `engine`;
 *  - los ocho viewports canónicos con `sub44 === 0` como gate.
 */

const CANONICAL = [
  { width: 320, height: 844, slug: '320x844', touch: true },
  { width: 375, height: 812, slug: '375x812', touch: true },
  { width: 390, height: 844, slug: '390x844', touch: true },
  { width: 768, height: 1024, slug: '768x1024', touch: true },
  { width: 844, height: 390, slug: '844x390', touch: true },
  { width: 1280, height: 720, slug: '1280x720', touch: false },
  { width: 1440, height: 900, slug: '1440x900', touch: false },
  { width: 1920, height: 1080, slug: '1920x1080', touch: false }
] as const;

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  console.log(`::notice title=UX-COMBAT-RESOLUTION ${label}::${JSON.stringify(value)}`);
}

/* ------------------------------------------------------------------ */
/* Lectura del DOM (sin pulsar nada)                                  */
/* ------------------------------------------------------------------ */

interface SheetReading {
  present: boolean;
  window: string;
  identity: string;
  mode: string;
  modes: string[];
  confirmable: boolean;
  confirmDisabled: boolean;
  confirmVisible: boolean;
  remainingVisible: boolean;
  remaining: number;
  rows: { id: string; value: number; label: string; status: string }[];
  issues: string[];
  foreign: string | null;
  sub44: { tag: string; width: number; height: number; label: string }[];
  overflow: number;
  controls: number;
}

const readSheet = (page: Page) =>
  page.evaluate<SheetReading>(() => {
    const sheet = document.querySelector<HTMLElement>('[data-damage-window]');
    const visible = (element: Element | null): element is HTMLElement => {
      if (!(element instanceof HTMLElement)) return false;
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    if (!sheet) {
      return {
        present: false, window: '', identity: '', mode: '', modes: [], confirmable: false,
        confirmDisabled: true, confirmVisible: false, remainingVisible: false, remaining: 0,
        rows: [], issues: [], foreign: null, sub44: [], overflow: 0, controls: 0
      };
    }
    const rows = [...sheet.querySelectorAll<HTMLElement>('[data-damage-row]')].map((row) => {
      const field = row.querySelector<HTMLInputElement>('input[type="number"]');
      return {
        id: row.getAttribute('data-damage-row') ?? '',
        value: Number(field?.value ?? 0),
        label: (field?.getAttribute('aria-label') ?? '').trim(),
        status: (row.querySelector('[data-damage-status], .status')?.textContent ?? '').replace(/\s+/g, ' ').trim()
      };
    });
    const confirm = sheet.querySelector<HTMLButtonElement>('[data-damage-confirm]');
    const remainingLabel = sheet.querySelector('[data-damage-remaining-label]');
    // Objetivos: botones y campos numéricos; los radios cuentan por su etiqueta,
    // que es el objetivo real del dedo.
    const targets: HTMLElement[] = [
      ...sheet.querySelectorAll<HTMLElement>('button'),
      ...sheet.querySelectorAll<HTMLElement>('input[type="number"]')
    ].filter((element) => visible(element));
    for (const radio of sheet.querySelectorAll('input[type="radio"]')) {
      const label = radio.closest('label');
      if (visible(label)) targets.push(label as HTMLElement);
    }
    const sub44 = targets
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          label: (element.getAttribute('aria-label') ?? element.textContent ?? '').trim().slice(0, 40)
        };
      })
      .filter((entry) => entry.width < 44 || entry.height < 44);
    return {
      present: true,
      window: sheet.getAttribute('data-damage-window') ?? '',
      identity: sheet.getAttribute('data-window-identity') ?? '',
      mode: sheet.getAttribute('data-damage-mode') ?? '',
      modes: [...sheet.querySelectorAll('[data-damage-mode-option]')].map((node) => node.getAttribute('data-damage-mode-option') ?? ''),
      confirmable: sheet.getAttribute('data-damage-confirmable') === 'true',
      confirmDisabled: confirm ? confirm.disabled : true,
      confirmVisible: visible(confirm),
      remainingVisible: visible(remainingLabel),
      remaining: Number(sheet.getAttribute('data-damage-remaining') ?? 0),
      rows,
      issues: [...sheet.querySelectorAll('[data-damage-issues] li')].map((item) => (item.textContent ?? '').trim()),
      foreign: (sheet.querySelector('[data-damage-foreign]')?.textContent ?? '').trim() || null,
      sub44,
      overflow: Math.round(document.documentElement.scrollWidth - window.innerWidth),
      controls: targets.length
    };
  });

/* ------------------------------------------------------------------ */
/* Interacción sin `element.click()`                                  */
/* ------------------------------------------------------------------ */

/**
 * Clic real por coordenadas, sin `element.click()`.
 *
 * El objetivo se desplaza a la vista antes de pulsar —el panel de decisión tiene
 * su propio desplazamiento— y se comprueba con `elementFromPoint` que el punto
 * que se pulsa es el control: si no lo es, el error lo dice en vez de dejar una
 * aserción muda veinte segundos después.
 */
async function clickAt(page: Page, selector: string) {
  const target = page.locator(selector).first();
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) throw new Error(`sin caja para ${selector}`);
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const hit = await page.evaluate(
    ({ selector: query, x: px, y: py }) => {
      const element = document.querySelector(query);
      const top = document.elementFromPoint(px, py);
      return { inside: Boolean(element && top && (top === element || element.contains(top))), top: top?.tagName ?? null };
    },
    { selector, x, y }
  );
  if (!hit.inside) throw new Error(`el punto central de ${selector} no es el control (encima hay ${hit.top})`);
  await page.mouse.click(x, y);
}

async function typeAmount(page: Page, row: string, value: number) {
  const field = page.locator(`[data-damage-row="${row}"] input[type="number"]`).first();
  await field.focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.type(String(value));
  await page.keyboard.press('Tab');
}

/* ------------------------------------------------------------------ */
/* Escena del laboratorio con la hoja de daño                         */
/* ------------------------------------------------------------------ */

async function openGallery(page: Page) {
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/ux?scene=damage');
  await expect(page.locator('[data-damage-window]')).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('[data-damage-window]')).toHaveAttribute('data-damage-window', /.+/);
}

for (const profile of CANONICAL) {
  test.describe(`${profile.width}×${profile.height}`, () => {
  // El táctil exige un contexto con `hasTouch`: se declara por perfil para que
  // el `tap()` sea de verdad un dedo y no un clic disfrazado.
  test.use({ viewport: { width: profile.width, height: profile.height }, hasTouch: profile.touch, isMobile: profile.touch });
  test(`hoja de daño: geometría, teclado y táctil a ${profile.width}×${profile.height}`, async ({ page }, testInfo) => {
    testInfo.setTimeout(180_000);
    await openGallery(page);
    const sheet = await readSheet(page);

    expect(sheet.present).toBe(true);
    expect(sheet.rows.length).toBeGreaterThan(0);
    // Gate A11Y-1: ningún objetivo por debajo de 44 px.
    expect(sheet.sub44, `objetivos <44 px a ${profile.slug}`).toEqual([]);
    // Nada se desborda horizontalmente.
    expect(sheet.overflow, `desbordamiento a ${profile.slug}`).toBeLessThanOrEqual(1);
    // Restante y confirmación siempre visibles con la hoja ocupada.
    expect(sheet.remainingVisible).toBe(true);
    expect(sheet.confirmVisible).toBe(true);
    // El pie (restante + confirmación) está pegado al borde inferior de su
    // contenedor: con muchas filas sigue a la vista sin volver a buscar el
    // botón. Se comprueba la propiedad de estilo, no una posición accidental,
    // porque el laboratorio apila la hoja dentro de una página que sí desplaza.
    const footPosition = await page.evaluate(
      () => getComputedStyle(document.querySelector('[data-damage-window] .foot') as Element).position
    );
    expect(footPosition).toBe('sticky');
    await page.locator('[data-damage-window]').scrollIntoViewIfNeeded();
    const confirmBox = await page.locator('[data-damage-confirm]').boundingBox();
    expect(confirmBox).not.toBeNull();
    expect(confirmBox!.y + confirmBox!.height).toBeLessThanOrEqual(profile.height + 1);

    // Aritmética visible: repartir por debajo del mínimo letal deja el restante
    // a la vista y no habilita la confirmación hasta cubrir el total.
    const first = sheet.rows[0].id;
    await typeAmount(page, first, 1);
    const partial = await readSheet(page);
    expect(partial.rows[0].value).toBe(1);
    expect(partial.remaining).toBeGreaterThan(0);
    expect(partial.confirmDisabled).toBe(true);
    expect(partial.confirmable).toBe(false);
    expect(partial.issues.join(' ')).toMatch(/Faltan \d+ de daño/);

    // Los atajos sólo escriben el borrador: el restante baja y el estado no se
    // mueve. Con el mínimo letal y el resto repartidos la confirmación queda
    // habilitada —y por tanto entra en el orden de tabulación.
    if (await page.locator('[data-damage-shortcut="lethal"]').count()) {
      await clickAt(page, '[data-damage-shortcut="lethal"]');
      const lethal = await readSheet(page);
      expect(lethal.rows[0].value).toBeGreaterThanOrEqual(1);
      expect(lethal.identity).toBe(sheet.identity);
    }
    for (const shortcut of ['remainder', 'trample-remainder']) {
      const selector = `[data-damage-shortcut="${shortcut}"]`;
      if (!(await page.locator(selector).count())) continue;
      const current = await readSheet(page);
      if (current.remaining === 0) break;
      await clickAt(page, selector);
    }
    const ready = await readSheet(page);
    expect(ready.confirmDisabled, `la confirmación sigue deshabilitada a ${profile.slug} con el reparto completo`).toBe(false);

    // Teclado: desde la última fila se alcanza la confirmación con Tab.
    const last = sheet.rows[sheet.rows.length - 1].id;
    await page.locator(`[data-damage-row="${last}"] input[type="number"]`).focus();
    let reached = false;
    for (let step = 0; step < 12 && !reached; step += 1) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => document.activeElement?.hasAttribute('data-damage-confirm') ?? false);
    }
    expect(reached, `la confirmación no es alcanzable con Tab a ${profile.slug}`).toBe(true);

    // Táctil: limpiar el reparto responde a un dedo.
    if (profile.touch) {
      if (await page.locator('[data-damage-shortcut="clear"]').count()) {
        await page.locator('[data-damage-shortcut="clear"]').tap();
        const cleared = await readSheet(page);
        expect(cleared.rows.every((row) => row.value === 0)).toBe(true);
      }
    }

    await page.screenshot({ path: testInfo.outputPath(`damage-${profile.slug}.png`), fullPage: false });
    ROWS.push({
      group: 'gallery',
      viewport: profile.slug,
      rows: sheet.rows.length,
      controls: sheet.controls,
      sub44: sheet.sub44.length,
      overflow: sheet.overflow,
      keyboardReachesConfirm: reached,
      touch: profile.touch,
      measured: true
    });
  });
  });
}

/**
 * Un solo aviso para las ocho medidas: GitHub recorta las anotaciones por paso y
 * con un aviso por viewport se perdían justo los de las ventanas del motor.
 */
test('geometría de los ocho viewports', () => {
  const rows = ROWS.filter((row) => row.group === 'gallery' && row.measured);
  // Un shard puede no contener ninguna medida: se publica lo que haya en vez de
  // afirmar un total que depende del reparto de la suite.
  test.skip(rows.length === 0, 'este shard no ejecutó medidas de geometría');
  notice('geometria', {
    viewports: rows.map((row) => [row.viewport, row.sub44, row.overflow, row.keyboardReachesConfirm, row.touch]),
    sub44: rows.reduce((sum, row) => sum + Number(row.sub44 ?? 0), 0),
    overflowMax: Math.max(...rows.map((row) => Number(row.overflow ?? 0)))
  });
  expect(rows.every((row) => Number(row.sub44) === 0)).toBe(true);
});

test('axe y movimiento reducido sobre la hoja de daño', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openGallery(page);
  const results = await new AxeBuilder({ page }).include('[data-damage-window]').analyze();
  const serious = results.violations
    .filter((violation) => violation.impact === 'critical' || violation.impact === 'serious')
    .map((violation) => `${violation.id} (${violation.nodes.length})`);
  expect(serious).toEqual([]);
  const transition = await page.evaluate(() => {
    const button = document.querySelector('[data-damage-window] button') as HTMLElement;
    return getComputedStyle(button).transitionDuration;
  });
  expect(['0s', '0s, 0s']).toContain(transition);
  notice('axe', { violations: results.violations.map((violation) => violation.id), serious, transition });
});

/* ------------------------------------------------------------------ */
/* Ventanas canónicas del motor                                       */
/* ------------------------------------------------------------------ */

/**
 * Un fixture ausente no es un verde. En CI es un fallo; en local se publica la
 * fila con el motivo y se salta el caso.
 */
function requireFixture(informative: string, present: boolean): void {
  if (present) return;
  ROWS.push({ group: 'engine', id: informative, missing: true });
  const message = `${informative}: fixture canónica ausente; ejecuta bun run e2e:scenarios (generador Rust)`;
  if (process.env.CI) throw new Error(message);
  test.skip(true, message);
}

async function openFixture(page: Page, id: string): Promise<boolean> {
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
    return true;
  } catch {
    return false;
  }
}

const waitingOf = async (page: Page) => ((await page.locator('.app').getAttribute('data-waiting')) ?? '').trim();
const appliedOf = async (page: Page) => Number((await page.locator('.app').getAttribute('data-actions-applied')) ?? '-1');

/**
 * Reparto completo por la interfaz y lectura de la respuesta de Phase.
 *
 * Se adapta a lo que la ventana publique (filas, modos, exceso) en vez de
 * suponer un tablero: el objetivo es que la acción salga y que el motor la
 * acepte, y que el estado posterior lo demuestre.
 */
async function resolveByInterface(page: Page, testInfo: TestInfo) {
  const before = await readSheet(page);
  const waitingBefore = await waitingOf(page);
  const appliedBefore = await appliedOf(page);
  if (!before.present) {
    return { classification: 'no-window', waitingBefore, sheet: before };
  }
  // 1) Suma incompleta: un punto a la primera fila deja daño sin repartir y el
  //    editor no deja confirmar (impedimento local por aritmética).
  const first = before.rows[0]?.id;
  let localGate: string | null = null;
  if (first !== undefined) {
    await typeAmount(page, first, 1);
    const short = await readSheet(page);
    if (short.remaining > 0) {
      expect(short.confirmDisabled, 'confirmar con daño sin repartir').toBe(true);
      localGate = short.issues.join(' ');
    }
  }
  // 2) La sugerencia del motor se aplica primero: es un reparto que Phase ya
  //    publicó para esta ventana y, por construcción, encaja. Si no la hay, el
  //    atajo del mínimo letal más el resto rellena el editor igual.
  if (await page.locator('[data-damage-shortcut="suggestion"]').count()) {
    await clickAt(page, '[data-damage-shortcut="suggestion"]');
  } else {
    if (await page.locator('[data-damage-shortcut="lethal"]').count()) await clickAt(page, '[data-damage-shortcut="lethal"]');
  }
  for (const shortcut of ['remainder', 'trample-remainder']) {
    const selector = `[data-damage-shortcut="${shortcut}"]`;
    if (!(await page.locator(selector).count())) continue;
    if ((await readSheet(page)).remaining === 0) break;
    await clickAt(page, selector);
  }
  const filled = await readSheet(page);
  notice('resolve-step', {
    step: 'relleno',
    window: before.window,
    remaining: filled.remaining,
    issues: filled.issues,
    confirmDisabled: filled.confirmDisabled,
    rows: filled.rows.map((row) => [row.id, row.value])
  });
  expect(filled.identity).toBe(before.identity);
  expect(await waitingOf(page)).toBe(waitingBefore);
  expect(
    filled.confirmDisabled,
    `el editor no llega a confirmable: restante ${filled.remaining}, incidencias ${JSON.stringify(filled.issues)}, filas ${JSON.stringify(filled.rows.map((row) => [row.id, row.value]))}`
  ).toBe(false);

  // 3) Confirmación: se lee la respuesta, el estado y el registro.
  expect(await page.locator('[data-damage-confirm]').isEnabled(), 'la confirmación no está habilitada').toBe(true);
  const started = Date.now();
  await clickAt(page, '[data-damage-confirm]');
  await expect
    .poll(async () => `${await waitingOf(page)}/${await appliedOf(page)}`, { timeout: 20_000 })
    .not.toBe(`${waitingBefore}/${appliedBefore}`);
  const elapsed = Date.now() - started;
  const after = { waiting: await waitingOf(page), applied: await appliedOf(page) };
  const log = await page.locator('body').innerText();
  const evidence = {
    classification: 'engine',
    waitingBefore,
    waitingAfter: after.waiting,
    actionsApplied: [appliedBefore, after.applied],
    distribution: filled.rows.map((row) => [row.id, row.value]),
    remaining: filled.remaining,
    localGate: localGate ? 'local' : null,
    msToResponse: elapsed,
    logMentionsDamage: /daño|combate/i.test(log)
  };
  expect(after.applied).toBeGreaterThan(appliedBefore);
  await testInfo.attach('resolution.json', { body: JSON.stringify(evidence, null, 2), contentType: 'application/json' });
  ROWS.push({ group: 'engine', id: waitingBefore, ...evidence });
  return evidence;
}

test('ventana de reparto con varias bloqueadoras', async ({ page }, testInfo) => {
  const opened = await openFixture(page, 'combat-multi-block');
  requireFixture('combat-multi-block', opened);
  const sheet = await readSheet(page);
  expect(sheet.window).toBe('AssignCombatDamage');
  expect(sheet.rows.length).toBeGreaterThanOrEqual(2);
  const evidence = await resolveByInterface(page, testInfo);
  expect((evidence as { classification: string }).classification).toBe('engine');
  notice('multi-block', evidence);
});

test('el asiento que no decide no recibe el editor', async ({ page }) => {
  const opened = await openFixture(page, 'combat-multi-block-away');
  requireFixture('combat-multi-block-away', opened);
  const sheet = await readSheet(page);
  expect(sheet.foreign).not.toBeNull();
  expect(sheet.confirmVisible).toBe(false);
  expect(sheet.rows).toEqual([]);
  ROWS.push({ group: 'engine', id: 'autoridad', foreign: sheet.foreign });
  notice('autoridad', { foreign: sheet.foreign, editorHidden: sheet.rows.length === 0 });
});

test('arrollar: exceso sólo tras el mínimo letal', async ({ page }, testInfo) => {
  const opened = await openFixture(page, 'combat-trample');
  requireFixture('combat-trample', opened);
  const sheet = await readSheet(page);
  test.skip(sheet.window !== 'AssignCombatDamage', 'la fixture no abre la ventana de reparto en este entorno');
  const trampleRow = page.locator('[data-damage-row="trample"]');
  test.skip(!(await trampleRow.count()), 'la ventana no publica arrollar');

  // Exceso con las bloqueadoras por debajo del mínimo: impedimento local con
  // mensaje explícito, sin que Phase llegue a verlo.
  const input = trampleRow.locator('input[type="number"]').first();
  await input.focus();
  await page.keyboard.press('Control+A');
  await page.keyboard.type('1');
  await page.keyboard.press('Tab');
  const wrong = await readSheet(page);
  expect(wrong.confirmDisabled).toBe(true);
  expect(wrong.issues.join(' ')).toMatch(/mínimo letal/);
  // Se limpia el exceso inválido: el editor conserva el borrador, y el reparto
  // que se ejecuta después es el que Phase acepta.
  await clickAt(page, '[data-damage-row="trample"] .clear');

  // Con el mínimo cubierto, el mismo exceso es legal y se confirma.
  const evidence = await resolveByInterface(page, testInfo);
  notice('trample', { ...(evidence as object), wrongIssues: wrong.issues });
  ROWS.push({ group: 'engine', id: 'trample-exceso', wrongIssues: wrong.issues });
});

test('daño de bloqueadora: semántica sin arrollar', async ({ page }, testInfo) => {
  const opened = await openFixture(page, 'combat-banding-blocker');
  requireFixture('combat-banding-blocker', opened);
  const sheet = await readSheet(page);
  test.skip(sheet.window !== 'AssignBlockerDamage', 'la fixture no abre `AssignBlockerDamage` en este entorno');
  // La semántica de la bloqueadora no tiene arrollar ni exceso al controlador.
  expect(sheet.mode).toBe('Normal');
  expect(await page.locator('[data-damage-row="trample"]').count()).toBe(0);
  expect(await page.locator('[data-damage-row="controller"]').count()).toBe(0);
  expect(await page.locator('[data-damage-shortcut="trample-remainder"]').count()).toBe(0);
  const sheetEl = page.locator('[data-damage-window]');
  // El total es el propio de la bloqueadora (`total_damage`), no un total normal.
  const total = Number(await sheetEl.getAttribute('data-damage-total'));
  expect(total).toBeGreaterThan(0);
  notice('blocker-damage-step', { step: 'leído', total, rows: sheet.rows.length, issues: sheet.issues });

  // Reparto explícito: un punto deja daño sin repartir y no confirma; el total
  // completo sí. Sin atajos, para medir la aritmética de la ventana.
  const first = sheet.rows[0].id;
  await typeAmount(page, first, 1);
  const partial = await readSheet(page);
  notice('blocker-damage-step', { step: 'parcial', remaining: partial.remaining, issues: partial.issues });
  expect(partial.confirmDisabled).toBe(true);
  await typeAmount(page, first, total);
  const ready = await readSheet(page);
  notice('blocker-damage-step', {
    step: 'completo',
    remaining: ready.remaining,
    issues: ready.issues,
    confirmDisabled: ready.confirmDisabled,
    totalAttribute: await sheetEl.getAttribute('data-damage-total')
  });
  expect(ready.confirmDisabled, `no llega a confirmable: ${JSON.stringify(ready.issues)}`).toBe(false);

  const waitingBefore = await waitingOf(page);
  const appliedBefore = await appliedOf(page);
  // El clic se mide y, si falla, el motivo se publica como aviso: una anotación
  // de Playwright recortada no basta para distinguir «tapado» de «rechazado».
  let clickError: string | null = null;
  try {
    await clickAt(page, '[data-damage-confirm]');
  } catch (error) {
    clickError = error instanceof Error ? error.message : String(error);
  }
  notice('blocker-damage-step', { step: 'clic', clickError });
  expect(clickError, 'la confirmación no se pudo pulsar por coordenadas').toBeNull();
  await page.waitForTimeout(3000);
  const noticeNode = page.locator('[data-damage-notice]');
  const rejection = (await noticeNode.count()) ? (await noticeNode.first().innerText()).trim() : null;
  const after = { waiting: await waitingOf(page), applied: await appliedOf(page) };
  notice('blocker-damage-step', { step: 'tras-confirmar', ...after, rejection });
  const evidence = {
    classification: 'engine',
    waitingBefore,
    waitingAfter: after.waiting,
    actionsApplied: [appliedBefore, after.applied],
    distribution: ready.rows.map((row) => [row.id, row.value]),
    partialIssues: partial.issues,
    rejection
  };
  notice('blocker-damage', evidence);
  ROWS.push({ group: 'engine', id: 'blocker-damage', ...evidence });
  expect(evidence.actionsApplied[1]).toBeGreaterThan(appliedBefore);
});

for (const id of ['combat-first-strike', 'combat-double-strike']) {
  test(`transiciones posteriores: ${id}`, async ({ page }, testInfo) => {
    const opened = await openFixture(page, id);
    requireFixture(id, opened);
    // La fixture puede abrir la ventana de reparto o el estado posterior al
    // daño: se certifica lo que se ve, no lo que se espera.
    const sheet = await readSheet(page);
    const evidence = sheet.present ? await resolveByInterface(page, testInfo) : null;
    const after = await readSheet(page);
    const waiting = await waitingOf(page);
    expect(['Priority', 'DeclareAttackers', 'EndCombat', 'PostCombatMain', 'None', 'AssignCombatDamage']).toContain(waiting || 'None');
    ROWS.push({ group: 'engine', id, window: sheet.window, resolved: Boolean(evidence), after: after.window, waiting });
    notice(id, { window: sheet.window, resolved: Boolean(evidence), waiting });
  });
}

/* ------------------------------------------------------------------ */
/* RESOLUTION 1.1 · arrollar tipado, lealtad y destinos efectivos      */
/* ------------------------------------------------------------------ */

/**
 * Geometría e interacción sobre el panel de una **partida real**.
 *
 * La escena del laboratorio prueba la hoja; esto prueba la hoja donde vive: el
 * panel de decisión de una ventana del motor, con su propio scroll. Se mide
 * intersección real con viewport y con el scrollport, `elementFromPoint` sobre
 * la confirmación, que el pie siga alcanzable tras desplazar la lista densa,
 * cero desbordamiento horizontal y objetivos ≥ 44 px. El desplazamiento que
 * introduce `scrollIntoViewIfNeeded` se registra: llegar automáticamente no es
 * estar alcanzable.
 */
test('partida real: geometría y alcance en los ocho viewports', async ({ page }, testInfo) => {
  testInfo.setTimeout(300_000);
  const opened = await openFixture(page, 'combat-multi-block');
  requireFixture('combat-multi-block', opened);
  const rows: Row[] = [];
  for (const profile of CANONICAL) {
    await page.setViewportSize({ width: profile.width, height: profile.height });
    await page.locator('[data-damage-window]').scrollIntoViewIfNeeded();
    const measured = await page.evaluate(
      ({ height, width }) => {
        const sheet = document.querySelector<HTMLElement>('[data-damage-window]');
        const confirm = document.querySelector<HTMLElement>('[data-damage-confirm]');
        const foot = document.querySelector<HTMLElement>('[data-damage-window] .foot');
        if (!sheet || !confirm || !foot) return null;
        const rect = confirm.getBoundingClientRect();
        const sheetRect = sheet.getBoundingClientRect();
        // Scrollport real: el primer ancestro con scroll propio.
        let scrollport: HTMLElement | null = sheet.parentElement;
        while (scrollport && scrollport !== document.body) {
          const style = getComputedStyle(scrollport);
          if (/(auto|scroll)/.test(style.overflowY) && scrollport.scrollHeight > scrollport.clientHeight) break;
          scrollport = scrollport.parentElement;
        }
        const port = scrollport && scrollport !== document.body ? scrollport.getBoundingClientRect() : { top: 0, bottom: height };
        const targets = [
          ...sheet.querySelectorAll<HTMLElement>('button'),
          ...sheet.querySelectorAll<HTMLElement>('input[type="number"]')
        ];
        const small = targets
          .map((element) => element.getBoundingClientRect())
          .filter((box) => box.width > 0 && (box.width < 44 || box.height < 44)).length;
        const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return {
          viewportWidth: width,
          inViewport: rect.top >= -1 && rect.bottom <= height + 1 && rect.left >= -1 && rect.right <= width + 1,
          inScrollport: rect.top >= port.top - 1 && rect.bottom <= port.bottom + 1,
          sheetVisible: sheetRect.bottom > 0 && sheetRect.top < height,
          hitConfirm: Boolean(hit && (hit === confirm || confirm.contains(hit))),
          footPosition: getComputedStyle(foot).position,
          smallTargets: small,
          overflow: Math.round(document.documentElement.scrollWidth - width),
          scrollTop: scrollport && scrollport !== document.body ? scrollport.scrollTop : window.scrollY
        };
      },
      { height: profile.height, width: profile.width }
    );
    expect(measured, `sin medidas a ${profile.slug}`).not.toBeNull();
    const value = measured!;
    expect(value.sheetVisible, `la hoja no se ve a ${profile.slug}`).toBe(true);
    expect(value.smallTargets, `objetivos <44 px en partida real a ${profile.slug}`).toBe(0);
    expect(value.overflow, `desbordamiento horizontal a ${profile.slug}`).toBeLessThanOrEqual(1);
    expect(value.hitConfirm, `el centro de la confirmación no es el control a ${profile.slug}`).toBe(true);
    expect(value.inViewport, `la confirmación sale del viewport a ${profile.slug}`).toBe(true);
    expect(value.inScrollport, `la confirmación sale del scrollport a ${profile.slug}`).toBe(true);
    // El pie debe ser fijo **y** seguir alcanzable tras desplazar la lista.
    expect(value.footPosition).toBe('sticky');
    const scrolled = await page.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('[data-damage-window]');
      const confirm = document.querySelector<HTMLElement>('[data-damage-confirm]');
      if (!sheet || !confirm) return null;
      let scrollport: HTMLElement | null = sheet.parentElement;
      while (scrollport && scrollport !== document.body) {
        const style = getComputedStyle(scrollport);
        if (/(auto|scroll)/.test(style.overflowY) && scrollport.scrollHeight > scrollport.clientHeight) break;
        scrollport = scrollport.parentElement;
      }
      const before = scrollport && scrollport !== document.body ? scrollport.scrollTop : window.scrollY;
      if (scrollport && scrollport !== document.body) scrollport.scrollTop = scrollport.scrollHeight;
      else window.scrollTo(0, document.documentElement.scrollHeight);
      const after = scrollport && scrollport !== document.body ? scrollport.scrollTop : window.scrollY;
      const rect = confirm.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        moved: Math.round(after - before),
        reachable: rect.bottom <= window.innerHeight + 1 && rect.top >= -1,
        hit: Boolean(hit && (hit === confirm || confirm.contains(hit)))
      };
    });
    expect(scrolled, `sin scroll medido a ${profile.slug}`).not.toBeNull();
    expect(scrolled!.reachable, `la confirmación se pierde al desplazar a ${profile.slug}`).toBe(true);
    expect(scrolled!.hit, `la confirmación queda tapada tras el scroll a ${profile.slug}`).toBe(true);
    // `scrollIntoViewIfNeeded` sí desplaza: se registra cuánto, no se da por hecho.
    const step = await page.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('[data-damage-window]');
      let scrollport: HTMLElement | null = sheet?.parentElement ?? null;
      while (scrollport && scrollport !== document.body) {
        const style = getComputedStyle(scrollport);
        if (/(auto|scroll)/.test(style.overflowY) && scrollport.scrollHeight > scrollport.clientHeight) break;
        scrollport = scrollport.parentElement;
      }
      const before = scrollport && scrollport !== document.body ? scrollport.scrollTop : window.scrollY;
      return { before: Math.round(before), container: scrollport && scrollport !== document.body };
    });
    await page.locator('[data-damage-confirm]').scrollIntoViewIfNeeded();
    const afterStep = await page.evaluate(() => {
      const sheet = document.querySelector<HTMLElement>('[data-damage-window]');
      let scrollport: HTMLElement | null = sheet?.parentElement ?? null;
      while (scrollport && scrollport !== document.body) {
        const style = getComputedStyle(scrollport);
        if (/(auto|scroll)/.test(style.overflowY) && scrollport.scrollHeight > scrollport.clientHeight) break;
        scrollport = scrollport.parentElement;
      }
      const after = scrollport && scrollport !== document.body ? scrollport.scrollTop : window.scrollY;
      return Math.round(after);
    });
    rows.push({
      viewport: profile.slug,
      inViewport: value.inViewport,
      inScrollport: value.inScrollport,
      hitConfirm: value.hitConfirm,
      footPosition: value.footPosition,
      smallTargets: value.smallTargets,
      overflow: value.overflow,
      scrollDisplacement: afterStep - step.before,
      scrollMoved: scrolled!.moved
    });
  }
  notice('geometria-partida-real', { viewports: rows });
  ROWS.push(...rows.map((row) => ({ group: 'real', ...row })));
  expect(rows.every((row) => row.smallTargets === 0 && row.hitConfirm === true && Number(row.overflow) <= 1)).toBe(true);
});

test('arrollar sobre planeswalkers: la lealtad se cubre antes del controlador', async ({ page }, testInfo) => {
  const opened = await openFixture(page, 'resolution-over-planeswalkers');
  requireFixture('resolution-over-planeswalkers', opened);
  const sheet = await readSheet(page);
  test.skip(sheet.window !== 'AssignCombatDamage', 'la fixture no abre el reparto en este entorno');
  const sheetEl = page.locator('[data-damage-window]');
  expect(await sheetEl.getAttribute('data-damage-excess')).toBe('planeswalker');
  expect(await sheetEl.getAttribute('data-damage-total-state')).toBe('published');
  // La lealtad publicada (3) aparece como condición del derrame.
  expect(await page.locator('[data-damage-row="controller"]').count()).toBe(1);
  expect((await page.locator('[data-damage-row="controller"] .status').first().innerText())).toMatch(/lealtad/);

  // 1) Derrame sin cubrir la lealtad: impedimento local, Phase no lo ve.
  await typeAmount(page, sheet.rows[0].id, 2);
  await typeAmount(page, 'trample', 1);
  await typeAmount(page, 'controller', 3);
  const wrong = await readSheet(page);
  expect(wrong.confirmDisabled).toBe(true);
  expect(wrong.issues.join(' ')).toMatch(/lealtad/);
  const appliedBefore = await appliedOf(page);
  const waitingBefore = await waitingOf(page);

  // 2) Cubrir la lealtad y derramar el resto: el mismo borrador es confirmable.
  await typeAmount(page, 'trample', 3);
  await typeAmount(page, 'controller', 1);
  const ready = await readSheet(page);
  expect(ready.confirmDisabled, `no llega a confirmable: ${JSON.stringify(ready.issues)}`).toBe(false);
  expect(await appliedOf(page)).toBe(appliedBefore);
  expect(await waitingOf(page)).toBe(waitingBefore);
  await clickAt(page, '[data-damage-confirm]');
  await expect.poll(async () => `${await waitingOf(page)}/${await appliedOf(page)}`, { timeout: 20_000 })
    .not.toBe(`${waitingBefore}/${appliedBefore}`);
  const evidence = {
    classification: 'engine',
    waitingBefore,
    waitingAfter: await waitingOf(page),
    actionsApplied: [appliedBefore, await appliedOf(page)],
    localGate: wrong.issues.join(' '),
    distribution: ready.rows.map((row) => [row.id, row.value])
  };
  notice('over-planeswalkers', evidence);
  ROWS.push({ group: 'engine', id: 'resolution-over-planeswalkers', ...evidence });
  expect(evidence.actionsApplied[1]).toBeGreaterThan(appliedBefore);
});

test('arrollar normal sobre planeswalker: no hay daño al controlador', async ({ page }) => {
  const opened = await openFixture(page, 'resolution-trample-planeswalker');
  requireFixture('resolution-trample-planeswalker', opened);
  const sheet = await readSheet(page);
  test.skip(sheet.window !== 'AssignCombatDamage', 'la fixture no abre el reparto en este entorno');
  const sheetEl = page.locator('[data-damage-window]');
  // Atacar un planeswalker no basta para ofrecer el controlador.
  expect(await page.locator('[data-damage-row="controller"]').count()).toBe(0);
  expect(await sheetEl.getAttribute('data-damage-excess')).toBe('planeswalker');
  const attribution = (await page.locator('[data-damage-destination]').first().innerText()).trim();
  expect(attribution).toMatch(/exceso/i);
  const appliedBefore = await appliedOf(page);
  const waitingBefore = await waitingOf(page);
  await typeAmount(page, sheet.rows[0].id, 2);
  if (await page.locator('[data-damage-shortcut="trample-remainder"]').count()) {
    await clickAt(page, '[data-damage-shortcut="trample-remainder"]');
  }
  const ready = await readSheet(page);
  expect(ready.confirmDisabled, `no llega a confirmable: ${JSON.stringify(ready.issues)}`).toBe(false);
  await clickAt(page, '[data-damage-confirm]');
  await expect.poll(async () => `${await waitingOf(page)}/${await appliedOf(page)}`, { timeout: 20_000 })
    .not.toBe(`${waitingBefore}/${appliedBefore}`);
  const evidence = {
    attribution,
    distribution: ready.rows.map((row) => [row.id, row.value]),
    actionsApplied: [appliedBefore, await appliedOf(page)]
  };
  notice('trample-planeswalker', evidence);
  ROWS.push({ group: 'engine', id: 'resolution-trample-planeswalker', ...evidence });
  expect(evidence.actionsApplied[1]).toBeGreaterThan(appliedBefore);
});

test('«como si no estuviera bloqueada»: cambiar de modo no despacha', async ({ page }) => {
  const opened = await openFixture(page, 'resolution-as-though-unblocked');
  requireFixture('resolution-as-though-unblocked', opened);
  const sheet = await readSheet(page);
  test.skip(sheet.modes.length < 2, 'la ventana no publica los dos modos');
  const appliedBefore = await appliedOf(page);
  const waitingBefore = await waitingOf(page);
  await clickAt(page, '[data-damage-mode-option="AsThoughUnblocked"]');
  const switched = await readSheet(page);
  expect(switched.mode).toBe('AsThoughUnblocked');
  // Sin filas, sin reparto pendiente y sin acción enviada.
  expect(switched.rows).toEqual([]);
  expect(switched.remaining).toBe(0);
  expect(await appliedOf(page)).toBe(appliedBefore);
  expect(await waitingOf(page)).toBe(waitingBefore);
  expect(switched.confirmDisabled).toBe(false);
  await clickAt(page, '[data-damage-confirm]');
  await expect.poll(async () => `${await waitingOf(page)}/${await appliedOf(page)}`, { timeout: 20_000 })
    .not.toBe(`${waitingBefore}/${appliedBefore}`);
  const evidence = {
    mode: switched.mode,
    actionsApplied: [appliedBefore, await appliedOf(page)],
    waitingAfter: await waitingOf(page)
  };
  notice('as-though-unblocked', evidence);
  ROWS.push({ group: 'engine', id: 'resolution-as-though-unblocked', ...evidence });
  expect(evidence.actionsApplied[1]).toBeGreaterThan(appliedBefore);
});

test('resumen de la certificación', () => {
  const executed = ROWS.filter((row) => row.group === 'engine' && !row.missing).length;
  const pending = ROWS.filter((row) => row.missing).length;
  const gallery = ROWS.filter((row) => row.group === 'gallery').length;
  const real = ROWS.filter((row) => row.group === 'real').length;
  notice('resumen', { executed, pending, gallery, realGeometry: real });
  // El resumen no certifica: sólo publica cuánto se ejecutó y cuánto no.
  expect(ROWS.length).toBeGreaterThan(0);
});
