import { expect, test, type Page } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';

/**
 * UX-COMBAT · reconocimiento de medición (segunda iteración).
 *
 * Correcciones metodológicas respecto de la primera versión:
 *
 * 1. Las cartas se miden **sólo** en las dos superficies de campo
 *    (`section.battlefield[data-side="player"]` y `[data-side="opponent"]`), nunca
 *    por `[data-card-id]` en toda la página: la mano y el cementerio no son la mesa.
 * 2. Geometría y acciones viven en pruebas distintas. La prueba de geometría no
 *    pulsa nada; la de acción no vuelve a medir accesibilidad.
 * 3. El desplazamiento se mide **antes** de seleccionar atacantes o confirmar
 *    bloqueos, y las dos lecturas (antes/después) se hacen sobre el mismo estado
 *    de juego, comprobado con `data-actions-applied` y `data-waiting`.
 * 4. Después de confirmar no se mide accesibilidad: la ventana ya avanzó.
 * 5. Se conserva el experimento táctil frío/caliente y se añade el equivalente con
 *    ratón, más una prueba que demuestra el auto-desplazamiento de `locator.click()`.
 * 6. La latencia se mide hasta el cambio visible efectivo (`aria-pressed` de la
 *    carta, etiqueta de la acción primaria, `data-actions-applied`), no con esperas
 *    fijas.
 * 7. Cada fixture declara el `WaitingFor` exacto que debe estar vivo al abrir.
 */
const VIEWPORTS = [
  { width: 320, height: 844, slug: '320x844' },
  { width: 375, height: 812, slug: '375x812' },
  { width: 390, height: 844, slug: '390x844' },
  { width: 768, height: 1024, slug: '768x1024' },
  { width: 1440, height: 900, slug: '1440x900' },
  { width: 844, height: 390, slug: '844x390' }
] as const;

/** El `WaitingFor` que el fixture debe tener vivo, exacto. */
const SCENARIOS = {
  attackers: { id: 'declare-attackers', waiting: 'DeclareAttackers', field: 'player' as const },
  blockers: { id: 'declare-blockers', waiting: 'DeclareBlockers', field: 'player' as const }
};

const OWN = 'section.battlefield[data-side="player"]';
const RIVAL = 'section.battlefield[data-side="opponent"]';

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  console.log(`::notice title=UX-COMBAT ${label}::${JSON.stringify(value)}`);
}

async function open(page: Page, id: string, waiting: string) {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  const app = page.locator('.app');
  // El tipo exacto, no «algo que no sea none».
  await expect(app).toHaveAttribute('data-waiting', waiting, { timeout: 30_000 });
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
}

/* ------------------------------------------------------------------ */
/* Geometría: una sola lectura del DOM, sin tocar nada                 */
/* ------------------------------------------------------------------ */

const readGeometry = (page: Page) =>
  page.evaluate(
    ({ ownSelector, rivalSelector }) => {
      const round = (value: number) => Math.round(value);
      const isVisible = (element: HTMLElement) => {
        const style = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      };
      /** Fracción de la carta que un dedo alcanza de verdad, y el primer punto que sirve. */
      const sample = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        let hits = 0;
        let samples = 0;
        let point: { x: number; y: number } | null = null;
        for (let column = 1; column <= 5; column += 1) {
          for (let row = 1; row <= 5; row += 1) {
            const x = rect.left + (rect.width * column) / 6;
            const y = rect.top + (rect.height * row) / 6;
            if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
            samples += 1;
            const top = document.elementFromPoint(x, y);
            if (top && (top === element || element.contains(top))) {
              hits += 1;
              point ??= { x: round(x), y: round(y) };
            }
          }
        }
        return { hits, samples, point };
      };
      const scrollerOf = (element: HTMLElement | null) => {
        let node = element?.parentElement ?? null;
        while (node) {
          const style = getComputedStyle(node);
          if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node;
          node = node.parentElement;
        }
        return null;
      };
      const readCard = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        const { hits, samples, point } = sample(element);
        return {
          id: element.dataset.cardId ?? '',
          x: round(rect.x),
          y: round(rect.y),
          w: round(rect.width),
          h: round(rect.height),
          attackOptions: Number(element.dataset.attackOptions ?? -1),
          blockOptions: Number(element.dataset.blockOptions ?? -1),
          role: element.dataset.combatRole ?? 'none',
          pressed: element.getAttribute('aria-pressed') === 'true',
          onScreen: rect.top >= 0 && rect.bottom <= window.innerHeight && rect.left >= 0 && rect.right <= window.innerWidth,
          hits,
          samples,
          point
        };
      };
      const readField = (selector: string) => {
        const section = document.querySelector<HTMLElement>(selector);
        if (!section) return null;
        const cards = [...section.querySelectorAll<HTMLElement>('[data-card-id]')].filter(isVisible);
        const scroller = scrollerOf(section);
        return {
          cards: cards.map(readCard),
          scroller: scroller ? `${scroller.tagName.toLowerCase()}.${scroller.className.toString().split(' ')[0]}` : null,
          scrollTop: scroller ? round(scroller.scrollTop) : 0,
          scrollRoom: scroller ? round(scroller.scrollHeight - scroller.clientHeight) : 0
        };
      };
      const panel = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
      const panelRect = panel?.getBoundingClientRect();
      const panelButtons = panel ? [...panel.querySelectorAll<HTMLElement>('button')].filter(isVisible) : [];
      const button = (element: HTMLElement) => {
        const rect = element.getBoundingClientRect();
        return {
          label: (element.textContent ?? '').trim().slice(0, 40),
          w: round(rect.width),
          h: round(rect.height)
        };
      };
      const app = document.querySelector<HTMLElement>('.app');
      const own = readField(ownSelector);
      const rival = readField(rivalSelector);
      return {
        waiting: app?.dataset.waiting ?? '',
        phase: app?.dataset.phase ?? '',
        viewer: Number(app?.dataset.viewer ?? -1),
        actionsApplied: Number(app?.dataset.actionsApplied ?? -1),
        activePlayer: app?.dataset.activePlayer ?? '',
        priorityPlayer: app?.dataset.priorityPlayer ?? '',
        windowScrollY: round(window.scrollY),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        horizontalOverflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        panel: panelRect
          ? { y: round(panelRect.y), h: round(panelRect.height), ratio: Number((panelRect.height / window.innerHeight).toFixed(3)) }
          : null,
        panelButtons: panelButtons.map(button),
        smallestPanelButton: panelButtons.length
          ? Math.min(...panelButtons.map((entry) => Math.min(entry.getBoundingClientRect().width, entry.getBoundingClientRect().height)))
          : null,
        own,
        rival
      };
    },
    { ownSelector: OWN, rivalSelector: RIVAL }
  );

/** Compacta una lectura de geometría para que quepa en un aviso de ~4 KB. */
function geometryRow(viewport: string, step: 'open' | 'scrolled' | 'rival', read: Awaited<ReturnType<typeof readGeometry>>, extra: Row): Row {
  const field = (side: { cards: { id: string; w: number; h: number; onScreen: boolean; hits: number; samples: number; attackOptions: number; blockOptions: number; role: string }[]; scroller: string | null; scrollTop: number; scrollRoom: number } | null) => {
    if (!side) return null;
    return {
      n: side.cards.length,
      ids: side.cards.map((card) => card.id),
      minSide: side.cards.length ? Math.min(...side.cards.map((card) => Math.min(card.w, card.h))) : null,
      hittable: side.cards.map((card) => (card.samples ? Number((card.hits / card.samples).toFixed(2)) : null)),
      onScreen: side.cards.map((card) => card.onScreen),
      attackOptions: side.cards.map((card) => card.attackOptions),
      blockOptions: side.cards.map((card) => card.blockOptions),
      roles: side.cards.map((card) => card.role),
      scroller: side.scroller,
      scrollTop: side.scrollTop,
      scrollRoom: side.scrollRoom
    };
  };
  return {
    viewport,
    step,
    waiting: read.waiting,
    phase: read.phase,
    viewer: read.viewer,
    actionsApplied: read.actionsApplied,
    overflow: read.horizontalOverflow,
    windowScrollY: read.windowScrollY,
    panelRatio: read.panel?.ratio ?? null,
    panelButtons: read.panelButtons.length,
    smallestPanelButton: read.smallestPanelButton === null ? null : Math.round(read.smallestPanelButton),
    sub44: read.panelButtons
      .filter((button) => Math.min(button.w, button.h) < 44)
      .map((button) => `${button.label}(${button.w}x${button.h})`),
    own: field(read.own),
    rival: field(read.rival),
    ...extra
  };
}

/* ------------------------------------------------------------------ */
/* Utilidades de medición                                              */
/* ------------------------------------------------------------------ */

/** Polling hasta el cambio visible efectivo; nunca una espera fija. */
async function until(page: Page, predicate: () => Promise<boolean>, timeout = 10_000) {
  const started = Date.now();
  for (;;) {
    if (await predicate()) return { ok: true, ms: Date.now() - started };
    if (Date.now() - started > timeout) return { ok: false, ms: Date.now() - started };
    await page.waitForTimeout(25);
  }
}

const actionsApplied = (page: Page) =>
  page.evaluate(() => Number(document.querySelector<HTMLElement>('.app')?.dataset.actionsApplied ?? -1));

const primaryLabel = (page: Page) =>
  page.evaluate(() => (document.querySelector<HTMLElement>('[data-decision-primary]')?.textContent ?? '').trim());

const cardPressed = (page: Page, id: string) =>
  page.evaluate((cardId) => document.querySelector<HTMLElement>(`[data-card-id="${cardId}"]`)?.getAttribute('aria-pressed') === 'true', id);

/** Qué hay realmente bajo un punto: lo que el dedo o el ratón encontrarían. */
const underPoint = (page: Page, point: { x: number; y: number }) =>
  page.evaluate(({ x, y }) => {
    const element = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!element) return { tag: 'none', inCard: false, cardId: null, label: '' };
    return {
      tag: `${element.tagName.toLowerCase()}.${element.className.toString().split(' ')[0]}`,
      inCard: Boolean(element.closest('[data-card-id]')),
      cardId: element.closest<HTMLElement>('[data-card-id]')?.dataset.cardId ?? null,
      label: (element.textContent ?? '').trim().slice(0, 40)
    };
  }, point);

/**
 * Desplaza el contenedor que de verdad se mueve para dejar la primera carta
 * válida a la vista, y espera a que el desplazamiento se estabilice. No toca el
 * estado del juego: sólo geometría.
 */
async function revealField(page: Page, side: 'player' | 'opponent') {
  const before = await page.evaluate((selector) => {
    const section = document.querySelector<HTMLElement>(selector);
    let node = section?.parentElement ?? null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
      node = node.parentElement;
    }
    const target =
      section?.querySelector<HTMLElement>('[data-card-id][data-attack-options]:not([data-attack-options="0"])') ??
      section?.querySelector<HTMLElement>('[data-card-id][data-block-options]:not([data-block-options="0"])') ??
      section?.querySelector<HTMLElement>('[data-card-id]');
    const snapshot = { scrollTop: node?.scrollTop ?? 0, windowScrollY: window.scrollY };
    target?.scrollIntoView({ block: 'center', inline: 'nearest' });
    return { ...snapshot, hasTarget: Boolean(target) };
  }, side === 'player' ? OWN : RIVAL);
  // El desplazamiento suave, si lo hay, se estabiliza; se espera a que deje de moverse.
  let last = Number.NaN;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const current = await page.evaluate((selector) => {
      const section = document.querySelector<HTMLElement>(selector);
      let node = section?.parentElement ?? null;
      while (node) {
        const style = getComputedStyle(node);
        if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
        node = node.parentElement;
      }
      return (node?.scrollTop ?? 0) + window.scrollY * 1000;
    }, side === 'player' ? OWN : RIVAL);
    if (current === last) break;
    last = current;
    await page.waitForTimeout(25);
  }
  const after = await page.evaluate((selector) => {
    const section = document.querySelector<HTMLElement>(selector);
    let node = section?.parentElement ?? null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
      node = node.parentElement;
    }
    return { scrollTop: node?.scrollTop ?? 0, windowScrollY: window.scrollY };
  }, side === 'player' ? OWN : RIVAL);
  return {
    hasTarget: before.hasTarget,
    scrolledBy: Math.round(after.scrollTop - before.scrollTop),
    windowScrolledBy: Math.round(after.windowScrollY - before.windowScrollY)
  };
}

/** Punto alcanzable del elemento, buscado en una rejilla, sin desplazar la página. */
const aimAt = (page: Page, selector: string) =>
  page.evaluate((target) => {
    const element = document.querySelector<HTMLElement>(target);
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    for (let column = 1; column <= 3; column += 1) {
      for (let row = 1; row <= 3; row += 1) {
        const x = rect.left + (rect.width * column) / 4;
        const y = rect.top + (rect.height * row) / 4;
        if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
        const top = document.elementFromPoint(x, y);
        if (top && (top === element || element.contains(top))) return { x: Math.round(x), y: Math.round(y) };
      }
    }
    return null;
  }, selector);

async function pressPrimary(page: Page) {
  const point = await aimAt(page, '[data-decision-primary]');
  if (!point) return { method: 'none' as const };
  await page.mouse.click(point.x, point.y);
  return { method: 'point' as const };
}

/* ------------------------------------------------------------------ */
/* Pruebas                                                            */
/* ------------------------------------------------------------------ */

test.describe.configure({ mode: 'default' });

for (const viewport of VIEWPORTS) {
  test(`atacantes · geometría y desplazamiento · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, SCENARIOS.attackers.id, SCENARIOS.attackers.waiting);

    // 1. Geometría en el estado de apertura. Nada se ha pulsado.
    const atOpen = await readGeometry(page);
    ROWS.push(geometryRow(viewport.slug, 'open', atOpen, { scenario: 'attackers', group: 'attackers-open' }));

    // 2. Desplazamiento controlado y geometría otra vez, sobre el mismo estado.
    const reveal = await revealField(page, 'player');
    const afterScroll = await readGeometry(page);
    ROWS.push(
      geometryRow(viewport.slug, 'scrolled', afterScroll, {
        scenario: 'attackers',
        group: 'attackers-scrolled',
        scrolledBy: reveal.scrolledBy,
        windowScrolledBy: reveal.windowScrolledBy,
        // Si el desplazamiento hubiera movido el juego, la comparación no valdría.
        stateDrift: afterScroll.actionsApplied !== atOpen.actionsApplied || afterScroll.waiting !== atOpen.waiting
      })
    );
    expect(afterScroll.waiting).toBe(SCENARIOS.attackers.waiting);
  });

  test(`atacantes · declaración con ratón · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, SCENARIOS.attackers.id, SCENARIOS.attackers.waiting);

    // Apuntar en frío: se mira qué hay bajo el centro de la primera criatura
    // válida, sin desplazar nada y sin pulsar a ciegas.
    const cold = await page.evaluate((selector) => {
      const section = document.querySelector<HTMLElement>(selector);
      const card = section?.querySelector<HTMLElement>('[data-card-id][data-attack-options]:not([data-attack-options="0"])');
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const element = document.elementFromPoint(x, y) as HTMLElement | null;
      return {
        id: card.dataset.cardId ?? '',
        point: { x, y },
        insideCard: Boolean(element && (element === card || card.contains(element))),
        under: element ? `${element.tagName.toLowerCase()}.${element.className.toString().split(' ')[0]}` : 'none'
      };
    }, OWN);

    // Desplazar antes de cualquier acción, como haría alguien que no ve la criatura.
    const reveal = await revealField(page, 'player');
    const geometry = await readGeometry(page);
    const target = geometry.own?.cards.find((card) => card.attackOptions > 0);
    const point = target?.point ?? null;

    let selected: { ok: boolean; ms: number } | null = null;
    let pressed = false;
    let underTarget: Row | null = null;
    if (target && point) {
      underTarget = await underPoint(page, point);
      await page.mouse.click(point.x, point.y);
      selected = await until(page, async () => (await cardPressed(page, target.id)) || /confirmar ataque/i.test(await primaryLabel(page)));
      pressed = await cardPressed(page, target.id);
    }

    const label = await primaryLabel(page);
    const before = await actionsApplied(page);
    let confirmed = false;
    let confirmMs: number | null = null;
    if (/confirmar ataque/i.test(label)) {
      await pressPrimary(page);
      const advanced = await until(page, async () => (await actionsApplied(page)) > before, 15_000);
      confirmed = advanced.ok;
      confirmMs = advanced.ms;
    }

    ROWS.push({
      scenario: 'attackers',
      viewport: viewport.slug,
      step: 'action',
      group: 'attackers-action',
      modality: 'mouse',
      cold: cold ? { insideCard: cold.insideCard, under: cold.under } : null,
      scrolledBy: reveal.scrolledBy,
      windowScrolledBy: reveal.windowScrolledBy,
      hittable: target && target.samples ? Number((target.hits / target.samples).toFixed(2)) : null,
      underTarget,
      selected: selected?.ok ?? false,
      selectedMs: selected?.ms ?? null,
      pressed,
      primary: label.slice(0, 40),
      confirmed,
      confirmMs,
      actionsApplied: await actionsApplied(page),
      // Las dos pulsaciones que declara el panel: criatura + confirmar.
      taps: confirmed ? 2 : null
    });
  });

  test(`bloqueadoras · geometría y desplazamiento · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, SCENARIOS.blockers.id, SCENARIOS.blockers.waiting);

    const atOpen = await readGeometry(page);
    ROWS.push(geometryRow(viewport.slug, 'open', atOpen, { scenario: 'blockers', group: 'blockers-open' }));

    const reveal = await revealField(page, 'player');
    const afterScroll = await readGeometry(page);
    ROWS.push(
      geometryRow(viewport.slug, 'scrolled', afterScroll, {
        scenario: 'blockers',
        group: 'blockers-scrolled',
        scrolledBy: reveal.scrolledBy,
        windowScrolledBy: reveal.windowScrolledBy,
        // ¿Bloqueadora y atacante caben a la vez en pantalla? Es la pregunta que
        // decide si emparejar dos cartas es posible sin memoria ni scroll.
        bothOnScreen:
          Boolean(afterScroll.own?.cards.some((card) => card.onScreen)) &&
          Boolean(afterScroll.rival?.cards.some((card) => card.onScreen)),
        stateDrift: afterScroll.actionsApplied !== atOpen.actionsApplied || afterScroll.waiting !== atOpen.waiting
      })
    );
    // Y ahora se revela el campo rival: cuánto cuesta llegar al otro lado del par
    // y si la bloqueadora sigue alcanzable cuando el atacante ya se ve.
    const rivalReveal = await revealField(page, 'opponent');
    const afterRival = await readGeometry(page);
    ROWS.push(
      geometryRow(viewport.slug, 'rival', afterRival, {
        scenario: 'blockers',
        group: 'blockers-rival',
        scrolledBy: rivalReveal.scrolledBy,
        windowScrolledBy: rivalReveal.windowScrolledBy,
        bothOnScreen:
          Boolean(afterRival.own?.cards.some((card) => card.onScreen)) &&
          Boolean(afterRival.rival?.cards.some((card) => card.onScreen)),
        stateDrift: afterRival.actionsApplied !== atOpen.actionsApplied || afterRival.waiting !== atOpen.waiting
      })
    );
    expect(afterScroll.waiting).toBe(SCENARIOS.blockers.waiting);
    expect(afterRival.waiting).toBe(SCENARIOS.blockers.waiting);
  });

  test(`bloqueadoras · declaración con ratón · ${viewport.slug}`, async ({ page }) => {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await open(page, SCENARIOS.blockers.id, SCENARIOS.blockers.waiting);

    const cold = await page.evaluate((selector) => {
      const section = document.querySelector<HTMLElement>(selector);
      const card = section?.querySelector<HTMLElement>('[data-card-id][data-block-options]:not([data-block-options="0"])');
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      const x = Math.round(rect.left + rect.width / 2);
      const y = Math.round(rect.top + rect.height / 2);
      const element = document.elementFromPoint(x, y) as HTMLElement | null;
      return {
        insideCard: Boolean(element && (element === card || card.contains(element))),
        under: element ? `${element.tagName.toLowerCase()}.${element.className.toString().split(' ')[0]}` : 'none'
      };
    }, OWN);

    const reveal = await revealField(page, 'player');
    const afterOwn = await readGeometry(page);
    const blocker = afterOwn.own?.cards.find((card) => card.blockOptions > 0);

    let pressed = false;
    if (blocker?.point) {
      await page.mouse.click(blocker.point.x, blocker.point.y);
      await until(page, async () => (await cardPressed(page, blocker.id)) || /confirmar|asign/i.test(await primaryLabel(page)));
      pressed = await cardPressed(page, blocker.id);
    }

    // El par se completa en el otro lado de la mesa: se revela el campo rival,
    // que es lo que haría una persona, y se comprueba si la bloqueadora sigue
    // alcanzable cuando el atacante ya se ve.
    const rivalReveal = await revealField(page, 'opponent');
    const afterRival = await readGeometry(page);
    const attacker = afterRival.rival?.cards.find((card) => card.role === 'Atacando');
    const blockerStillReachable = afterRival.own?.cards.find((card) => card.id === blocker?.id)?.point ?? null;

    let assigned: { ok: boolean; ms: number } | null = null;
    if (attacker?.point) {
      await page.mouse.click(attacker.point.x, attacker.point.y);
      assigned = await until(page, async () => (await cardPressed(page, attacker.id)) || /confirmar/i.test(await primaryLabel(page)));
    }

    const label = await primaryLabel(page);
    const before = await actionsApplied(page);
    let confirmed = false;
    let confirmMs: number | null = null;
    if (/confirmar/i.test(label)) {
      await pressPrimary(page);
      const advanced = await until(page, async () => (await actionsApplied(page)) > before, 15_000);
      confirmed = advanced.ok;
      confirmMs = advanced.ms;
    }

    ROWS.push({
      scenario: 'blockers',
      viewport: viewport.slug,
      step: 'action',
      group: 'blockers-action',
      modality: 'mouse',
      cold: cold ? { insideCard: cold.insideCard, under: cold.under } : null,
      scrolledBy: reveal.scrolledBy,
      windowScrolledBy: reveal.windowScrolledBy,
      rivalScrolledBy: rivalReveal.scrolledBy,
      blockerHittable: blocker && blocker.samples ? Number((blocker.hits / blocker.samples).toFixed(2)) : null,
      blockerStillReachable: Boolean(blockerStillReachable),
      attackerHittable: attacker && attacker.samples ? Number((attacker.hits / attacker.samples).toFixed(2)) : null,
      attackerOnScreen: attacker?.onScreen ?? null,
      bothOnScreen:
        Boolean(afterRival.own?.cards.some((card) => card.onScreen)) &&
        Boolean(afterRival.rival?.cards.some((card) => card.onScreen)),
      pressed,
      attackerSelected: assigned?.ok ?? false,
      primary: label.slice(0, 40),
      confirmed,
      confirmMs,
      actionsApplied: await actionsApplied(page)
    });
  });
}

test('atacantes · teclado · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, SCENARIOS.attackers.id, SCENARIOS.attackers.waiting);
  const geometry = await readGeometry(page);
  const target = geometry.own?.cards.find((card) => card.attackOptions > 0);

  let tabs = 0;
  let focusedInsideField = false;
  for (; tabs < 60; tabs += 1) {
    await page.keyboard.press('Tab');
    focusedInsideField = await page.evaluate((selector) => Boolean(document.activeElement?.closest(selector)), OWN);
    if (focusedInsideField) break;
  }

  const scrollAfterFocus = await page.evaluate((selector) => {
    const section = document.querySelector<HTMLElement>(selector);
    let node = section?.parentElement ?? null;
    while (node) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) break;
      node = node.parentElement;
    }
    return { scrollTop: node?.scrollTop ?? 0, windowScrollY: window.scrollY };
  }, OWN);

  let selected: { ok: boolean; ms: number } | null = null;
  if (focusedInsideField && target) {
    await page.keyboard.press('Enter');
    selected = await until(page, async () => (await cardPressed(page, target.id)) || /confirmar ataque/i.test(await primaryLabel(page)));
  }

  ROWS.push({
    scenario: 'attackers',
    viewport: '390x844',
    step: 'action',
    group: 'modalities',
    modality: 'keyboard',
    tabsToField: focusedInsideField ? tabs + 1 : null,
    focusedInsideField,
    // La tabulación puede desplazar el contenedor: se registra, no se supone.
    focusScrollTop: scrollAfterFocus.scrollTop,
    focusWindowScrollY: scrollAfterFocus.windowScrollY,
    selected: selected?.ok ?? false,
    selectedMs: selected?.ms ?? null,
    primary: (await primaryLabel(page)).slice(0, 40)
  });
});

test.describe('atacantes · táctil', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } as never });

  test('atacantes · táctil frío y caliente · 390x844', async ({ page }) => {
    await open(page, SCENARIOS.attackers.id, SCENARIOS.attackers.waiting);
    const geometry = await readGeometry(page);
    const target = geometry.own?.cards.find((card) => card.attackOptions > 0);
    const coldPoint = await page.evaluate((selector) => {
      const section = document.querySelector<HTMLElement>(selector);
      const card = section?.querySelector<HTMLElement>('[data-card-id][data-attack-options]:not([data-attack-options="0"])');
      if (!card) return null;
      const rect = card.getBoundingClientRect();
      return { x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.top + rect.height / 2) };
    }, OWN);
    const coldUnder = coldPoint ? await underPoint(page, coldPoint) : null;

    // Frío: se toca el centro dibujado de la criatura, sin desplazar antes.
    let coldDeclared = false;
    if (coldPoint && coldUnder?.inCard) {
      await page.touchscreen.tap(coldPoint.x, coldPoint.y);
      const done = await until(page, async () => (await cardPressed(page, target?.id ?? '')) || /confirmar ataque/i.test(await primaryLabel(page)), 3_000);
      coldDeclared = done.ok;
    }

    // Caliente: el mismo dedo, después de desplazar el campo.
    const reveal = await revealField(page, 'player');
    const warm = await readGeometry(page);
    const warmCard = warm.own?.cards.find((card) => card.attackOptions > 0);
    let warmDeclared = false;
    let warmMs: number | null = null;
    if (warmCard?.point) {
      await page.touchscreen.tap(warmCard.point.x, warmCard.point.y);
      const done = await until(page, async () => (await cardPressed(page, warmCard.id)) || /confirmar ataque/i.test(await primaryLabel(page)), 3_000);
      warmDeclared = done.ok;
      warmMs = done.ms;
    }

    ROWS.push({
      scenario: 'attackers',
      viewport: '390x844',
      step: 'action',
      group: 'modalities',
      modality: 'touch',
      hittableAtOpen: target && target.samples ? Number((target.hits / target.samples).toFixed(2)) : null,
      coldUnder,
      coldDeclared,
      scrolledBy: reveal.scrolledBy,
      windowScrolledBy: reveal.windowScrolledBy,
      warmHittable: warmCard && warmCard.samples ? Number((warmCard.hits / warmCard.samples).toFixed(2)) : null,
      warmDeclared,
      warmMs
    });
  });
});

test('auto-desplazamiento de locator.click() · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, SCENARIOS.attackers.id, SCENARIOS.attackers.waiting);
  const driver = createBoardDriver(page);
  const before = await readGeometry(page);
  // `locator.click()` comprueba que el elemento es accionable y, si no lo es,
  // lo desplaza hasta que lo sea. Esta prueba documenta ese efecto: es la razón
  // por la que la primera versión declaraba ataques con la carta tapada.
  await driver.battlefield.locator('[data-card-id][data-attack-options]:not([data-attack-options="0"])').first().click({ timeout: 5_000 });
  const after = await readGeometry(page);
  ROWS.push({
    scenario: 'attackers',
    viewport: '390x844',
    step: 'action',
    group: 'modalities',
    modality: 'locator-click',
    hittableBefore: before.own?.cards[0] && before.own.cards[0].samples ? Number((before.own.cards[0].hits / before.own.cards[0].samples).toFixed(2)) : null,
    scrollTopBefore: before.own?.scrollTop ?? null,
    scrollTopAfter: after.own?.scrollTop ?? null,
    autoScrolledBy: (after.own?.scrollTop ?? 0) - (before.own?.scrollTop ?? 0),
    hittableAfter: after.own?.cards[0] && after.own.cards[0].samples ? Number((after.own.cards[0].hits / after.own.cards[0].samples).toFixed(2)) : null,
    primary: (await primaryLabel(page)).slice(0, 40)
  });
});

test('bloqueadoras · autoridad por asiento · 390x844', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, SCENARIOS.blockers.id, SCENARIOS.blockers.waiting);
  const driver = createBoardDriver(page);
  const before = await readGeometry(page);
  // Lo único que se puede afirmar desde aquí: si el traspaso está disponible
  // durante esta ventana. La vista del asiento que no declara exige un fixture
  // proyectado (D2) y NO se declara medida.
  const handoffControl = await page.locator('.handoff').count();
  const settle = await driver.settleSeat().then((outcome) => outcome).catch(() => 'error');
  const after = await readGeometry(page);
  ROWS.push({
    scenario: 'blockers',
    viewport: '390x844',
    step: 'action',
    group: 'modalities',
    modality: 'authority',
    waitingBefore: before.waiting,
    viewerBefore: before.viewer,
    activePlayer: before.activePlayer,
    priorityPlayer: before.priorityPlayer,
    handoffControl,
    settleOutcome: settle,
    viewerAfter: after.viewer,
    handoffAvailable: after.viewer !== before.viewer,
    otherSeatViewMeasured: false,
    note: 'sin fixture proyectado (D2); sólo se mide la disponibilidad del traspaso'
  });
});

test.afterAll(() => {
  // Anotaciones: ~4 KB por aviso y diez por paso. Ocho avisos pequeños caben enteros.
  const sha = process.env.MESA_EVIDENCE_SHA ?? process.env.GITHUB_SHA ?? 'local';
  const sorted = (rows: Row[]) => [...rows].sort((a, b) => String(a.viewport).localeCompare(String(b.viewport)));
  const group = (name: string) => sorted(ROWS.filter((row) => row.group === name));
  notice('attackers-open', { sha, rows: group('attackers-open') });
  notice('attackers-scrolled', { sha, rows: group('attackers-scrolled') });
  notice('attackers-action', { sha, rows: group('attackers-action') });
  notice('blockers-open', { sha, rows: group('blockers-open') });
  notice('blockers-scrolled', { sha, rows: group('blockers-scrolled') });
  notice('blockers-rival', { sha, rows: group('blockers-rival') });
  notice('blockers-action', { sha, rows: group('blockers-action') });
  notice('modalities', { sha, rows: group('modalities') });

  const openRows = ROWS.filter((row) => row.step === 'open');
  const ownHittable = (row: Row) => ((row.own as { hittable: (number | null)[] } | null)?.hittable ?? []);
  const measured = ROWS.map((row) => Number(row.smallestPanelButton)).filter((value) => Number.isFinite(value) && value > 0);
  notice('totals', {
    sha,
    rows: ROWS.length,
    openRows: openRows.length,
    // Ninguna carta del campo propio alcanzable al abrir (muestras medidas).
    zeroHittableAtOpen: openRows.filter((row) => {
      const values = ownHittable(row);
      return values.length > 0 && values.every((value) => value === 0);
    }).length,
    // Sin ninguna muestra dentro del viewport: las cartas quedan fuera de pantalla.
    offScreenAtOpen: openRows.filter((row) => {
      const values = ownHittable(row);
      return values.length > 0 && values.every((value) => value === null);
    }).length,
    revealedByScroller: ROWS.filter((row) => row.step === 'scrolled' && Number(row.scrolledBy) > 0).length,
    stateDrift: ROWS.filter((row) => row.stateDrift === true).length,
    smallestPanelButton: measured.length ? Math.min(...measured) : null,
    maxPanelRatio: Math.max(0, ...ROWS.map((row) => Number(row.panelRatio) || 0)),
    maxOverflow: Math.max(0, ...ROWS.map((row) => Number(row.overflow) || 0)),
    mouseConfirmed: ROWS.filter((row) => row.modality === 'mouse' && row.confirmed === true).length,
    mouseRows: ROWS.filter((row) => row.modality === 'mouse').length,
    coldTapDeclared: ROWS.filter((row) => row.modality === 'touch').map((row) => row.coldDeclared),
    warmTapDeclared: ROWS.filter((row) => row.modality === 'touch').map((row) => row.warmDeclared),
    keyboard: ROWS.filter((row) => row.modality === 'keyboard').map((row) => ({ tabs: row.tabsToField, selected: row.selected })),
    locatorAutoScroll: ROWS.filter((row) => row.modality === 'locator-click').map((row) => row.autoScrolledBy)
  });
});
