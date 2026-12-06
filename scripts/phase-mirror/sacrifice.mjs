// Real-game EffectZoneChoice: compare equivalent actor-0 gesture and worker
// outcome, then explicitly contrast seat-1 priority preferences. Phase's solo
// UI stays in seat 0; Mesa hotseat changes viewer. A read-only viewer snapshot
// is used for the seat-1 comparison, not a fabricated UI perspective.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { observe, differences } from './compare.mjs';
import { compareObservedDecision } from './experience.mjs';

const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror-sacrifice-pair');
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== pin) throw new Error('Incorrect Phase checkout');
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], { stdio: 'inherit' });
execFileSync('bun', ['run', 'phase:audit'], { stdio: 'inherit' });
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], { stdio: 'inherit' });
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw new Error('Phase engine provenance missing');
const fixturePath = 'tests/e2e/fixtures/genuine-sacrifice.json';
const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes);
const source = JSON.parse(await readFile('tests/e2e/fixtures/genuine-sacrifice-provenance.json', 'utf8'));
if (source.phaseCommit !== pin || fixture.state.waiting_for.type !== 'EffectZoneChoice' || fixture.state.waiting_for.data.player !== 0) throw new Error('Unexpected fixture');
const database = { ...JSON.parse(await readFile('static/data/cards.json', 'utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json', 'utf8')) };
const viewports = (process.env.PHASE_MIRROR_VIEWPORTS ?? '390x844,1440x900').split(',').map(value => {
  if (!/^\d{3,4}x\d{3,4}$/.test(value)) throw new Error('Bad viewport');
  const [width, height] = value.split('x').map(Number);
  if (width < 240 || height < 240 || width > 3840 || height > 2160) throw new Error('Bad viewport bounds');
  return { width, height };
});
await mkdir(output, { recursive: true });
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const report = { phaseCommit: pin, phaseProvenance: provenance, mesaCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), mesaDirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()),
  hashes: { fixture: createHash('sha256').update(bytes).digest('hex'), phaseEngine: await sha(join(phaseDir, 'client/src/wasm/engine_wasm_bg.wasm')), mesaEngine: await sha('static/wasm-e2e/mtg_engine_wasm_e2e.wasm') },
  fixture: fixturePath, origin: 'Synthetic Limited game generated from legal Phase engine actions; see fixture provenance',
  limitations: 'Phase local renders seat 0 and Mesa hotseat changes viewer at handoff. After the sacrifice, the seat-1 comparison uses Phase getViewerSnapshot(1) as a read-only engine observation, not a rendered Phase seat-1 screenshot. Mesa seat-1 FullControl is configured by a test-only session preference before the gesture, not by changing game state. The Standard run deliberately uses different automation; it is a negative control, not a parity comparison. Only this single choice, the specified public projection and immediate consequences are compared.', results: [] };
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const phaseObserve = (page, viewer) => page.evaluate(async viewer => {
  const store = (await import('/src/stores/gameStore.ts')).useGameStore.getState();
  if (viewer === 0) return JSON.parse(JSON.stringify({ state: store.gameState, viewer: 0, legalActions: store.legalActions, byObject: store.legalActionsByObject }));
  const p = await store.adapter.getViewerSnapshot(viewer);
  return JSON.parse(JSON.stringify({ state: p.state, viewer, legalActions: p.actions, byObject: p.legalActionsByObject }));
}, viewer);
const mesaObserve = page => page.evaluate(async () => {
  const s = (await import('/src/lib/game/session.svelte.ts')).session.snapshot;
  return JSON.parse(JSON.stringify({ state: s.state, viewer: s.viewer, legalActions: s.legal.actions, byObject: s.legal.by_object }));
});
const trace = page => page.addInitScript(() => {
  window.__mirrorWire = [];
  window.__mirrorGestures = [];
  document.addEventListener('click', event => {
    if (!event.isTrusted || !(event.target instanceof Element)) return;
    const card = event.target.closest('[data-permanent-card], [data-card-id]');
    const raw = card?.getAttribute('data-permanent-card') ?? card?.getAttribute('data-card-id');
    if (raw !== null && raw !== undefined && /^\d+$/.test(raw)) window.__mirrorGestures.push({kind:'select-object', objectId:Number(raw)});
  }, true);
  const Native = window.Worker; let worker = 0;
  window.Worker = class extends Native {
    constructor(url, options) {
      super(url, options); this.ident = ++worker; this.pending = new Map();
      this.addEventListener('message', ({ data }) => {
        const entry = this.pending.get(data?.id); if (!entry) return;
        const p = data.data, m = data.reply;
        entry.accepted = p ? p.kind === 'completed' && p.outcome?.status === 'applied' && p.pair?.kind === 'read' : m?.ok === true;
        entry.waiting = (p?.pair?.snapshot?.state ?? m?.state)?.waiting_for?.type;
        entry.priority = (p?.pair?.snapshot?.state ?? m?.state)?.priority_player;
        this.pending.delete(data.id);
      });
    }
    postMessage(message, transfer) {
      const command = message?.request?.command;
      const action = command?.kind === 'action' ? command.action : message?.op === 2 ? message.payload?.action : null;
      if (action) {
        const { interactionActionId, interaction_action_id, ...semantic } = action;
        const entry = { worker: this.ident, id: message.id, actor: command?.actor ?? message.payload?.actor, action: semantic };
        this.pending.set(message.id, entry); window.__mirrorWire.push(entry);
      }
      if (transfer === undefined) super.postMessage(message); else super.postMessage(message, transfer);
    }
  };
});
try {
  for (const viewport of viewports) for (const mode of ['equal-full-control', 'seat1-standard']) {
    const row = { viewport, mode, status: 'error' }; report.results.push(row);
    const context = await browser.newContext({ viewport, locale: 'es-419', colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: viewport.width <= 640 });
    const phase = await context.newPage(), mesa = await context.newPage();
    const errors = []; phase.on('pageerror', e => errors.push(`Phase: ${e.message}`)); mesa.on('pageerror', e => errors.push(`Mesa: ${e.message}`));
    try {
      await context.route('**/api.scryfall.com/**', r => r.abort()); await context.route('**/cards.scryfall.io/**', r => r.abort());
      await phase.route('**/card-data.json', r => r.fulfill({ json: database }));
      await phase.route('**/scryfall-data.json', r => r.fulfill({ json: {} })); await phase.route('**/scryfall-sets.json', r => r.fulfill({ json: {} }));
      await trace(phase); await trace(mesa);
      await phase.addInitScript(() => localStorage.setItem('phase-preferences', JSON.stringify({ version: 42, state: { language: 'es', logPanelLastChoice: 'closed', boardBackground: 'air_angelic_sky', animationSpeedMultiplier: 0, nativeEngineEnabled: false, priorityPassingMode: 'FullControl' } })));
      await mesa.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:theme', 'dark'); localStorage.setItem('mesa:handoffMode', 'turn'); });
      await mesa.route('**/e2e-scenarios/mirror-sacrifice.json', r => r.fulfill({ json: { ...fixture, id: 'mirror-sacrifice' } }));
      await phase.goto(phaseUrl, { waitUntil: 'domcontentloaded' });
      await phase.getByRole('button', { name: 'Cargar estado de la partida', exact: true }).click({ timeout: 60000 });
      await phase.getByRole('textbox').fill(JSON.stringify(fixture.state));
      await phase.getByRole('button', { name: 'Cargar', exact: true }).click();
      await phase.getByTestId('player-area-0').waitFor({ timeout: 90000 });
      // Import UI opens in vs-AI mode. Reload the same persisted game in
      // Phase's local mode so the opponent is not driven by an AI controller.
      // The state was already saved by Phase's own import, not rewritten here.
      const localUrl = new URL(phase.url());
      if (localUrl.searchParams.get('mode') !== 'ai') throw new Error('Unexpected import mode');
      localUrl.searchParams.set('mode', 'local');
      await phase.goto(localUrl.href, { waitUntil: 'domcontentloaded' });
      await phase.getByTestId('player-area-0').waitFor({ timeout: 90000 });
      if (await phase.evaluate(async () => (await import('/src/stores/gameStore.ts')).useGameStore.getState().gameMode) !== 'local') throw new Error('Phase is not in local mode');
      await mesa.goto(`${mesaUrl}/?e2e-scenario=mirror-sacrifice`, { waitUntil: 'domcontentloaded' });
      await mesa.locator('.app[data-waiting="EffectZoneChoice"][data-busy="false"]').waitFor({ timeout: 90000 });
      await mesa.waitForFunction(() => document.querySelector('.app')?.getAttribute('data-priority-sync-pending') === 'false', null, { timeout: 30000 });
      if (mode === 'equal-full-control') await mesa.evaluate(async () => { const s = (await import('/src/lib/game/session.svelte.ts')).session; s.fullControlSeats = [0, 1]; });
      const beforeP = observe(await phaseObserve(phase, 0)), beforeM = observe(await mesaObserve(mesa));
      row.beforeDiff = differences(beforeP, beforeM);
      if (row.beforeDiff.length) throw new Error('Initial actor-0 public positions differ');
      const prefix = `${viewport.width}x${viewport.height}-${mode}`;
      if (mode === 'equal-full-control') {
        await phase.mouse.move(0, 0); await mesa.mouse.move(0, 0);
        await phase.screenshot({ path: join(output, `${prefix}-before-phase.png`) });
        await mesa.screenshot({ path: join(output, `${prefix}-before-mesa.png`) });
        row.beforeImages = [`${prefix}-before-phase.png`, `${prefix}-before-mesa.png`];
      }
      const id = fixture.state.waiting_for.data.cards[0];
      await phase.evaluate(() => { window.__mirrorGestures = []; });
      await mesa.evaluate(() => { window.__mirrorGestures = []; });
      await phase.locator(`[data-permanent-card="${id}"]`).click({ position: { x: 8, y: 60 } });
      await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`).click();
      await phase.waitForFunction(() => window.__mirrorWire.some(e => e.action.type === 'SelectCards' && e.accepted === true), null, { timeout: 30000 });
      await mesa.waitForFunction(() => window.__mirrorWire.some(e => e.action.type === 'SelectCards' && e.accepted === true), null, { timeout: 30000 });
      if (mode === 'seat1-standard') await mesa.waitForFunction(() => window.__mirrorWire.some(e => e.actor === 1 && e.action.type === 'PassPriority' && e.accepted === true), null, { timeout: 30000 });
      else await mesa.waitForFunction(() => {
        const a = document.querySelector('.app');
        return a?.getAttribute('data-waiting') === 'Priority' && a.getAttribute('data-busy') === 'false' && a.getAttribute('data-priority-sync-pending') === 'false' && window.__mirrorWire.some(e => e.actor === 1 && e.action.type === 'SetPriorityPassingMode' && e.accepted === true);
      }, null, { timeout: 30000 });
      const wireP = await phase.evaluate(() => window.__mirrorWire), wireM = await mesa.evaluate(() => window.__mirrorWire);
      const chosenP = wireP.filter(e => e.action.type === 'SelectCards'), chosenM = wireM.filter(e => e.action.type === 'SelectCards');
      if (chosenP.length !== 1 || chosenM.length !== 1 || !chosenP[0].accepted || !chosenM[0].accepted || chosenP[0].actor !== 0 || chosenM[0].actor !== 0 ||
          differences(chosenP[0].action.data.cards, [id]).length || differences(chosenM[0].action.data.cards, [id]).length) throw new Error('Different or unaccepted selection');
      row.selection = { objectId: id, action: chosenP[0].action, actor: 0, phaseAccepted: true, mesaAccepted: true };
      const phaseAfter = await phaseObserve(phase, 0);
      row.phasePriorityAfterChoice = phaseAfter.state.priority_player;
      row.mesaPriorityAfterChoice = chosenM[0].priority;
      if (row.phasePriorityAfterChoice !== 1 || row.mesaPriorityAfterChoice !== 1) throw new Error('Priority after the selection was not seat 1');
      row.mesaAutomaticPasses = wireM.filter(e => e.actor === 1 && e.action.type === 'PassPriority' && e.accepted).length;
      const m = await mesaObserve(mesa);
      if (!m.state.players[0].graveyard.includes(id)) throw new Error('Selected creature did not reach graveyard');
      row.after = { phaseViewer: 0, mesaViewer: m.viewer, mesaPriority: m.state.priority_player, graveyardContainsChoice: true };
      if (mode === 'equal-full-control') {
        if (row.mesaAutomaticPasses || m.viewer !== 1 || m.state.priority_player !== 1) throw new Error('Seat 1 did not retain priority in Full Control');
        const seat1 = await phaseObserve(phase, 1);
        if (seat1.state.priority_passing_modes?.['1'] !== 'FullControl' || m.state.priority_passing_modes?.['1'] !== 'FullControl') throw new Error('Seat-1 priority preferences differ');
        const p1 = observe(seat1), m1 = observe(m);
        row.seat1ProjectionDiff = differences(p1, m1);
        if (row.seat1ProjectionDiff.length) throw new Error('Seat-1 read-only projections differ');
        const pGestures = await phase.evaluate(() => window.__mirrorGestures);
        const mGestures = await mesa.evaluate(() => window.__mirrorGestures);
        if (differences(pGestures, [{kind:'select-object',objectId:id}]).length || differences(mGestures, [{kind:'select-object',objectId:id}]).length) throw new Error('Expected one trusted gesture per client');
        row.experience = { phaseGestures:pGestures.length, mesaGestures:mGestures.length,
          differences:compareObservedDecision(
            {actor:chosenP[0].actor,gestures:pGestures,selected:chosenP[0].action.data.cards,accepted:chosenP[0].accepted,priority:row.phasePriorityAfterChoice,position:p1},
            {actor:chosenM[0].actor,gestures:mGestures,selected:chosenM[0].action.data.cards,accepted:chosenM[0].accepted,priority:row.mesaPriorityAfterChoice,position:m1}) };
        if (row.experience.differences.length) throw new Error('Observable decision differs');
        row.status = 'action-and-seat1-projection-match';
      } else {
        if (row.mesaAutomaticPasses !== 1 || m.state.priority_player !== 0) throw new Error('Expected seat-1 Standard auto-pass not observed');
        row.status = 'expected-automation-mismatch-reproduced';
      }
      if (errors.length) throw new Error(errors.join('; '));
    } catch (error) { row.status = 'error'; row.error = String(error); }
    finally { await context.close(); }
  }
} finally { await browser.close(); await writeFile(join(output, 'manifest.json'), JSON.stringify(report, null, 2)); }
console.log(JSON.stringify(report, null, 2));
if (report.results.some(r => r.status === 'error')) process.exitCode = 1;
