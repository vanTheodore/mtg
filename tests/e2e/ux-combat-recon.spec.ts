import { expect, test, type Page } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';

/**
 * UX-COMBAT · reconocimiento de medición.
 *
 * No toca la interfaz: abre los dos fixtures de combate que el pin publica
 * (`declare-attackers`, `declare-blockers`), mide lo que la mesa ofrece a cada
 * viewport y publica los números como avisos acotados del check-run. Es la
 * línea base de `docs/UX-COMBAT-RECON.md`: sirve para decidir, no para
 * aprobar el rediseño.
 *
 * Todo lo que se mide es lo que una persona puede ver y tocar: rectángulos,
 * etiquetas, orden de tabulación y si el motor avanzó cuando se pulsó. No se
 * construye ninguna `GameAction` y no se lee el estado interno de Svelte.
 */
const VIEWPORTS = [
  { width: 320, height: 844, slug: '320x844', touch: true },
  { width: 375, height: 812, slug: '375x812', touch: true },
  { width: 390, height: 844, slug: '390x844', touch: true },
  { width: 768, height: 1024, slug: '768x1024', touch: true },
  { width: 1440, height: 900, slug: '1440x900', touch: false },
  { width: 844, height: 390, slug: '844x390', touch: true }
] as const;

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  console.log(`::notice title=UX-COMBAT ${label}::${JSON.stringify(value)}`);
}

async function open(page: Page, id: string) {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  const app = page.locator('.app');
  await expect
    .poll(async () => {
      const waiting = await app.getAttribute('data-waiting');
      return waiting && waiting !== 'none' ? waiting : null;
    }, { timeout: 30_000 })
    .not.toBeNull();
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
}

/** Una sola lectura del DOM: rectángulos, etiquetas y orden de tabulación. */
const readDom = (page: Page) => page.evaluate(() => {
  const root = document.querySelector<HTMLElement>('.app');
  const panel = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
  const visible = (element: Element | null): element is HTMLElement => {
    if (!(element instanceof HTMLElement)) return false;
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
  };
  const box = (element: Element | null) => {
    if (!(element instanceof HTMLElement)) return null;
    const rect = element.getBoundingClientRect();
    const round = (value: number) => Math.round(value);
    return { x: round(rect.x), y: round(rect.y), w: round(rect.width), h: round(rect.height) };
  };
  const rect = (element: Element | null) => {
    const measured = box(element);
    return measured ? { w: measured.w, h: measured.h } : null;
  };
  const panelButtons = panel ? [...panel.querySelectorAll('button')].filter(visible) : [];
  const cards = [...document.querySelectorAll('[data-card-id]')].filter(visible) as HTMLElement[];
  const primary = document.querySelector<HTMLElement>('[data-decision-primary]');
  const live = document.querySelector('[aria-live]');
  const measure = (element: HTMLElement) => ({
    label: (element.textContent ?? '').trim().slice(0, 48),
    ...rect(element),
    tabIndex: element.tabIndex,
    role: element.getAttribute('role')
  });
  return {
    waiting: root?.dataset.waiting ?? '',
    viewer: Number(root?.dataset.viewer ?? -1),
    phase: root?.dataset.phase ?? '',
    busy: root?.dataset.busy ?? '',
    innerHeight: window.innerHeight,
    innerWidth: window.innerWidth,
    horizontalOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
    verticalScroll: Math.max(0, document.documentElement.scrollHeight - window.innerHeight),
    panel: rect(panel),
    panelBox: box(panel),
    panelText: (panel?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160),
    panelButtons: panelButtons.map(measure),
    smallestPanelButton: panelButtons.length
      ? Math.min(...panelButtons.map((button) => Math.min(rect(button)!.w, rect(button)!.h)))
      : 0,
    primary: primary && visible(primary) ? measure(primary) : null,
    cards: cards.map((card) => {
      const rect = card.getBoundingClientRect();
      return {
        id: card.dataset.cardId ?? '',
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        tabIndex: card.tabIndex
      };
    }),
    // Fracción del área de cada carta que un dedo puede alcanzar de verdad:
    // 25 puntos de una rejilla 5×5, comprobando qué elemento queda encima.
    // Un `elementFromPoint` devuelve el panel de decisión cuando la hoja tapa
    // el campo, y eso es información de producto, no un detalle de CSS.
    hittable: cards.map((card) => {
      const box = card.getBoundingClientRect();
      let hits = 0;
      let samples = 0;
      for (let column = 1; column <= 5; column += 1) {
        for (let row = 1; row <= 5; row += 1) {
          const x = box.left + (box.width * column) / 6;
          const y = box.top + (box.height * row) / 6;
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
          samples += 1;
          const element = document.elementFromPoint(x, y);
          if (element && (element === card || card.contains(element))) hits += 1;
        }
      }
      return { id: card.dataset.cardId ?? '', hits, samples };
    }),
    liveRegion: live ? { role: live.getAttribute('role'), text: (live.textContent ?? '').trim().slice(0, 80) } : null
  };
});


/** El contenedor que de verdad se desplaza y cuánto queda alcanzable tras hacerlo. */
async function reveal(page: Page, cardIds: string[]) {
  const before = await page.evaluate((ids) => {
    const card = document.querySelector<HTMLElement>(`[data-card-id="${ids[0]}"]`);
    let node: HTMLElement | null = card?.parentElement ?? null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
      node = node.parentElement;
    }
    return { scroller: node ? `${node.tagName}.${node.className.toString().slice(0, 32)}` : null, scrollTop: node?.scrollTop ?? 0 };
  }, cardIds);
  await page.locator(`[data-card-id="${cardIds[0]}"]`).scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(200);
  const after = await page.evaluate((ids) => {
    const card = document.querySelector<HTMLElement>(`[data-card-id="${ids[0]}"]`);
    let node: HTMLElement | null = card?.parentElement ?? null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
      node = node.parentElement;
    }
    let hits = 0;
    let samples = 0;
    if (card) {
      const box = card.getBoundingClientRect();
      for (let column = 1; column <= 5; column += 1) {
        for (let row = 1; row <= 5; row += 1) {
          const x = box.left + (box.width * column) / 6;
          const y = box.top + (box.height * row) / 6;
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
          samples += 1;
          const element = document.elementFromPoint(x, y);
          if (element && (element === card || card.contains(element))) hits += 1;
        }
      }
    }
    return { scrollTop: node?.scrollTop ?? 0, hits, samples, pageScrollY: window.scrollY };
  }, cardIds);
  return {
    scroller: before.scroller,
    scrolledBy: Math.round(after.scrollTop - before.scrollTop),
    pageScrollY: after.pageScrollY,
    hittableAfterScroll: after.samples ? Number((after.hits / after.samples).toFixed(2)) : null
  };
}

async function elapsed(page: Page, action: () => Promise<void>): Promise<number> {
  const started = Date.now();
  await action();
  await page.waitForTimeout(250);
  return Date.now() - started;
}

test.describe.configure({ mode: 'default' });

for (const viewport of VIEWPORTS) {
  test(`combate · atacantes · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, 'declare-attackers');
    const driver = createBoardDriver(page);
    const before = await readDom(page);

    // Ratón: una criatura válida debe formar el borrador, no sólo resaltarse.
    const card = driver.battlefield.locator('[data-card-id]').first();
    let mouseDeclared = false;
    let mouseMs = 0;
    try {
      mouseMs = await elapsed(page, async () => { await card.click({ timeout: 5_000 }); });
      mouseDeclared = /confirmar ataque/i.test((await page.locator('[data-decision-primary]').innerText({ timeout: 2_000 })));
    } catch { /* se mide lo que ocurrió, no se exige */ }
    const afterMouse = await readDom(page);
    const revealInfo = await reveal(page, before.cards.map((card) => card.id));

    // Coste de la declaración: pulsaciones que hacen falta para que el motor
    // avance desde la apertura de la ventana (una por criatura + confirmación).
    let tapsToConfirm: number | null = null;
    try {
      const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
      await page.locator('[data-decision-primary]').click({ timeout: 5_000 });
      await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied')), { timeout: 10_000 }).toBeGreaterThan(before);
      tapsToConfirm = 2;
    } catch { /* la ventana puede requerir destino; se registra lo medido */ }

    ROWS.push({
      scenario: 'declare-attackers',
      viewport: viewport.slug,
      waiting: before.waiting,
      viewer: before.viewer,
      horizontalOverflow: before.horizontalOverflow,
      verticalScroll: before.verticalScroll,
      panelHeightRatio: before.panel ? Number((before.panel.h / before.innerHeight).toFixed(3)) : null,
      primaryLabel: before.primary?.label ?? null,
      primaryHeight: before.primary?.h ?? null,
      panelButtons: before.panelButtons.length,
      smallestPanelButton: before.smallestPanelButton,
      subFortyFour: before.panelButtons.filter((button) => Math.min(button.w ?? 0, button.h ?? 0) < 44).map((button) => `${button.label}(${button.w}x${button.h})`),
      battlefieldCards: before.cards.length,
      smallestCardSide: before.cards.length ? Math.min(...before.cards.map((c) => Math.min(c.w, c.h))) : null,
      cardTabIndex: before.cards[0]?.tabIndex ?? null,
      cardHittable: before.hittable.map((entry) => (entry.samples ? Number((entry.hits / entry.samples).toFixed(2)) : null)),
      cardOnScreen: before.cards.map((c) => c.y >= 0 && c.y + c.h <= before.innerHeight),
      liveRegion: before.liveRegion?.role ?? null,
      mouseDeclared,
      mouseMs,
      primaryAfterClick: afterMouse.primary?.label ?? null,
      tapsToConfirm,
      ...revealInfo
    });
  });

  test(`combate · bloqueadores · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, 'declare-blockers');
    const driver = createBoardDriver(page);
    const before = await readDom(page);
    let blockerDeclared = false;
    try {
      blockerDeclared = await driver.declareBlocker();
    } catch { /* ídem */ }
    const after = await readDom(page);
    const revealInfo = await reveal(page, before.cards.map((card) => card.id));

    ROWS.push({
      scenario: 'declare-blockers',
      viewport: viewport.slug,
      waiting: before.waiting,
      viewer: before.viewer,
      horizontalOverflow: before.horizontalOverflow,
      verticalScroll: before.verticalScroll,
      panelHeightRatio: before.panel ? Number((before.panel.h / before.innerHeight).toFixed(3)) : null,
      primaryLabel: before.primary?.label ?? null,
      primaryHeight: before.primary?.h ?? null,
      panelButtons: before.panelButtons.length,
      smallestPanelButton: before.smallestPanelButton,
      subFortyFour: before.panelButtons.filter((button) => Math.min(button.w ?? 0, button.h ?? 0) < 44).map((button) => `${button.label}(${button.w}x${button.h})`),
      battlefieldCards: before.cards.length,
      smallestCardSide: before.cards.length ? Math.min(...before.cards.map((c) => Math.min(c.w, c.h))) : null,
      cardHittable: before.hittable.map((entry) => (entry.samples ? Number((entry.hits / entry.samples).toFixed(2)) : null)),
      cardOnScreen: before.cards.map((c) => c.y >= 0 && c.y + c.h <= before.innerHeight),
      blockerDeclared,
      ...revealInfo,
      primaryAfterDeclare: after.primary?.label ?? null
    });
  });
}

test('combate · teclado · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'declare-attackers');
  const driver = createBoardDriver(page);
  const card = driver.battlefield.locator('[data-card-id]').first();
  const focusable = await card.evaluate((element) => ({
    tabIndex: (element as HTMLElement).tabIndex,
    role: element.getAttribute('role'),
    interactive: element.matches('button, [role="button"], [tabindex]:not([tabindex="-1"])')
  }));
  // Tabulación real: cuántos saltos hacen falta para que el foco llegue a la mesa.
  let tabs = 0;
  let reached = false;
  for (; tabs < 40; tabs += 1) {
    await page.keyboard.press('Tab');
    reached = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return Boolean(active && (active.dataset?.cardId || active.closest('[data-card-id]')));
    });
    if (reached) break;
  }
  let keyboardDeclared = false;
  if (reached) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    keyboardDeclared = /confirmar ataque/i.test(await page.locator('[data-decision-primary]').innerText().catch(() => ''));
  }
  ROWS.push({ scenario: 'declare-attackers', viewport: '390x844', modality: 'keyboard', ...focusable, tabsToCard: reached ? tabs + 1 : null, keyboardDeclared });
});

test.describe('combate · táctil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } as never });

  test('combate · táctil · 390x844', async ({ page }) => {
    await open(page, 'declare-attackers');
    const driver = createBoardDriver(page);
    const dom = await readDom(page);
    const label = () => page.locator('[data-decision-primary]').innerText().catch(() => '');
    let coldTapDeclared = false;
    const coldBox = await driver.battlefield.locator('[data-card-id]').first().boundingBox();
    if (coldBox) {
      await page.touchscreen.tap(coldBox.x + coldBox.width / 2, coldBox.y + coldBox.height / 2).catch(() => {});
      await page.waitForTimeout(400);
      coldTapDeclared = /confirmar ataque/i.test(await label());
    }
    // El mismo dedo, después de que el campo se desplace para dejar la carta a
    // la vista. Si aquí sí declara, el gesto existe y lo que falta es alcance.
    const revealInfo = await reveal(page, dom.cards.map((card) => card.id));
    const warmBox = await driver.battlefield.locator('[data-card-id]').first().boundingBox();
    let warmTapDeclared = false;
    if (warmBox) {
      await page.touchscreen.tap(warmBox.x + warmBox.width / 2, warmBox.y + warmBox.height / 2).catch(() => {});
      await page.waitForTimeout(400);
      warmTapDeclared = /confirmar ataque/i.test(await label());
    }
    ROWS.push({
      scenario: 'declare-attackers',
      viewport: '390x844',
      modality: 'touch',
      tapTarget: coldBox ? { w: Math.round(coldBox.width), h: Math.round(coldBox.height) } : null,
      hittableAtOpen: dom.hittable.map((entry) => (entry.samples ? Number((entry.hits / entry.samples).toFixed(2)) : null)),
      coldTapDeclared,
      ...revealInfo,
      warmTapDeclared
    });
  });
});

test('combate · autoridad por asiento · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, 'declare-blockers');
  const driver = createBoardDriver(page);
  const actor = await readDom(page);
  // La ventana pertenece a P1. Se intenta pasar el dispositivo con el diálogo
  // del producto (nunca por debajo) y se registra lo que ocurre: si no hay
  // handoff disponible, el asiento que no declara no puede ni siquiera mirar
  // esta ventana durante el combate.
  const switched = await driver.settleSeat().then(() => true).catch(() => false);
  await page.waitForTimeout(500);
  const other = await readDom(page);
  ROWS.push({
    scenario: 'declare-blockers',
    viewport: '390x844',
    modality: 'authority',
    actorViewer: actor.viewer,
    otherSeatViewer: other.viewer,
    handoffAvailable: switched && other.viewer !== actor.viewer,
    otherSeatPrimary: other.primary?.label ?? null,
    otherSeatWaiting: other.waiting,
    // Sin handoff, la ventana de combate no es observable por el otro asiento:
    // la privacidad la garantiza el turno, no un gate de la ventana.
    note: 'mid-decision handoff unavailable'
  });
});

test.afterAll(() => {
  // GitHub recorta cada anotación a ~4 KB y a diez por paso, así que la
  // medición se publica en cuatro avisos pequeños: atacantes, bloqueadoras,
  // modalidades y totales. Cada uno cabe entero y se lee por la API.
  const numeric = (key: string) => ROWS.map((row) => Number(row[key])).filter((value) => Number.isFinite(value) && value > 0);
  const smallest = (key: string) => (numeric(key).length ? Math.min(...numeric(key)) : null);
  const sha = process.env.MESA_EVIDENCE_SHA ?? process.env.GITHUB_SHA ?? 'local';
  const byViewport = (scenario: string) =>
    ROWS.filter((row) => row.scenario === scenario && !row.modality).sort((a, b) => String(a.viewport).localeCompare(String(b.viewport)));

  notice('attackers', { sha, rows: byViewport('declare-attackers') });
  notice('blockers', { sha, rows: byViewport('declare-blockers') });
  notice('modalities', { sha, rows: ROWS.filter((row) => Boolean(row.modality)) });
  notice('totals', {
    sha,
    rows: ROWS.length,
    totals: {
      smallestPanelButton: smallest('smallestPanelButton'),
      smallestCardSide: smallest('smallestCardSide'),
      maxOverflowPx: Math.max(0, ...ROWS.map((row) => Number(row.horizontalOverflow) || 0)),
      maxPanelHeightRatio: Math.max(0, ...ROWS.map((row) => Number(row.panelHeightRatio) || 0)),
      revealedByScroller: ROWS.filter((row) => typeof row.scrolledBy === 'number' && row.scrolledBy > 0).length,
      zeroHittableRows: ROWS.filter((row) => Array.isArray(row.cardHittable) && row.cardHittable.every((value) => value === 0)).length,
      mouseDeclared: ROWS.filter((row) => row.mouseDeclared === true).length,
      coldTapDeclared: ROWS.filter((row) => row.coldTapDeclared === true).length,
      warmTapDeclared: ROWS.filter((row) => row.warmTapDeclared === true).length,
      keyboardDeclared: ROWS.filter((row) => row.keyboardDeclared === true).length
    }
  });
});
