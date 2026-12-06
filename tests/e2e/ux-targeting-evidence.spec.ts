import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createBoardDriver } from './support/board-driver';
import { checkpoint } from './support/e2e-checkpoint';
import { logBoardFailureDiagnostics } from './support/failure-diagnostics.ts';
import {
  actionTraceLines,
  installEngineWorkerTrace,
  readEngineWorkerTrace
} from './support/engine-worker-trace';

/**
 * UX-TARGETING 1.0 · evidencia medida, no declarada.
 *
 * Cada número de `metrics.json` sale de la ejecución de este archivo contra el
 * WASM E2E y los fixtures de `GameScenario`: no hay constantes escritas a mano.
 * Lo que se mide por escenario y viewport:
 *
 *   - `interactionsToAnnouncement` — clics realmente hechos hasta que Phase
 *     publica el anuncio de objetivos (mano, «Lanzar» y, si Phase lo pide, el
 *     pago manual publicado).
 *   - `announcementVisible` / `choices` / `skipVisible` — el anuncio existe, y
 *     cuántas alternativas publica la lista.
 *   - `minTapSidePx` — el lado menor del control tocable más pequeño del
 *     anuncio (objetivo táctil de 44 px, medido sobre el DOM).
 *   - `overflowPx` — desbordamiento horizontal real de la página.
 *   - `promptHeightRatio` — qué parte de la pantalla ocupa el anuncio (que
 *     nunca tape la mesa ni desplace el tablero).
 *   - `answerDispatched` — la elección se envía y `actions_applied` avanza: la
 *     captura documenta un flujo que el motor aceptó.
 *   - `axeSerious` — violaciones axe `critical`/`serious` del anuncio.
 *
 * `layer` distingue lo que viene del motor (`engine`) de un fixture de interfaz
 * (`lab`, la guarda de otro asiento, que el motor correcto no produce).
 */
const URL_BASE = process.env.MESA_EVIDENCE_URL ?? 'http://127.0.0.1:5173';
const HEAD_SHA = process.env.MESA_EVIDENCE_SHA ?? 'local';
const OUT = process.env.MESA_EVIDENCE_OUT
  ?? fileURLToPath(new URL('../../test-results/ux-targeting/', import.meta.url));
const EVIDENCE_DIR = OUT.endsWith('/') ? OUT : `${OUT}/`;

// Sequential, but not serial: a capture that fails must not skip the five
// scenarios after it. The report is worth exactly the scenarios it measured.
test.describe.configure({ mode: 'default' });

const VIEWPORTS = [
  { width: 320, height: 844, slug: '320x844' },
  { width: 375, height: 812, slug: '375x812' },
  { width: 768, height: 1024, slug: '768x1024' },
  { width: 1280, height: 720, slug: '1280x720' },
  { width: 1440, height: 900, slug: '1440x900' },
  { width: 844, height: 390, slug: '844x390' }
] as const;

interface ScenarioSpec {
  id: string;
  layer: 'engine' | 'lab';
  /** The card the capture casts, by Phase's own name. */
  card?: string;
  /** What the capture is supposed to show. */
  intent: string;
  /** Answer the announcement after the screenshot, by clicking this selector. */
  answer?: string;
}

/**
 * UX-TARGETING 1.0/1.1 · what the capture measures.
 *
 * `target-counter-spell` was **not** here in 1.0, and the reason turned out to be
 * the fixture, not the engine: with a single Bolt on the stack the cast admitted
 * exactly one legal assignment and Phase committed it in
 * `auto_select_targets_for_ability` without asking (CR 601.2c), so there was no
 * announcement to render. 1.1 gives every fixture at least two legal targets per
 * mandatory slot (enforced by `report_cast_target_window` in `e2e_scenarios.rs`)
 * and the three families — stack, graveyard, exile — are measured here with a
 * real Phase window. See `docs/UX-TARGETING-1.0.md` §9.1 and §12.
 */
const SCENARIOS: ScenarioSpec[] = [
  {
    id: 'target-cast',
    card: 'Lightning Bolt',
    layer: 'engine',
    intent: 'hechizo sobre objeto: campo de batalla y asientos resaltados, lista completa',
    answer: '[data-target-choice]'
  },
  {
    id: 'target-arc-trail',
    card: 'Arc Trail',
    layer: 'engine',
    intent: 'dos objetivos: progreso de ranura, primer objetivo elegido y lista restringida',
    answer: '[data-target-choice]'
  },
  {
    id: 'target-optional',
    card: 'Gold Rush',
    layer: 'engine',
    intent: 'objetivo opcional: «Sin objetivo» visible y separada de cancelar',
    answer: '[data-target-skip]'
  },
  {
    id: 'target-counter-spell',
    card: 'Counterspell',
    layer: 'engine',
    intent: 'pila: dos hechizos del rival son objetivos y la pila los marca',
    answer: '[data-target-choice]'
  },
  {
    id: 'target-graveyard',
    card: 'Raise Dead',
    layer: 'engine',
    intent: 'cementerio: el visor de zona marca las dos cartas objetivo',
    answer: '[data-zone-viewer="graveyard"] [data-targetable="true"]'
  },
  {
    id: 'target-exile',
    card: 'Pull from Eternity',
    layer: 'engine',
    intent: 'exilio: el visor de zona marca las dos cartas objetivo',
    answer: '[data-zone-viewer="exile"] [data-targetable="true"]'
  },
  {
    id: 'targetAway',
    layer: 'lab',
    intent: 'otro asiento: el anuncio no ofrece ningún control',
    answer: undefined
  }
];

interface Measurement {
  sha: string;
  scenario: string;
  layer: string;
  intent: string;
  viewport: string;
  announcementVisible: boolean;
  choices: number;
  skipVisible: boolean;
  minTapSidePx: number | null;
  overflowPx: number;
  promptHeightRatio: number | null;
  interactionsToAnnouncement: number;
  answerDispatched: boolean;
  /** The first candidate is what `elementFromPoint` really returns. */
  pointerReachable: boolean | null;
  axeSerious: number | null;
}

const MEASUREMENTS: Measurement[] = [];

const panel = (page: Page) => page.locator('section[aria-label="Decisión pendiente"]');
const prompt = (page: Page) => page.locator('[data-target-prompt]');
const appliedNumber = async (page: Page) => Number(await page.locator('.app').getAttribute('data-actions-applied'));

async function openScenario(page: Page, id: string) {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  await expect
    .poll(async () => {
      const waiting = await page.locator('.app').getAttribute('data-waiting');
      return waiting && waiting !== 'none' ? waiting : null;
    }, { timeout: 30_000 })
    .not.toBeNull();
}

/**
 * The user's own path to the announcement. Returns the number of interactions
 * actually performed — every one of them is a click on a control Phase
 * published.
 */
async function reachAnnouncement(page: Page, spec: ScenarioSpec): Promise<number> {
  const scenario = spec.id;
  if (scenario === 'targetAway') {
    await page.goto('/ux?scene=targetAway');
    await expect(page.locator('[data-target-other-seat]')).toBeVisible();
    return 0;
  }
  const driver = createBoardDriver(page);
  // Phase may start on the seat that has to act; the hot-seat boundary is a real
  // dialog and the player confirms it before the surface becomes usable.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await driver.settleSeat();
    if (!(await page.locator('.handoff').isVisible().catch(() => false))) break;
  }
  checkpoint('evidence: elegir carta de la mano');
  // Phase's inline hand has a contextual action next to the selected card.
  // Exercise the real pointer path; a DOM click would hide hit-test failures.
  const card = driver.hand.locator('[data-card-id]').first();
  await driver.clickCard(card);
  let interactions = 1;
  const quick = page.getByRole('group', { name: `Acciones rápidas de ${spec.card}` })
    .getByRole('button', { name: 'Lanzar', exact: true });
  const panelCast = spec.card
    ? panel(page).locator('button').filter({ hasText: new RegExp(`^Lanzar ${spec.card}`) }).first()
    : panel(page).locator('button').filter({ hasText: /^Lanzar / }).first();
  let cast = quick;
  if (!(await quick.isVisible())) {
    checkpoint('evidence: abrir acciones legales');
    const tiers = panel(page).locator('details[data-decision-tiers]');
    if (!(await tiers.evaluate((element: HTMLDetailsElement) => element.open))) {
      await tiers.locator('summary').click();
      interactions += 1;
    }
    cast = panelCast;
  }
  await expect(cast).toBeVisible({ timeout: 15_000 });
  // The app's own settle gate: no dispatch in flight and no preference sync
  // pending, which is when a captured action is still Phase's current one.
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-busy', 'false');
  await expect(app).toHaveAttribute('data-priority-sync-pending', 'false');
  await cast.click({ timeout: 8_000 }).catch(() => {});
  interactions += 1;
  checkpoint('evidence: esperar el anuncio');

  let polls = 0;
  try {
    await expect
    .poll(async () => {
      polls += 1;
      if (await prompt(page).count()) return 'prompt';
      if (await page.locator('.app[data-busy="true"]').count()) return 'busy';
      const waiting = await panel(page).getAttribute('data-waiting');
      // Phase may ask for the payment first; it is a published action, so the
      // user presses it and it counts as a real interaction.
      if (waiting && ['ManaPayment', 'ManaAbilityManaPayment', 'ManaSourceSelection'].includes(waiting)) {
        const primary = page.locator('[data-decision-primary]');
        if (await primary.count()) {
          await primary.first().click({ timeout: 2_000 }).catch(() => {});
          interactions += 1;
        }
        return 'paying';
      }
      // Nothing moved: the press did not land. A person presses the same control
      // again, but not on every poll — a bounded retry, not a click storm.
      if (polls % 20 === 0) await cast.click({ timeout: 2_000 }).catch(() => {});
      return 'waiting';
    }, { timeout: 45_000 })
    .toBe('prompt');
  } catch (error) {
    const waiting = await panel(page).getAttribute('data-waiting');
    const buttons = await panel(page).locator('button').count();
    checkpoint(`evidence: sin anuncio, ventana=${waiting ?? '?'} botones=${buttons}`);
    // Paired: which action Mesa sent and what Phase answered to that same id.
    for (const line of actionTraceLines(await readEngineWorkerTrace(page))) {
      checkpoint(`evidence: ${line}`);
    }
    throw error;
  }

  if (scenario === 'target-arc-trail') {
    // First slot answered by a real click, so the capture documents the second
    // slot: progress, the chosen list and the narrowed candidate set.
    const rival = prompt(page).locator('[data-target-choice]').filter({ hasText: 'Jugador 2' }).first();
    const before = await appliedNumber(page);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(page.locator('.app')).toHaveAttribute('data-priority-sync-pending', 'false');
      await rival.click().catch(() => {});
      if (await expect.poll(() => appliedNumber(page), { timeout: 6_000 }).toBeGreaterThan(before).then(() => true).catch(() => false)) break;
    }
    interactions += 1;
    await expect(prompt(page)).toHaveAttribute('data-target-slot', '2/2');
  }
  await expect(prompt(page)).toBeVisible();
  return interactions;
}

async function measure(page: Page, spec: ScenarioSpec, viewport: string): Promise<Measurement> {
  const announcementVisible = (await prompt(page).count()) > 0;
  const otherSeatVisible = (await page.locator('[data-target-other-seat]').count()) > 0;
  const choices = await prompt(page).locator('[data-target-choice]').count();
  const skipVisible = (await prompt(page).locator('[data-target-skip]').count()) > 0;

  const scope = spec.layer === 'lab' ? '[data-target-other-seat]' : '[data-target-prompt]';
  const sides = await page.evaluate((selector) => {
    const buttons = Array.from(document.querySelectorAll<HTMLElement>(`${selector} button, ${selector} [data-target-choice]`));
    const all = Array.from(new Set(buttons));
    return all
      .filter((button) => button.checkVisibility())
      .map((button) => {
        const box = button.getBoundingClientRect();
        return Math.min(box.width, box.height);
      });
  }, scope);
  const minTapSidePx = spec.layer === 'lab' ? null : (sides.length ? Math.min(...sides) : null);

  const overflowPx = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const promptHeightRatio = spec.layer === 'lab'
    ? null
    : await page.evaluate(() => {
        const node = document.querySelector('[data-target-prompt]');
        if (!node) return null;
        return Math.round((node.getBoundingClientRect().height / window.innerHeight) * 1000) / 1000;
      });

  await page.screenshot({ path: `${EVIDENCE_DIR}${spec.id}-${viewport}.png`, fullPage: false });

  // Hit-test the first candidate the way a finger would: is the control that
  // receives the pointer the control that was drawn? Recorded, not assumed.
  const pointerReachable = spec.layer === 'lab'
    ? null
    : await page.evaluate(() => {
        const button = document.querySelector<HTMLElement>('[data-target-choice]');
        if (!button) return null;
        const rect = button.getBoundingClientRect();
        const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        return hit === button || button.contains(hit);
      });

  // The target banner must not cover the settings popup: the player can
  // change appearance and close it without losing the pending target window.
  if (spec.id === 'target-arc-trail' && viewport === '1440x900') {
    await page.locator('.game-menu > summary').click();
    await page.getByRole('button', { name: 'Ajustes', exact: true }).first().click();
    const settings = page.getByRole('group', { name: 'Ajustes de apariencia' });
    await expect(settings).toBeVisible();
    await settings.getByRole('button', { name: 'Cerrar' }).click({ timeout: 5_000 });
    await expect(settings).toBeHidden();
    await expect(prompt(page)).toBeVisible();
  }

  // The audit runs HERE, while the announcement is on screen: answering first
  // would remove the surface the evidence claims to audit.
  let axeSerious: number | null = null;
  if (viewport === '1440x900') {
    const target = spec.layer === 'lab' ? '[data-target-other-seat]' : '[data-target-prompt]';
    const axe = await new AxeBuilder({ page }).include(target).analyze();
    axeSerious = axe.violations.filter((violation) =>
      ['critical', 'serious'].includes(violation.impact ?? '')
    ).length;
    if (axeSerious) {
      checkpoint(`evidence ${spec.id} axe: ${axe.violations.map((v) => v.id).slice(0, 6).join(',')}`);
    }
  }

  let answerDispatched = false;
  if (spec.id === 'target-graveyard' || spec.id === 'target-exile') {
    const zone = spec.id === 'target-graveyard' ? 'graveyard' : 'exile';
    const pile = page.locator(`.player-bar[data-player-id="0"] [data-zone-pile="${zone}"]`);
    // On a narrow board the target panel may cover the seat. The real peek
    // control temporarily clears it before opening the native zone dialog.
    const zoneSummary = page.locator('.player-bar[data-player-id="0"] .seat-zones summary');
    const directlyReachable = await zoneSummary.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit === node || node.contains(hit);
    });
    if (!directlyReachable) await page.locator('[data-peek-toggle]').click();
    await zoneSummary.click();
    const pileReachable = await pile.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return hit === node || node.contains(hit);
    });
    if (!pileReachable && await page.locator('[data-peek-toggle]').getAttribute('aria-pressed') !== 'true') {
      await page.locator('[data-peek-toggle]').click();
    }
    await pile.click({ timeout: 8000 });
    await expect(page.locator(`[data-zone-viewer="${zone}"]`)).toBeVisible();
    await page.screenshot({ path: `${EVIDENCE_DIR}${spec.id}-${viewport}-zone.png`, fullPage: false });
  }
  if (spec.answer) {
    const before = await appliedNumber(page);
    for (let attempt = 0; attempt < 4 && !answerDispatched; attempt += 1) {
      await expect(page.locator('.app')).toHaveAttribute('data-priority-sync-pending', 'false');
      await page.locator(spec.answer).first().click({ timeout: 5_000 }).catch(() => {});
      answerDispatched = await expect
        .poll(() => appliedNumber(page), { timeout: 6_000 })
        .toBeGreaterThan(before)
        .then(() => true)
        .catch(() => false);
    }
    await page.waitForTimeout(250);
    await page.screenshot({ path: `${EVIDENCE_DIR}${spec.id}-${viewport}-answered.png`, fullPage: false });
  }

  return {
    sha: HEAD_SHA,
    scenario: spec.id,
    layer: spec.layer,
    intent: spec.intent,
    viewport,
    announcementVisible: spec.layer === 'lab' ? otherSeatVisible : announcementVisible,
    choices,
    skipVisible,
    minTapSidePx,
    overflowPx,
    promptHeightRatio,
    interactionsToAnnouncement: 0,
    answerDispatched,
    pointerReachable,
    axeSerious
  };
}

test.afterEach(async ({ page }, info) => {
  await logBoardFailureDiagnostics(page, info);
});

test.beforeAll(async () => {
  await mkdir(EVIDENCE_DIR, { recursive: true });
});

test.afterAll(async () => {
  const summary = {
    sha: HEAD_SHA,
    url: URL_BASE,
    generatedAt: new Date().toISOString(),
    viewports: VIEWPORTS.map((entry) => `${entry.width}x${entry.height}`),
    measurements: MEASUREMENTS,
    totals: {
      scenarios: SCENARIOS.length,
      measurements: MEASUREMENTS.length,
      announcementsDocumented: MEASUREMENTS.filter((entry) => entry.announcementVisible).length,
      answersDispatched: MEASUREMENTS.filter((entry) => entry.answerDispatched).length,
      smallestTapSidePx: Math.min(
        ...MEASUREMENTS.map((entry) => entry.minTapSidePx ?? Number.POSITIVE_INFINITY)
      ),
      maxOverflowPx: Math.max(...MEASUREMENTS.map((entry) => entry.overflowPx)),
      maxPromptHeightRatio: Math.max(
        ...MEASUREMENTS.map((entry) => entry.promptHeightRatio ?? 0)
      )
    }
  };
  await writeFile(`${EVIDENCE_DIR}metrics.json`, `${JSON.stringify(summary, null, 2)}\n`);
  // The Actions artifact host is not always reachable from every consumer, so
  // the measured totals are also published as bounded check-run notices, the
  // same channel `ux-decision-compare.ts` uses. Counts, pixels and ratios only:
  // no card names, no hands, no seat-private state.
  const notice = (label: string, value: unknown) =>
    console.log(`::notice title=UX-TARGETING ${label}::${JSON.stringify(value)}`);
  notice('SHA', { sha: summary.sha, viewports: summary.viewports, scenarios: SCENARIOS.map((entry) => entry.id) });
  notice('totals', summary.totals);
  notice('perScenario', MEASUREMENTS.map((entry) => ({
    scenario: entry.scenario,
    viewport: entry.viewport,
    choices: entry.choices,
    skip: entry.skipVisible,
    minTap: entry.minTapSidePx,
    overflow: entry.overflowPx,
    height: entry.promptHeightRatio,
    clicks: entry.interactionsToAnnouncement,
    dispatched: entry.answerDispatched,
    reachable: entry.pointerReachable,
    axe: entry.axeSerious
  })));
});

for (const spec of SCENARIOS) {
  test(`MESA_EVIDENCE_UX_TARGETING ${spec.id}: ${spec.intent}`, async ({ page }) => {
    test.setTimeout(300_000);
    // The Worker wire must be recorded from the first navigation: a failing
    // capture has to be able to say what Mesa asked and what Phase answered.
    await installEngineWorkerTrace(page);
    for (const viewport of VIEWPORTS) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      // A lab scenario is a UI fixture: `reachAnnouncement` navigates to `/ux`
      // itself, and loading an engine fixture first would leave the start screen
      // behind it.
      if (spec.layer === 'engine') await openScenario(page, spec.id);
      const interactions = await reachAnnouncement(page, spec);
      const measurement = await measure(page, spec, viewport.slug);
      measurement.interactionsToAnnouncement = interactions;
      MEASUREMENTS.push(measurement);
      expect(measurement.announcementVisible, `${spec.id} @ ${viewport.slug}`).toBe(true);
      if (spec.layer === 'engine' && measurement.choices > 0) {
        expect(measurement.pointerReachable, `primer objetivo tapado en ${spec.id} @ ${viewport.slug}`).toBe(true);
      }
      if (spec.layer === 'engine') {
        // 44 px is the audit's own thumb minimum, and landscape is where the
        // decision panel's own rules shrink a button. Measured, not assumed:
        // run 46620896856 measured 36 px on the skip control at 844×390.
        expect(measurement.minTapSidePx ?? 0, `control tocable < 44 px en ${spec.id} @ ${viewport.slug}`)
          .toBeGreaterThanOrEqual(44);
        expect(measurement.overflowPx, `desbordamiento en ${spec.id} @ ${viewport.slug}`).toBeLessThanOrEqual(1);
        expect(measurement.choices, `${spec.id} sin alternativas @ ${viewport.slug}`).toBeGreaterThan(0);
        expect(measurement.answerDispatched, `${spec.id} no llegó al motor @ ${viewport.slug}`).toBe(true);
      }
      if (viewport.slug === '1440x900' && measurement.axeSerious !== null) {
        expect(measurement.axeSerious, `axe serio en ${spec.id}`).toBe(0);
      }
    }
  });
}
