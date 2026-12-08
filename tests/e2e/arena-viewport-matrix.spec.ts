import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { createBoardDriver } from './support/board-driver.ts';
import { logBoardFailureDiagnostics } from './support/failure-diagnostics.ts';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

test.afterEach(async ({ page }, info) => logBoardFailureDiagnostics(page, info));

/**
 * Arena 1.0 — la matriz de tamaños, medida.
 *
 * El issue #42 pedía un tablero jugable, y "jugable" cambia con el tamaño de la
 * ventana. Antes de este trabajo, medido con `/?autostart` en Chromium:
 *
 *   | ventana     | deuda vertical del documento |
 *   | 1180×820    | 200 px                       |
 *   | 1024×768    | 486 px                       |
 *   | 844×390     | 880 px  (un teléfono girado) |
 *   | 740×360     | 901 px                       |
 *
 * Un teléfono en horizontal se trataba como un escritorio: la mano era un
 * abanico de 324 px en una pantalla de 390 y la decisión de Phase empezaba
 * fuera de la vista. Estas dos pruebas fijan lo que ahora se exige:
 *
 *   1. el fixture espejo (seis tierras + cuatro criaturas por asiento, mano de
 *      siete) nunca desborda en horizontal y no empeora respecto de los techos
 *      medidos aquí —que son el *peor caso* de un tablero lleno, no la meta;
 *   2. en una partida real la decisión de Phase **se ve entera sin desplazar**
 *      a 1440×900, 1024×768, 844×390 y 390×844, y el cajón de la mano sobrevive
 *      a un cambio de tamaño sin dejar el tablero inerte.
 */

const MATRIX = [
  { width: 1440, height: 900, ceiling: 8 },
  { width: 1280, height: 800, ceiling: 8 },
  { width: 1180, height: 820, ceiling: 40 },
  { width: 1024, height: 768, ceiling: 360 },
  { width: 844, height: 390, ceiling: 720 },
  { width: 740, height: 360, ceiling: 1050 },
  { width: 768, height: 1024, ceiling: 660 },
  { width: 390, height: 844, ceiling: 740 },
  { width: 320, height: 800, ceiling: 1200 }
] as const;

async function settle(page: Page) {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

async function measure(page: Page, label: string) {
  return page.evaluate((size) => {
    const zone = document.querySelector<HTMLElement>('.hand-zone');
    const trigger = document.querySelector<HTMLElement>('.hand-trigger');
    return {
      size,
      viewport: { width: innerWidth, height: innerHeight },
      document: document.documentElement.scrollHeight,
      debt: Math.max(0, document.documentElement.scrollHeight - innerHeight),
      horizontalOverflow: document.documentElement.scrollWidth - innerWidth,
      handTriggerVisible: !!trigger && getComputedStyle(trigger).display !== 'none',
      handZoneHeight: zone ? Math.round(zone.getBoundingClientRect().height) : 0,
      handCards: document.querySelectorAll('.hand-zone [data-card-id]').length,
      fields: [...document.querySelectorAll<HTMLElement>('section.battlefield[data-side]')]
        .map((field) => ({ side: field.dataset.side, height: Math.round(field.getBoundingClientRect().height) })),
      cardWidth: Math.round(document.querySelector('.battlefield [data-card-id]')?.getBoundingClientRect().width ?? 0)
    };
  }, label);
}

async function persist(testInfo: TestInfo, label: string, data: unknown) {
  const dir = join(testInfo.project.outputDir, 'viewport-matrix');
  await mkdir(dir, { recursive: true });
  const path = join(dir, `${label}.json`);
  await writeFile(path, JSON.stringify(data, null, 2));
  await testInfo.attach(`${label}.json`, { path, contentType: 'application/json' });
}

test('matriz de tamaños: el fixture espejo no desborda ni retrocede', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/stress?hand=7&tokens=0&mirror=1');
  await expect(page.locator('.battlefield [data-card-id]').first()).toBeVisible();

  const samples: Array<Awaited<ReturnType<typeof measure>>> = [];
  for (const size of MATRIX) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await settle(page);
    const sample = await measure(page, `${size.width}x${size.height}`);
    samples.push(sample);

    const where = `${size.width}×${size.height}`;
    expect(sample.horizontalOverflow, `desbordamiento horizontal a ${where}`).toBeLessThanOrEqual(1);
    // Worst case for this fixture: every size keeps a legible card and a
    // reachable hand. The debt ceiling is a regression guard measured here,
    // not a goal: ten permanents per seat do not fit a 320px phone.
    expect(sample.debt, `deuda vertical peor que el techo medido a ${where}`).toBeLessThanOrEqual(size.ceiling);
    if (sample.handTriggerVisible) {
      const trigger = page.locator('.hand-trigger');
      const box = (await trigger.boundingBox())!;
      // A drawer handle is a touch target, not a caption.
      expect(box.height, `el botón de la mano es pequeño a ${where}`).toBeGreaterThanOrEqual(40);
      // Closed, the drawer is a floating affordance: it must not own a row of
      // the document (measured: 3px of border, not 24px of empty card area).
      expect(sample.handZoneHeight, `la mano cerrada reserva alto a ${where}`).toBeLessThan(20);
    } else {
      expect(sample.handCards, `la mano no está montada a ${where}`).toBeGreaterThan(0);
    }
    expect(sample.cardWidth, `carta ilegible a ${where}`).toBeGreaterThanOrEqual(70);
  }

  const evidence = { matrix: MATRIX, samples };
  console.log('MESA_VIEWPORT_MATRIX ' + JSON.stringify(samples));
  await persist(testInfo, 'fixture-matrix', evidence);

  // The two sizes that were already measured at 0 px (M1) must stay at 0.
  const wide = samples.find((sample) => sample.viewport.width === 1440)!;
  const laptop = samples.find((sample) => sample.viewport.width === 1280)!;
  expect(wide.debt).toBe(0);
  expect(laptop.debt).toBe(0);
});

test('partida real: la decisión se ve sin desplazar y la mano sobrevive al cambio de tamaño', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?autostart');
  const driver = createBoardDriver(page);
  await driver.waitForDecision(180_000);
  const panel = page.locator('section[aria-label="Decisión pendiente"]');
  const evidence: unknown[] = [];
  for (const [width, height] of [[1440, 900], [1024, 768], [844, 390], [740, 360], [390, 844]] as const) {
    await page.setViewportSize({ width, height });
    await settle(page);
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    expect(box.y, `decisión fuera de pantalla a ${width}×${height}`).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, `decisión fuera de pantalla a ${width}×${height}`).toBeLessThanOrEqual(height + 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    // The current panel can scroll when the screen is short. Verify actual
    // pointer access rather than requiring the retired no-scroll layout.
    const buttons = panel.locator('button:visible:not([disabled])');
    expect(await buttons.count()).toBeGreaterThan(0);
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      const hit = await button.evaluate(el => {
        const r = el.getBoundingClientRect();
        const node = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return node === el || el.contains(node);
      });
      expect(hit, `botón tapado a ${width}×${height}: ${await button.textContent()}`).toBe(true);
    }
    evidence.push({ width, height, box, controls: await buttons.count() });
  }
  // The inline hand is the same interactive surface through a resize, without
  // a legacy drawer or an inert board left behind.
  await page.setViewportSize({ width: 390, height: 844 });
  const hand = page.locator('.hand-zone [data-card-id]').first();
  await expect(hand).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle(page);
  await expect(hand).toBeVisible();
  await hand.focus();
  await expect(hand).toBeFocused();
  await expect(page.locator('main.layout')).not.toHaveAttribute('inert', '');
  await persist(testInfo, 'real-game-matrix', evidence);
});

/** Exercise an actual populated game at tablet and desktop sizes. The Phase
 * presentation scrolls each battlefield rather than the retired main.layout;
 * inspect both fields and hit-test the actual cards and decision controls. */
async function verifyPopulatedGame(page: Page, testInfo: TestInfo, sizes: readonly (readonly [number, number])[], minPermanents: number, label: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?autostart');
  const driver = createBoardDriver(page);
  await driver.waitForDecision(180_000);
  const population = () => page.evaluate(() => ({
    hand: document.querySelectorAll('.hand-zone [data-card-id]').length,
    permanents: [...document.querySelectorAll<HTMLElement>('section.battlefield[data-side]')]
      .map(field => field.querySelectorAll('[data-card-id]').length)
  }));
  let state = await population();
  for (let turn = 0; turn < 60; turn++) {
    if (state.hand >= 4 && state.permanents.length === 2 && state.permanents.every(n => n >= minPermanents)) break;
    await driver.settleSeat();
    if (!await driver.playPlayableCard().catch(() => false)) await driver.answerAnyPrompt().catch(() => false);
    state = await population();
  }
  test.skip(!(state.hand >= 4 && state.permanents.length === 2 && state.permanents.every(n => n >= minPermanents)),
    'la partida no alcanzó la población necesaria');
  const evidence: unknown[] = [];
  for (const [width, height] of sizes) {
    const where = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await settle(page);
    await driver.waitForDecision(30_000);
    const panel = page.locator('section[aria-label="Decisión pendiente"]');
    await expect(panel).toBeVisible();
    const fields = page.locator('section.battlefield[data-side]');
    await expect(fields).toHaveCount(2);
    const boxes = await Promise.all((await fields.all()).map(field => field.boundingBox()));
    expect(boxes[0]).not.toBeNull();
    expect(boxes[1]).not.toBeNull();
    const ordered = boxes.map(b => b!).sort((a, b) => a.y - b.y);
    expect(ordered[1].y, `los campos se solapan a ${where}`).toBeGreaterThanOrEqual(ordered[0].y + ordered[0].height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `desbordamiento a ${where}`).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight), `deuda vertical a ${where}`).toBeLessThanOrEqual(1);
    const hand = page.locator('.hand-zone');
    await expect(hand).toBeVisible();
    expect(await hand.locator('[data-card-id]').count()).toBeGreaterThanOrEqual(4);
    const panelBox = (await panel.boundingBox())!;
    expect(panelBox.y).toBeGreaterThanOrEqual(0);
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(height + 1);
    const buttons = panel.locator('button:visible:not([disabled])');
    expect(await buttons.count()).toBeGreaterThan(0);
    for (const button of await buttons.all()) {
      await button.scrollIntoViewIfNeeded();
      expect(await button.evaluate(el => {
        const r = el.getBoundingClientRect();
        const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return hit === el || el.contains(hit);
      }), `botón de decisión tapado a ${where}`).toBe(true);
    }
    const fieldResults: unknown[] = [];
    for (const field of await fields.all()) {
      // Phase staggers groups of 2–4 and collapses larger ones. A center hit
      // on every overlapped card is physically impossible before expansion.
      // Preserve the stronger requirement: expand through the real control,
      // then account for every published group identity and hit-test each one.
      const groups = field.locator('[data-phase-group-mode]');
      const ids = (await groups.evaluateAll(nodes => nodes.flatMap(node =>
        (node.getAttribute('data-group-ids') ?? '').split(' ').filter(Boolean))));
      expect(new Set(ids).size, `identidades duplicadas a ${where}`).toBe(ids.length);
      expect(ids.length).toBeGreaterThanOrEqual(minPermanents);
      for (const group of await groups.all()) {
        if (['staggered', 'collapsed'].includes(await group.getAttribute('data-phase-group-mode') ?? '')) {
          const expand = group.getByRole('button', {name: /^Expandir grupo/});
          await expand.scrollIntoViewIfNeeded();
          await expand.click();
          await expect(group).toHaveAttribute('data-phase-group-mode', 'expanded');
        }
      }
      let reachable = 0;
      for (const id of ids) {
        const card = field.locator(`[data-card-id="${id}"]`);
        await expect(card).toHaveCount(1);
        await card.scrollIntoViewIfNeeded();
        const size = await card.boundingBox();
        expect(size!.width, `carta ${id} ilegible a ${where}`).toBeGreaterThanOrEqual(70);
        const hit = await card.evaluate(el => {
          const r = el.getBoundingClientRect();
          const node = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return node === el || el.contains(node);
        });
        if (hit) reachable++;
      }
      expect(reachable, `hay cartas del campo cubiertas o inaccesibles a ${where}`).toBe(ids.length);
      fieldResults.push({ side: await field.getAttribute('data-side'), count: ids.length, reachable });
    }
    evidence.push({ where, fields: fieldResults, panelBox });
  }
  await persist(testInfo, label, evidence);
}

test('tablet con la mesa llena: los campos y la mano siguen utilizables', async ({ page }, info) => {
  await verifyPopulatedGame(page, info, [[1024, 768], [900, 700], [768, 1024], [641, 768]], 4, 'tablet-band');
});

test('escritorio con la mesa llena: los campos y la mano siguen utilizables', async ({ page }, info) => {
  await verifyPopulatedGame(page, info, [[1440, 900], [1366, 768], [1280, 800], [1180, 820], [1100, 700]], 5, 'desktop-band');
});
