// @ts-nocheck
// Compare initial engine-published observations from the two real, running UIs.
// Requires Vite DEV servers (the original checkout is not instrumented or edited).
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { observe, differences } from './compare.mjs';

const root = process.cwd();
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror');
const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
const actual = execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (actual !== pin) throw new Error(`Phase checkout ${actual} does not match pin ${pin}`);
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], { stdio: 'inherit' });
execFileSync('bun', ['run', 'phase:audit'], { stdio: 'inherit' });
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const hashes = {
  phaseEngine: await sha(join(phaseDir, 'client/src/wasm/engine_wasm_bg.wasm')),
  mesaE2eEngine: await sha('static/wasm-e2e/mtg_engine_wasm_e2e.wasm')
};
const database = JSON.parse(await readFile('static/data/cards.json', 'utf8'));
const scenarios = (process.env.PHASE_MIRROR_SCENARIOS ?? 'priority-empty,declare-attackers').split(',');
if (scenarios.some(s => !/^[a-z0-9-]+$/.test(s))) throw new Error('Invalid scenario name');
const viewports = [ [320, 720], [375, 812], [390, 844], [768, 1024], [1024, 768], [1440, 900] ];
const rows = [];
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const phaseObservation = async page => page.evaluate(async () => {
  const { useGameStore } = await import('/src/stores/gameStore.ts');
  const s = useGameStore.getState();
  const state = s.gameState;
  // Loaded original games are AI mode, local seat 0. Controlled turns may
  // change perspective: do not mistake that view for seat 0.
  const viewer = state?.turn_decision_controller === 0 ? state.active_player : 0;
  return JSON.parse(JSON.stringify({ state, viewer, legalActions: s.legalActions, byObject: s.legalActionsByObject, mode: s.gameMode }));
});
const mesaObservation = async page => page.evaluate(async () => {
  const { session } = await import('/src/lib/game/session.svelte.ts');
  const s = session.snapshot;
  return JSON.parse(JSON.stringify(s ? { state: s.state, viewer: s.viewer, legalActions: s.legal.actions, byObject: s.legal.by_object } : null));
});
try {
  for (const scenario of scenarios) for (const [width, height] of viewports) {
    const raw = await readFile(`static/e2e-scenarios/${scenario}.json`);
    const fixture = JSON.parse(raw);
    const row = { scenario, viewport: { width, height }, fixtureSha256: createHash('sha256').update(raw).digest('hex'), status: 'error' };
    rows.push(row);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'en-US', colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' });
    const phase = await context.newPage();
    const mesa = await context.newPage();
    const errors = [];
    phase.on('pageerror', e => errors.push(`Phase: ${e.message}`));
    mesa.on('pageerror', e => errors.push(`Mesa: ${e.message}`));
    try {
      // These are actor-0 fixtures by design, not a claim about other seats.
      if (fixture.state.waiting_for?.data?.player !== 0) throw new Error('fixture actor is not 0');
      await phase.route('**/card-data.json', r => r.fulfill({ json: database }));
      await phase.route('**/scryfall-data.json', r => r.fulfill({ json: {} }));
      await phase.route('**/scryfall-sets.json', r => r.fulfill({ json: {} }));
      await context.route('**/api.scryfall.com/**', r => r.abort());
      await context.route('**/cards.scryfall.io/**', r => r.abort());
      await phase.addInitScript(() => localStorage.setItem('phase-preferences', JSON.stringify({ version: 42, state: { language: 'en', animationSpeedMultiplier: 0, nativeEngineEnabled: false, priorityPassingMode: 'FullControl' } })));
      await mesa.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:theme', 'dark'); });
      await phase.goto(phaseUrl, { waitUntil: 'domcontentloaded' });
      await phase.getByRole('button', { name: 'Load Game State', exact: true }).click({ timeout: 60000 });
      await phase.getByRole('textbox').fill(JSON.stringify(fixture.state));
      await phase.getByRole('button', { name: 'Load', exact: true }).click();
      await phase.getByTestId('player-area-0').waitFor({ state: 'visible', timeout: 90000 });
      await mesa.goto(`${mesaUrl}/?e2e-scenario=${scenario}`, { waitUntil: 'domcontentloaded' });
      await mesa.waitForFunction(() => {
        const app = document.querySelector('.app');
        return app?.getAttribute('data-busy') === 'false' && app.getAttribute('data-priority-sync-pending') === 'false' && app.getAttribute('data-auto-pass-pending') === 'false' && app.getAttribute('data-priority-pass-pending') === 'false' && app.getAttribute('data-waiting') !== 'none' && !document.querySelector('.handoff');
      }, null, { timeout: 90000 });
      const p = await phaseObservation(phase);
      const m = await mesaObservation(mesa);
      if (p.mode !== 'ai' || p.viewer !== 0 || m.viewer !== 0) throw new Error('Unmatched client mode or perspective');
      if (p.state.waiting_for?.data?.player !== 0 || m.state.waiting_for?.data?.player !== 0) throw new Error('Actor advanced or is not seat 0');
      const phaseProjected = observe(p), mesaProjected = observe(m);
      row.differences = differences(phaseProjected, mesaProjected);
      row.status = row.differences.length ? 'unmatched-observation' : 'initial-projection-matches';
      row.phase = `${scenario}-${width}x${height}-phase.png`;
      row.mesa = `${scenario}-${width}x${height}-mesa.png`;
      await phase.screenshot({ path: join(output, row.phase) });
      await mesa.screenshot({ path: join(output, row.mesa) });
      if (errors.length) throw new Error(errors.join('; '));
    } catch (error) {
      row.status = 'error'; row.error = String(error); row.errors = errors;
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  const report = { pin, hashes, browser: browser.version(), conditions: { theme: 'dark', locale: 'en-US', remoteArt: false, phaseMode: 'ai', viewer: 0 },
    limitations: 'Only the projected initial state and published actions are compared. Binary hashes record identity, not build provenance; build both binaries from this pin. No semantic UI action or visual equality has been tested. Original loads the state without the scenario seed; do not treat subsequent random actions as equivalent.', results: rows };
  await writeFile(join(output, 'manifest.json'), JSON.stringify(report, null, 2));
  const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const sections = rows.map(r => `<section><h2>${escape(r.scenario)} · ${r.viewport.width}×${r.viewport.height}</h2><p>${escape(r.status)}</p>${r.error ? `<pre>${escape(r.error)}</pre>` : ''}${r.differences?.length ? `<pre>${escape(JSON.stringify(r.differences, null, 2))}</pre>` : ''}${r.phase && r.mesa ? `<div class="pair"><figure><figcaption>Phase original</figcaption><img loading="lazy" src="${escape(r.phase)}"></figure><figure><figcaption>Mesa Svelte</figcaption><img loading="lazy" src="${escape(r.mesa)}"></figure></div>` : ''}</section>`).join('\n');
  await writeFile(join(output, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><title>Phase Mirror · estado inicial</title><style>body{font:16px system-ui;background:#121923;color:#f1f5f9;margin:2rem}section{border-top:1px solid #64748b;padding:1rem 0}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Phase Mirror · observación inicial</h1><p>${escape(report.limitations)}</p><p>Pin: ${pin}. Los artefactos sin proyección equivalente no son comparaciones válidas.</p>${sections}</html>`);
}
console.log(JSON.stringify(rows, null, 2));
if (rows.some(r => r.status !== 'initial-projection-matches')) process.exitCode = 1;
