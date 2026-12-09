// Genuine game differential: no fabricated battlefield, waiting window, or legal
// action. Phase initializes a Limited game, and its engine accepts each setup
// action before either UI receives the same captured position. This deliberately
// does not claim visual parity or random-continuation parity.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { observe, differences } from './compare.mjs';

const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror-live');
const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== pin) throw new Error('Phase checkout is not pinned');
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], { stdio: 'inherit' });
execFileSync('bun', ['run', 'phase:audit'], { stdio: 'inherit' });
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], { stdio: 'inherit' });
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw new Error('Phase WASM lacks pin provenance');
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const database = JSON.parse(await readFile('static/data/cards.json', 'utf8'));
const viewports = (process.env.PHASE_MIRROR_VIEWPORTS ?? '390x844,1440x900').split(',').map(value => {
  if (!/^\d{3,4}x\d{3,4}$/.test(value)) throw new Error('Invalid viewport');
  const [width, height] = value.split('x').map(Number);
  if (width < 240 || height < 240 || width > 3840 || height > 2160) throw new Error('Viewport out of bounds');
  return { width, height };
});
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
const routePhaseData = async page => {
  await page.route('**/card-data.json', r => r.fulfill({ json: database }));
  await page.route('**/scryfall-data.json', r => r.fulfill({ json: {} }));
  await page.route('**/scryfall-sets.json', r => r.fulfill({ json: {} }));
};
const noArt = async context => {
  await context.route('**/api.scryfall.com/**', r => r.abort());
  await context.route('**/cards.scryfall.io/**', r => r.abort());
};
const phaseObservation = page => page.evaluate(async () => {
  const s = (await import('/src/stores/gameStore.ts')).useGameStore.getState();
  return JSON.parse(JSON.stringify({ state: s.gameState, viewer: 0, legalActions: s.legalActions, byObject: s.legalActionsByObject, mode: s.gameMode }));
});
const mesaObservation = page => page.evaluate(async () => {
  const s = (await import('/src/lib/game/session.svelte.ts')).session.snapshot;
  if (!s) throw new Error('Mesa has no live snapshot');
  return JSON.parse(JSON.stringify({ state: s.state, viewer: s.viewer, legalActions: s.legal.actions, byObject: s.legal.by_object }));
});
const traceWorkers = page => page.addInitScript(() => {
  window.__liveRequests = []; window.__liveReplies = [];
  const OriginalWorker = window.Worker;
  let next = 0;
  window.Worker = class extends OriginalWorker {
    constructor(url, options) {
      super(url, options); this.traceId = ++next; this.pending = new Map();
      this.addEventListener('message', event => {
        const msg = event.data, request = this.pending.get(msg?.id);
        if (!request) return;
        this.pending.delete(msg.id);
        const p = msg.data, m = msg.reply;
        window.__liveReplies.push({ request, accepted: p ? p.kind === 'completed' && p.outcome?.status === 'applied' && p.pair?.kind === 'read' : m?.ok === true });
      });
    }
    postMessage(message, transfer) {
      const command = message?.request?.command;
      const action = command?.kind === 'action' ? command.action : message?.op === 2 ? message.payload?.action : null;
      if (action?.type === 'CastSpell' || action?.type === 'ChooseTarget') {
        const request = { worker: this.traceId, id: message.id, actor: command?.actor ?? message.payload?.actor, action };
        this.pending.set(message.id, request); window.__liveRequests.push(request);
      }
      if (transfer === undefined) super.postMessage(message); else super.postMessage(message, transfer);
    }
  };
});
const report = { pin, mesaCommit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
  mesaDirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()), provenance,
  hashes: { phaseEngine: await sha(join(phaseDir, 'client/src/wasm/engine_wasm_bg.wasm')), mesaE2eEngine: await sha('static/wasm-e2e/mtg_engine_wasm_e2e.wasm') },
  browser: browser.version(), conditions: { locale: 'es-419', reducedMotion: true, remoteArt: false, phaseBackground: 'air_angelic_sky', mesaBackground: 'practice/white', mode: 'ai', viewer: 0 },
  limitations: 'An actual fresh Limited game is driven by Phase through mulligans, priority and land play, then cloned from its trusted export. No waiting window or object is fabricated. Both clients use pointer gestures to cast and target; comparisons cover only the public projection and immediate actions, not animation, full visual equality, random continuations, opponent secrets or later resolution. Mesa loads only the engine GameState via its development E2E bridge; the Phase export runtime envelope is not installed there. Identical action/position projections are not visual parity.', results: [] };
try {
  // Preparation uses Phase's actual engine and its legal offers. Never publish
  // the trusted save: it contains both hands and the libraries.
  const prepContext = await browser.newContext(); await noArt(prepContext);
  const prep = await prepContext.newPage(); await routePhaseData(prep);
  await prep.goto(phaseUrl, { waitUntil: 'domcontentloaded' });
  const generated = await prep.evaluate(async () => {
    const { WasmAdapter } = await import('/src/adapter/wasm-adapter.ts');
    const { FORMAT_DEFAULTS } = await import('/src/stores/multiplayerStore.ts');
    for (let attempt = 0; attempt < 10; attempt++) {
      const adapter = new WasmAdapter();
      await adapter.initialize();
      const deck = { main_deck: [...Array(25).fill('Mountain'), ...Array(15).fill('Lightning Bolt')] };
      await adapter.initializeGame({ player: deck, opponent: deck, ai_decks: [], ai_difficulties: [] }, FORMAT_DEFAULTS.Limited, 2, undefined, 0);
      const control = { type: 'SetPriorityPassingMode', data: { mode: 'FullControl' } };
      await adapter.submitAction(control, 0);
      const setup = [{ actor: 0, type: control.type, phase: 'Untap' }];
      for (let i = 0; i < 20; i++) {
        const saved = JSON.parse(await adapter.exportPersistenceState());
        const state = saved.state, w = state.waiting_for;
        const actor = w.type === 'MulliganDecision' ? w.data.pending[0]?.player : state.priority_player;
        if (!Number.isInteger(actor)) throw new Error('No actor in genuine setup');
        const legal = await adapter.getLegalActionsForViewer(actor);
        const actions = [...legal.actions, ...Object.values(legal.legalActionsByObject).flat()];
        const land = actions.find(x => x.type === 'PlayLand');
        const cast = actions.find(x => x.type === 'CastSpell' && state.objects[x.data.object_id]?.name === 'Lightning Bolt');
        if (actor === 0 && state.phase === 'PreCombatMain' && state.battlefield.length && cast) {
          const playable = new Set(actions.filter(x => x.type === 'CastSpell').map(x => x.data.object_id));
          const id = state.players[0].hand.filter(id => playable.has(id) && state.objects[id]?.name === 'Lightning Bolt').at(-1);
          if (!Number.isInteger(id)) throw new Error('Genuine hand has no selectable bolt');
          adapter.dispose(); return { saved, id, setup };
        }
        const action = actions.find(x => x.type === 'MulliganDecision' && x.data.choice.type === 'Keep')
          ?? (actor === 0 ? land : null) ?? actions.find(x => x.type === 'PassPriority');
        if (!action) break;
        await adapter.submitAction(action, actor); // rejects on failure
        setup.push({ actor, type: action.type, phase: state.phase });
      }
      adapter.dispose();
    }
    throw new Error('Could not obtain a fresh playable opening after ten genuine games');
  });
  await prepContext.close();
  report.setup = { method: 'Phase WasmAdapter.initializeGame and accepted engine-published actions', deck: '25 Mountain / 15 Lightning Bolt per seat (Limited)', actions: generated.setup, spellId: generated.id };
  for (const viewport of viewports) {
    const row = { viewport, frames: [], checks: {}, status: 'error' }; report.results.push(row);
    const context = await browser.newContext({ viewport, locale: 'es-419', colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: viewport.width <= 640 });
    await noArt(context);
    const phase = await context.newPage(), mesa = await context.newPage();
    const errors = []; phase.on('pageerror', e => errors.push(`Phase: ${e.message}`)); mesa.on('pageerror', e => errors.push(`Mesa: ${e.message}`));
    try {
      await routePhaseData(phase); await traceWorkers(phase); await traceWorkers(mesa);
      await phase.addInitScript(() => localStorage.setItem('phase-preferences', JSON.stringify({ version: 42, state: { language: 'es', logPanelLastChoice: 'closed', boardBackground: 'air_angelic_sky', animationSpeedMultiplier: 0, nativeEngineEnabled: false, priorityPassingMode: 'FullControl' } })));
      await mesa.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:theme', 'dark'); localStorage.setItem('mesa:handoffMode', 'turn'); });
      await mesa.route('**/e2e-scenarios/live-match.json', r => r.fulfill({ json: { id: 'live-match', seed: 42, state: generated.saved.state } }));
      await phase.goto(phaseUrl, { waitUntil: 'domcontentloaded' });
      await phase.getByRole('button', { name: 'Cargar estado de la partida', exact: true }).click({ timeout: 60000 });
      await phase.getByRole('textbox').fill(JSON.stringify(generated.saved));
      await phase.getByRole('button', { name: 'Cargar', exact: true }).click();
      await phase.getByTestId('player-area-0').waitFor({ timeout: 90000 });
      await mesa.goto(`${mesaUrl}/?e2e-scenario=live-match`, { waitUntil: 'domcontentloaded' });
      await mesa.waitForFunction(() => { const a = document.querySelector('.app'); return a?.getAttribute('data-waiting') === 'Priority' && a.getAttribute('data-busy') === 'false' && a.getAttribute('data-priority-sync-pending') === 'false' && a.getAttribute('data-auto-pass-pending') === 'false' && !document.querySelector('.handoff'); }, null, { timeout: 90000 });
      async function capture(label) {
        const p = await phaseObservation(phase), m = await mesaObservation(mesa);
        if (p.mode !== 'ai' || m.viewer !== 0) throw new Error('Mismatched seat or mode');
        if ((p.state.priority_passing_modes?.['0'] ?? 'Standard') !== (m.state.priority_passing_modes?.['0'] ?? 'Standard')) throw new Error(`${label}: seat 0 priority mode differs`);
        const projectedP = observe(p), projectedM = observe(m);
        const diff = differences(projectedP, projectedM);
        if (diff.length) throw new Error(`${label}: unequal public observation: ${JSON.stringify(diff)}`);
        const prefix = `${viewport.width}x${viewport.height}-${label}`;
        await phase.mouse.move(0, 0); await mesa.mouse.move(0, 0);
        await phase.screenshot({ path: join(output, `${prefix}-phase.png`) });
        await mesa.screenshot({ path: join(output, `${prefix}-mesa.png`) });
        if (differences(projectedP, observe(await phaseObservation(phase))).length || differences(projectedM, observe(await mesaObservation(mesa))).length) throw new Error(`${label}: state moved during capture`);
        row.frames.push({ label, phase: `${prefix}-phase.png`, mesa: `${prefix}-mesa.png`, waiting: projectedP.waiting.type, publicProjectionMatches: true });
      }
      await capture('before-cast');
      const id = generated.id;
      if (viewport.width <= 640) {
        await phase.getByRole('button', { name: /Ver la mano completa/ }).last().click();
        await phase.getByRole('dialog').locator(`button[data-object-id="${id}"]`).click();
      } else {
        await phase.locator(`[data-hand-card][data-object-id="${id}"]`).dblclick();
      }
      const card = mesa.locator(`section[aria-label^="Tu mano"] [data-card-id="${id}"]`).first();
      await card.click();
      await mesa.getByRole('group', { name: 'Acciones rápidas de Lightning Bolt' }).getByRole('button', { name: 'Lanzar', exact: true }).click();
      await phase.waitForFunction(async () => (await import('/src/stores/gameStore.ts')).useGameStore.getState().gameState?.waiting_for?.type === 'TargetSelection', null, { timeout: 30000 });
      await mesa.locator('.app[data-waiting="TargetSelection"][data-busy="false"]').waitFor({ timeout: 30000 });
      await phase.getByRole('button', { name: /Elegir: / }).first().waitFor({ timeout: 30000 });
      await capture('choose-target');
      await phase.locator('[data-player-hud="1"] [data-hud-plate]').click();
      await mesa.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]').click();
      await phase.waitForFunction(async () => (await import('/src/stores/gameStore.ts')).useGameStore.getState().gameState?.waiting_for?.type === 'Priority', null, { timeout: 30000 });
      await mesa.locator('.app[data-waiting="Priority"][data-busy="false"]').waitFor({ timeout: 30000 });
      await capture('after-target');
      for (const [name, page] of [['phase', phase], ['mesa', mesa]]) {
        await page.waitForFunction(() => window.__liveReplies.length === 2, null, { timeout: 30000 });
        const trace = await page.evaluate(() => ({ requests: window.__liveRequests, replies: window.__liveReplies }));
        if (trace.requests.length !== 2 || trace.replies.length !== 2 || trace.replies.some(x => !x.accepted)) throw new Error(`${name}: cast or target did not have one accepted worker receipt`);
        const [cast, target] = trace.requests;
        if (cast.actor !== 0 || cast.action.type !== 'CastSpell' || cast.action.data.object_id !== id || target.actor !== 0 || target.action.type !== 'ChooseTarget' || target.action.data.target?.Player !== 1) throw new Error(`${name}: unexpected action or actor`);
        const clean = action => { const { interactionActionId, interaction_action_id, ...rest } = action; return rest; };
        row.checks[name] = { cast: clean(cast.action), target: clean(target.action), accepted: true, requestCount: trace.requests.length };
      }
      if (differences(row.checks.phase.cast, row.checks.mesa.cast).length || differences(row.checks.phase.target, row.checks.mesa.target).length) throw new Error('The actual action payloads differ');
      const final = (await phaseObservation(phase)).state;
      const spell = final.stack.find(entry => entry.source_id === id);
      const land = final.battlefield.map(id => final.objects[String(id)]).find(o => o?.name === 'Mountain');
      if (!spell || spell.kind?.data?.ability?.targets?.[0]?.Player !== 1 || spell.kind.data.actual_mana_spent !== 1 || !land?.tapped) throw new Error('Expected targeted spell and payment did not appear in the engine state');
      row.checks.publicConsequence = { spellOnStack: true, targetPlayer: 1, manaSpent: 1, landTapped: true };
      if (errors.length) throw new Error(errors.join('; '));
      row.status = 'public-projections-and-actions-match';
    } catch (error) { row.error = String(error); }
    finally { await context.close(); }
  }
} finally {
  await browser.close();
  await writeFile(join(output, 'manifest.json'), JSON.stringify(report, null, 2));
  const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\"', '&quot;');
  const sections = report.results.map(r => `<section><h2>${r.viewport.width}×${r.viewport.height}: ${escape(r.status)}</h2><pre>${escape(r.error ?? '')}</pre>${r.frames.map(f => `<h3>${f.label}</h3><div class="pair"><figure>Phase<img src="${f.phase}" alt="Phase ${f.label}"></figure><figure>Mesa<img src="${f.mesa}" alt="Mesa ${f.label}"></figure></div>`).join('')}</section>`).join('');
  await writeFile(join(output, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><title>Partida genuina · Phase Mirror</title><style>body{font:16px system-ui;background:#121923;color:#f1f5f9;margin:2rem}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%}pre{white-space:pre-wrap}</style><h1>Partida genuina · Phase Mirror</h1><p>${report.limitations}</p>${sections}</html>`);
}
console.log(JSON.stringify(report, null, 2));
if (report.results.length !== viewports.length || report.results.some(r => r.status !== 'public-projections-and-actions-match')) process.exitCode = 1;
