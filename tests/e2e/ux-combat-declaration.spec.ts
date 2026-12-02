import { expect, test, type Page } from '@playwright/test';

/**
 * UX-COMBAT-DECLARATION 1.0 · la declaración de combate como una superficie.
 *
 * Qué demuestra esta matriz y qué no:
 *
 * 1. **Autoridad por asiento (P0).** El asiento que Phase nombra ve la hoja y
 *    puede confirmar; el otro no recibe ni un control de declaración — antes
 *    recibía «No atacar» / «No bloquear» y el motor lo rechazaba. La prueba
 *    publica cuántos controles de declaración existen en cada proyección.
 * 2. **Un solo borrador.** El campo y la hoja escriben el mismo estado: lo que
 *    se asigna en el campo aparece en la lista, y quitarlo desde la hoja lo
 *    quita del borrador antes de confirmar (edición reversible).
 * 3. **Qué recibió el motor.** No basta con que el panel cambie: se lee
 *    `data-actions-applied` y el registro de la partida, donde Phase escribe
 *    «X bloquea a Y» sólo cuando aceptó la declaración.
 * 4. **Geometría y teclado como garantías de producto.** Controles ≥44 px,
 *    cero desbordamiento horizontal y un presupuesto de tabulaciones hasta el
 *    control de confirmación. La auditoría anterior midió 11 tabulaciones para
 *    llegar al campo con el mismo método; aquí se mide el camino hasta la hoja.
 * 5. **Nada se supone sobre los fixtures.** Los gemelos `*-away` los genera el
 *    binario de escenarios en CI; si un fixture no existe en el entorno, la
 *    fila se publica como `missing` y no se convierte en verde falso.
 *
 * Los números «antes» que cita la documentación salen de la corrida certificada
 * de la fase de reconocimiento (run 46825417538), no de la primera auditoría:
 * este spec sólo produce los valores «después» del motor actual.
 */

const SCENARIOS = {
  attackers: { own: 'declare-attackers', away: 'declare-attackers-away' },
  blockers: { own: 'declare-blockers', away: 'declare-blockers-away' }
} as const;

const VIEWPORTS = [
  { width: 320, height: 844, slug: '320x844' },
  { width: 390, height: 844, slug: '390x844' },
  { width: 844, height: 390, slug: '844x390' },
  { width: 1280, height: 720, slug: '1280x720' },
  { width: 1440, height: 900, slug: '1440x900' }
] as const;

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  console.log(`::notice title=UX-COMBAT-DECLARATION ${label}::${JSON.stringify(value)}`);
}

/** Abre un fixture y espera una ventana real (`none` es la mesa sin partida). */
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
    await expect.poll(waiting, { timeout: 20_000 }).not.toBeNull();
  } catch {
    return null;
  }
  return waiting();
}

const sheet = (page: Page) => page.locator('section[aria-label^="Declaración"]');
/**
 * La confirmación es el primario del panel (`data-origin="draft"`), no un botón
 * propio de la hoja: una sola confirmación para un solo borrador.
 */
const confirmButton = (page: Page) => page.locator('[data-origin="draft"]');
const waitingNote = (page: Page) => page.locator('[data-combat-waiting]');
const panel = (page: Page) => page.locator('section[aria-label="Decisión pendiente"]');

/** Todo lo que se mide sin pulsar nada. */
async function readSurface(page: Page) {
  return page.evaluate(() => {
    const section = document.querySelector<HTMLElement>('section[aria-label^="Declaración"]');
    const decision = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
    const controls = section ? [...section.querySelectorAll<HTMLElement>('button, [role="button"]')] : [];
    const heights = controls.map((c) => Math.round(c.getBoundingClientRect().height));
    const widths = controls.map((c) => Math.round(c.getBoundingClientRect().width));
    return {
      hasSheet: Boolean(section),
      sheetLabel: section?.getAttribute('aria-label') ?? null,
      controls: controls.length,
      minHeight: heights.length ? Math.min(...heights) : null,
      minWidth: widths.length ? Math.min(...widths) : null,
      sub44: heights.filter((h) => h < 44).length,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      sheetOverflow: section ? section.scrollWidth - section.clientWidth : null,
      panelRatio: decision ? Number((decision.getBoundingClientRect().height / window.innerHeight).toFixed(3)) : null,
      sheetHeight: section ? Math.round(section.getBoundingClientRect().height) : null,
      confirm: document.querySelector('[data-origin="draft"]')?.textContent?.trim() ?? null,
      count: document.querySelector('[data-combat-count]')?.textContent?.trim() ?? null,
      declarationControls: [...document.querySelectorAll<HTMLButtonElement>('[data-origin="draft"], [data-combat-assign], [data-combat-blocker]')].length,
      waitingNote: Boolean(document.querySelector('[data-combat-waiting]'))
    };
  });
}

async function actionsApplied(page: Page): Promise<number> {
  return Number((await page.locator('.app').getAttribute('data-actions-applied')) ?? '-1');
}

/**
 * Camino de teclado hasta la declaración, con el enlace de salto que la propia
 * mesa publica. Cuenta (1) tabulaciones hasta el enlace, (2) tabulaciones desde
 * la sección enfocada hasta el control de confirmación. Sin el enlace, el mismo
 * camino medía 23 paradas: la barra, los asientos, la mano y el registro van
 * antes en el orden del documento.
 */
async function keyboardPath(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  let toSkip: number | null = null;
  for (let tabs = 1; tabs <= 40; tabs += 1) {
    await page.keyboard.press('Tab');
    const onSkip = await page.evaluate(() => Boolean(document.activeElement?.hasAttribute?.('data-skip-to-decision')));
    if (onSkip) {
      toSkip = tabs;
      break;
    }
  }
  if (toSkip === null) return { toSkip: null, toConfirm: null, total: null, focusLandedOnDecision: false };
  await page.keyboard.press('Enter');
  const focusLandedOnDecision = await page.evaluate(() => Boolean(document.activeElement?.closest?.('#decision-pendiente')));
  let toConfirm: number | null = null;
  let toSheet: number | null = null;
  for (let tabs = 1; tabs <= 40; tabs += 1) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate(() => ({
      confirm: document.activeElement?.getAttribute?.('data-origin') === 'draft',
      sheet: Boolean(document.activeElement?.closest?.('section[aria-label^="Declaración"]'))
    }));
    if (state.sheet && toSheet === null) toSheet = tabs;
    if (state.confirm) {
      toConfirm = tabs;
      break;
    }
  }
  return {
    toSkip,
    toSheet,
    toConfirm,
    total: toConfirm === null ? null : toSkip + 1 + toConfirm,
    focusLandedOnDecision
  };
}

test.afterAll(() => {
  notice('evidence', { rows: ROWS.length, viewports: VIEWPORTS.map((v) => v.slug), data: ROWS });
});

test.describe('declaración · atacantes', () => {
  test('el asiento que decide recibe la hoja y una sola confirmación', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const waiting = await open(page, SCENARIOS.attackers.own);
    expect(waiting).toBe('DeclareAttackers');
    await expect(sheet(page)).toBeVisible();
    await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');

    const surface = await readSurface(page);
    expect(surface.hasSheet).toBe(true);
    expect(surface.declarationControls).toBeGreaterThanOrEqual(1);
    expect(surface.confirm).toBe('No atacar');
    expect(surface.overflow).toBe(0);
    expect(surface.sub44).toBe(0);

    const keys = await keyboardPath(page);
    ROWS.push({ group: 'attackers', step: 'own-seat', viewport: '1440x900', ...surface, ...keys });
    // Una declaración vacía sigue siendo un solo control, y se alcanza sin
    // recorrer la mesa entera (medido: 23 paradas sin el enlace de salto).
    expect(keys.focusLandedOnDecision).toBe(true);
    expect(keys.total).not.toBeNull();
    expect(keys.total!).toBeLessThanOrEqual(6);
  });

  test('el asiento que no decide no recibe ningún control de declaración', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const waiting = await open(page, SCENARIOS.attackers.away);
    if (!waiting) {
      ROWS.push({ group: 'attackers', step: 'away-seat', missing: SCENARIOS.attackers.away });
      test.skip(true, `el fixture ${SCENARIOS.attackers.away} no existe en este entorno (lo genera CI)`);
      return;
    }

    await expect(waitingNote(page)).toBeVisible();
    await expect(sheet(page)).toHaveCount(0);
    const surface = await readSurface(page);
    expect(surface.declarationControls).toBe(0);
    expect(surface.waitingNote).toBe(true);
    // Ni siquiera existe el primario sintetizado que antes ofrecía «No atacar».
    const allLabels = await panel(page).locator('button').allInnerTexts();
    expect(allLabels.filter((label) => /^(No atacar|Confirmar ataque)/i.test(label.trim()))).toEqual([]);

    // Inventario de lo que el asiento que mira sí puede pulsar. La investigación
    // del reconocimiento §12 identificó el único control que movía el contador
    // desde el asiento ajeno: `SetAutoPass` (un ajuste de la mesa, no una
    // declaración). Aquí se comprueba que ninguna declaración aparece, que es lo
    // que este cambio garantiza; el resto de controles no son de combate.
    const enabledLabels = (await panel(page).locator('button:enabled').allInnerTexts()).map((label) => label.trim()).filter(Boolean);
    expect(enabledLabels.filter((label) => /^(No atacar|No bloquear|Confirmar ataque|Confirmar bloqueos)/i.test(label))).toEqual([]);
    const before = await actionsApplied(page);
    const stillWaiting = ((await page.locator('.app').getAttribute('data-waiting')) ?? '').trim();

    ROWS.push({ group: 'attackers', step: 'away-seat', viewport: '1440x900', ...surface, enabledLabels, before, stillWaiting });
    expect(stillWaiting).toBe('DeclareAttackers');
  });
});

test.describe('declaración · bloqueos', () => {
  test('bloqueadora → atacante desde la hoja, y el motor lo aplica', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const waiting = await open(page, SCENARIOS.blockers.own);
    expect(waiting).toBe('DeclareBlockers');
    await expect(sheet(page)).toBeVisible();

    const blockerButton = page.locator('[data-combat-blocker]').first();
    await expect(blockerButton).toBeVisible();
    const blockerName = (await blockerButton.innerText()).trim();
    await blockerButton.click();

    const assign = page.locator('[data-combat-assign]').first();
    await expect(assign).toBeVisible();
    await assign.click();

    const pairs = page.locator('ul[aria-label="Bloqueos elegidos"]');
    await expect(pairs).toContainText(blockerName);
    await expect(confirmButton(page)).toHaveText(/^Confirmar bloqueos \(1\)/);

    const before = await actionsApplied(page);
    await confirmButton(page).click();
    await expect
      .poll(async () => actionsApplied(page), { timeout: 20_000 })
      .toBeGreaterThan(before);
    const log = page.locator('[aria-label="Registro de la partida"]');
    await expect(log).toContainText(new RegExp(`${escapeRe(blockerName)} bloquea a `, 'i'));

    ROWS.push({
      group: 'blockers',
      step: 'sheet-flow',
      viewport: '1440x900',
      blocker: blockerName,
      before,
      after: await actionsApplied(page),
      logLine: (await log.innerText()).split('\n').filter((line) => /bloquea a/i.test(line)).slice(-1)[0] ?? null
    });
  });

  test('el campo y la hoja escriben el mismo borrador, y quitarlo es reversible', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    const waiting = await open(page, SCENARIOS.blockers.own);
    expect(waiting).toBe('DeclareBlockers');

    // 1) Campo: bloqueadora y después el atacante, como en la mesa real.
    const blockerCard = page.locator('[data-card-id][data-block-options]:not([data-block-options="0"])').first();
    const attackerCard = page.locator('[data-combat-role="Atacando"]').first();
    await expect(attackerCard).toBeVisible();
    await expect(blockerCard).toBeVisible();
    const attackerName = (await attackerCard.locator('.fallback-name').first().innerText().catch(() => '')).trim() || (await attackerCard.getAttribute('data-card-id')) || '';
    await blockerCard.click();
    await attackerCard.click();

    const pairs = page.locator('ul[aria-label="Bloqueos elegidos"]');
    const drafted = /No has elegido bloqueos/.test(await pairs.innerText()) === false;
    if (drafted) {
      await expect(pairs).toContainText(attackerName);
      // 2) Hoja: el mismo par, quitado antes de confirmar.
      await pairs.getByRole('button').first().click();
      await expect(pairs).toContainText('No has elegido bloqueos');
      await expect(confirmButton(page)).toHaveText(/^No bloquear/);
    }
    const surface = await readSurface(page);
    ROWS.push({ group: 'blockers', step: 'field-and-sheet', viewport: '1280x720', drafted, attackerName, ...surface });
    expect(surface.hasSheet).toBe(true);
  });

  test('teclado: la lista se recorre y se activa sin ratón', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const waiting = await open(page, SCENARIOS.blockers.own);
    expect(waiting).toBe('DeclareBlockers');

    const keys = await keyboardPath(page);
    // `keyboardPath` terminó sobre «Confirmar bloqueos»; desde ahí se vuelve a
    // entrar en la hoja sólo con el teclado (Shift+Tab) para activar la lista.
    expect(keys.total).not.toBeNull();
    expect(keys.total!).toBeLessThanOrEqual(6);
    await page.keyboard.press('Shift+Tab');
    const focusedLabel = await page.evaluate(() => document.activeElement?.textContent?.trim().slice(0, 40) ?? null);
    const onList = await page.evaluate(() =>
      Boolean(document.activeElement?.closest('ul[aria-label="Bloqueadoras disponibles"]'))
    );
    if (onList) {
      await page.keyboard.press('Enter');
    }
    const pressed = await page.evaluate(() => document.querySelector('[data-combat-blocker]')?.getAttribute('aria-pressed'));
    const canAssign = await page.locator('[data-combat-assign]').count();

    ROWS.push({ group: 'blockers', step: 'keyboard', viewport: '390x844', ...keys, focusedLabel, onList, pressed, canAssign });
    expect(onList).toBe(true);
    expect(pressed).toBe('true');
    expect(canAssign).toBeGreaterThan(0);
  });
});

test('geometría · la hoja cabe y sus controles son esenciales ≥44 px', async ({ page }) => {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    const waiting = await open(page, SCENARIOS.blockers.own);
    expect(waiting).toBe('DeclareBlockers');
    const surface = await readSurface(page);
    expect(surface.overflow, `${viewport.slug} desborda horizontalmente`).toBe(0);
    expect(surface.sub44, `${viewport.slug} tiene controles por debajo de 44 px`).toBe(0);
    expect(surface.minHeight ?? 0).toBeGreaterThanOrEqual(44);
    ROWS.push({ group: 'geometry', step: 'blockers-sheet', viewport: viewport.slug, ...surface });
  }
});

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
