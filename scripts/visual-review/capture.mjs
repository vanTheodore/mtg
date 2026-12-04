/**
 * MESA-VISUAL-REVIEW 1.0 · captura real de pantallas con Chromium.
 *
 * No toca componentes de producción: sólo abre la aplicación que ya se sirve en
 * dos puertos —`now` (PR #101, HEAD certificado) y `before` (checkpoint previo a
 * las iniciativas UX)— y guarda PNG a escala CSS 1×, sin recortes ni retoques.
 *
 * Cada escena declara su naturaleza:
 *   - `engine`  → estado producido por Phase (fixture `?e2e-scenario=`)
 *   - `fixture` → fixture de interfaz determinista (`/ux?scene=`, `/stress`)
 *   - `landing` → pantalla de entrada / constructor de mazos
 *
 * Uso: CLIENT=now|before node capture.mjs
 */
import { chromium } from 'playwright-core';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CLIENT = process.env.CLIENT ?? 'now';
const PORTS = { now: 5173, before: 5176 };
const PORT = PORTS[CLIENT];
const OUT = path.resolve('docs/visual-review/shots', CLIENT);

const VIEWPORTS = {
  '1920x1080': { width: 1920, height: 1080 },
  '1440x900': { width: 1440, height: 900 },
  '390x844': { width: 390, height: 844 },
  '844x390': { width: 844, height: 390 },
  '320x844': { width: 320, height: 844 },
  '768x1024': { width: 768, height: 1024 },
  '2560x1440': { width: 2560, height: 1440 },
  '3840x2160': { width: 3840, height: 2160 }
};

const MAIN = ['1920x1080', '1440x900', '390x844', '844x390'];
const COMPLEMENT = ['320x844', '768x1024', '2560x1440', '3840x2160'];

/**
 * `groups` decide en qué resoluciones sale cada escena:
 *   main → 4 resoluciones principales · pair → 1440+390 · single → 1440
 *   complement → las cuatro de geometría · dark → 1440 y 390 en oscuro.
 */
const SCENES = [
  { id: 'start', label: 'Pantalla de entrada', url: '/', kind: 'landing', groups: ['pair'] },
  { id: 'decks', label: 'Constructor de mazos', url: '/', kind: 'landing', groups: ['single'], taps: [['text: Mis mazos', 900]] },
  { id: 'board', label: 'Partida real recién iniciada', url: '/', kind: 'engine', groups: ['main', 'complement', 'dark'], taps: [['text: Iniciar partida', 2600], ['mulligan', 1200], ['handoff', 1200]] },
  { id: 'attackers', label: 'Declaración de atacantes', url: '/?e2e-scenario=declare-attackers', kind: 'engine', groups: ['main', 'dark'] },
  { id: 'blockers', label: 'Declaración de bloqueadores', url: '/?e2e-scenario=declare-blockers', kind: 'engine', groups: ['pair'] },
  { id: 'stack-small', label: 'Pila pequeña', url: '/?e2e-scenario=priority-stack', kind: 'engine', groups: ['single'] },
  { id: 'stack-large', label: 'Pila extensa', url: '/?e2e-scenario=priority-long-stack', kind: 'engine', groups: ['pair'] },
  { id: 'decision', label: 'Decisión obligatoria', url: '/?e2e-scenario=obligatory-decision', kind: 'engine', groups: ['pair'] },
  { id: 'optional', label: 'Decisión opcional', url: '/?e2e-scenario=optional-decision', kind: 'engine', groups: ['single'] },
  { id: 'lab-board', label: 'Tablero de laboratorio (tierra, planeswalker, criaturas)', url: '/ux?scene=idle', kind: 'fixture', groups: ['pair'] },
  { id: 'lab-combat', label: 'Combate declarado (cartas giradas)', url: '/ux?scene=combat', kind: 'fixture', groups: ['pair'] },
  { id: 'lab-damage', label: 'Reparto de daño con arrollar', url: '/ux?scene=damage', kind: 'fixture', groups: ['main', 'complement', 'dark'] },
  { id: 'lab-equip', label: 'Auras y equipos', url: '/ux?scene=equip', kind: 'fixture', groups: ['single'] },
  { id: 'lab-targets', label: 'Selección de objetivos', url: '/ux?scene=targets', kind: 'fixture', groups: ['single'] },
  { id: 'inspect', label: 'Inspección de carta (visor)', url: '/', kind: 'engine', groups: ['single'], taps: [['text: Iniciar partida', 2600], ['mulligan', 1200], ['handoff', 1200], ['inspect-hand', 800]] },
  { id: 'graveyard', label: 'Cementerio abierto', url: '/ux?scene=idle', kind: 'fixture', groups: ['single'], taps: [['title: Cementerio', 700]] },
  { id: 'stress-hand-large', label: 'Mano grande (15) y fichas', url: '/stress?hand=15&tokens=12', kind: 'fixture', groups: ['pair'] },
  { id: 'stress-hand-small', label: 'Mano pequeña (3)', url: '/stress?hand=3&tokens=0', kind: 'fixture', groups: ['single'] }
];

/** Dos perfiles: `review` cubre la matriz completa; `control` es el mínimo comparable del cliente anterior. */
const PROFILES = {
  review: {
    main: MAIN,
    pair: ['1440x900', '390x844'],
    single: ['1440x900'],
    complement: COMPLEMENT,
    dark: ['1440x900']
  },
  control: {
    main: ['1440x900', '390x844'],
    pair: ['1440x900'],
    single: ['1440x900'],
    complement: ['3840x2160'],
    dark: ['1440x900']
  }
};
const PROFILE = PROFILES[process.env.PROFILE ?? (CLIENT === 'now' ? 'review' : 'control')];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function settle(page) {
  await page.evaluate(() => document.fonts?.ready ?? null);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await sleep(350);
  const pending = await page.evaluate(() => document.querySelectorAll('img').length ? [...document.querySelectorAll('img')].filter((i) => !i.complete).length : 0);
  if (pending) await sleep(400);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function resolveMulligan(page, maxSteps = 4) {
  for (let i = 0; i < maxSteps; i += 1) {
    const waiting = await page.evaluate(() => document.querySelector('.app')?.getAttribute('data-waiting'));
    if (waiting !== 'MulliganDecision') return true;
    let clicked = false;
    for (const name of ['Conservar mano', 'Estoy listo', 'Mantener mano', 'Conservar']) {
      const button = page.getByRole('button', { name }).first();
      if (await button.count() && await button.isVisible().catch(() => false)) {
        await button.click({ timeout: 4000 }).catch(() => {});
        clicked = true;
        break;
      }
    }
    if (!clicked) return false;
    await sleep(1800);
  }
  return true;
}

async function resolveHandoff(page, maxSteps = 3) {
  for (let i = 0; i < maxSteps; i += 1) {
    const button = page.getByRole('button', { name: 'Estoy listo' }).first();
    if (!(await button.count())) return true;
    if (!(await button.isVisible().catch(() => false))) return true;
    await button.click({ timeout: 4000 }).catch(() => {});
    await sleep(1400);
  }
  return true;
}

async function inspectFirstHandCard(page) {
  const hand = page.locator('.hand-card').first();
  if (!(await hand.count())) return false;
  await hand.hover();
  await sleep(350);
  const button = hand.locator('button.inspect').first();
  if (!(await button.count())) return false;
  await button.click({ timeout: 4000 }).catch(() => {});
  await sleep(800);
  return true;
}

async function tap(page, [selector, wait]) {
  if (selector === 'mulligan') return resolveMulligan(page);
  if (selector === 'handoff') return resolveHandoff(page);
  if (selector === 'inspect-hand') return inspectFirstHandCard(page);
  const [kind, value] = selector.split(': ');
  let locator;
  if (kind === 'force') {
    await page.locator(value).first().click({ force: true, timeout: 5000 }).catch(() => {});
    await sleep(wait);
    return true;
  }
  if (kind === 'text') locator = page.getByRole('button', { name: value }).first();
  else if (kind === 'title') locator = page.locator(`[aria-label*="${value}"]`).first();
  else locator = page.locator(value).first();
  try {
    await locator.click({ timeout: 5000 });
  } catch {
    // Un fallo de clic se registra como dato: la captura sigue siendo real.
    return false;
  }
  await sleep(wait);
  return true;
}

async function capture(page, scene, viewportId, theme) {
  const viewport = VIEWPORTS[viewportId];
  await page.setViewportSize(viewport);
  await page.goto(`http://127.0.0.1:${PORT}${scene.url}`, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await sleep(2200);
  const taps = [];
  for (const step of scene.taps ?? []) taps.push(await tap(page, step));
  // El modo «Asiento» está activo por defecto: cualquier ventana de otro asiento
  // se confirma con «Estoy listo» para fotografiar el estado, no el relevo.
  const handoff = await resolveHandoff(page, 2);
  await settle(page);
  const facts = await page.evaluate(() => ({
    cards: document.querySelectorAll('[data-card-id]').length,
    waiting: document.querySelector('.app')?.getAttribute('data-waiting') ?? null,
    actions: document.querySelector('.app')?.getAttribute('data-actions-applied') ?? null,
    dialogs: document.querySelectorAll('dialog[open]').length,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 240)
  }));
  const file = `${scene.id}-${viewportId}${theme === 'dark' ? '-dark' : ''}.png`;
  await page.screenshot({ path: path.join(OUT, file), animations: 'disabled', caret: 'hide' });
  return { client: CLIENT, scene: scene.id, label: scene.label, viewport: viewportId, theme, kind: scene.kind, file, taps, handoffDismissed: handoff, ...facts };
}

const shots = [];
await mkdir(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--force-color-profile=srgb', '--font-render-hinting=none']
});

for (const theme of ['light', 'dark']) {
  const context = await browser.newContext({
    viewport: VIEWPORTS['1440x900'],
    deviceScaleFactor: 1,
    colorScheme: theme,
    reducedMotion: 'reduce',
    locale: 'es-419'
  });
  const page = await context.newPage();
  // Sin red a Scryfall: el mismo escenario en los dos clientes, sin arte remoto.
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.addInitScript(() => {
    for (const key of ['mesa:autoPass', 'mesa:handoffMode', 'mesa:theme']) localStorage.removeItem(key);
  });
  const only = (process.env.SCENES ?? '').split(',').filter(Boolean);
  for (const scene of SCENES) {
    if (only.length && !only.includes(scene.id)) continue;
    const groups = scene.groups ?? [];
    const viewportIds = [];
    if (theme === 'light') {
      if (groups.includes('main')) viewportIds.push(...PROFILE.main);
      if (groups.includes('pair')) viewportIds.push(...PROFILE.pair);
      if (groups.includes('single')) viewportIds.push(...PROFILE.single);
      if (groups.includes('complement')) {
        viewportIds.push(...PROFILE.complement.filter((v) => scene.id === 'board' || v !== '3840x2160'));
      }
    } else if (groups.includes('dark')) {
      viewportIds.push(...PROFILE.dark);
    }
    for (const viewportId of [...new Set(viewportIds)]) {
      try {
        const shot = await capture(page, scene, viewportId, theme);
        shots.push(shot);
        console.log(`${CLIENT} ${theme} ${scene.id} ${viewportId} → ${shot.file} [${shot.cards} cartas, waiting=${shot.waiting}]`);
      } catch (error) {
        console.log(`${CLIENT} ${theme} ${scene.id} ${viewportId} ERROR ${String(error).slice(0, 160)}`);
        shots.push({ client: CLIENT, scene: scene.id, label: scene.label, viewport: viewportId, theme, kind: scene.kind, error: String(error).slice(0, 200) });
      }
    }
  }
  await context.close();
}

await browser.close();
const metaPath = path.resolve('docs/visual-review', `capture-${CLIENT}.json`);
let previous = [];
try {
  previous = JSON.parse(await readFile(metaPath, 'utf8'));
} catch {}
const key = (shot) => `${shot.scene}|${shot.viewport}|${shot.theme}`;
const merged = new Map(previous.map((shot) => [key(shot), shot]));
for (const shot of shots) merged.set(key(shot), shot);
const ordered = [...merged.values()].sort((a, b) => `${a.scene}${a.viewport}${a.theme}`.localeCompare(`${b.scene}${b.viewport}${b.theme}`));
await writeFile(metaPath, JSON.stringify(ordered, null, 1));
console.log(`metadatos: ${ordered.length} entradas en capture-${CLIENT}.json`);
console.log(`\n${shots.length} capturas en docs/visual-review/shots/${CLIENT}`);
