// @ts-nocheck
// Compare initial engine-published observations from the two real, running UIs.
// Requires Vite DEV servers (the original checkout is not instrumented or edited).
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { observe, differences, compareInteraction, compareFeedback, detectSecretExposure, zoneRelations } from './compare.mjs';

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
// Never compare a fresh checkout against an old local WASM or stale fixtures.
for (const [kind, dir] of [['wasm-e2e', 'static/wasm-e2e'], ['game-scenario-fixtures', 'static/e2e-scenarios']]) {
  execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', kind, '--dir', dir, '--require-ci'], { stdio: 'inherit' });
}
const mesaCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
const mesaDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim());
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');
const originalProvenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (originalProvenance.phaseCommit !== pin || !originalProvenance.referenceRun) throw new Error('Original WASM provenance does not match Phase pin');
const hashes = {
  phaseEngine: await sha(join(phaseDir, 'client/src/wasm/engine_wasm_bg.wasm')),
  mesaE2eEngine: await sha('static/wasm-e2e/mtg_engine_wasm_e2e.wasm')
};
const database = JSON.parse(await readFile('static/data/cards.json', 'utf8'));
const scenarios = (process.env.PHASE_MIRROR_SCENARIOS ?? 'priority-empty,declare-attackers').split(',');
if (scenarios.some(s => !/^[a-z0-9-]+$/.test(s))) throw new Error('Invalid scenario name');
const defaultViewports = [ [320, 720], [375, 812], [390, 844], [768, 1024], [1024, 768], [1440, 900] ];
const viewports = process.env.PHASE_MIRROR_VIEWPORTS
  ? process.env.PHASE_MIRROR_VIEWPORTS.split(',').map(value => {
      if (!/^\d{3,4}x\d{3,4}$/.test(value)) throw new Error('Invalid viewport');
      const [w, h] = value.split('x').map(Number);
      if (w < 240 || h < 240 || w > 3840 || h > 2160) throw new Error('Viewport out of bounds');
      return [w, h];
    })
  : defaultViewports;
const rows = [];
const mutationMode = process.env.PHASE_MIRROR_MUTATIONS === '1';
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
const renderedContent = page => page.evaluate(() => {
  const parts = [document.body.innerText];
  for (const element of document.querySelectorAll('[aria-label], [title], img[alt], img[src]')) {
    const style = getComputedStyle(element);
    const r = element.getBoundingClientRect();
    if (style.display === 'none' || style.visibility === 'hidden' || r.width <= 0 || r.height <= 0) continue;
    for (const attr of ['aria-label', 'title', 'alt', 'src']) {
      const value = element.getAttribute(attr);
      if (value) { parts.push(value); try { parts.push(decodeURIComponent(value)); } catch {} }
    }
  }
  return parts.join('\n');
});
// Only test identities that are unique to the opposing hidden hand. Common card
// names visible elsewhere are not evidence of a leak. Never output secret names.
const fixtureSecrets = fixture => {
  const state = fixture.state;
  const objects = state.objects;
  const hiddenIds = new Set(state.players[1].hand.map(String));
  const publicNames = new Set(Object.entries(objects).filter(([id]) => !hiddenIds.has(id)).map(([, obj]) => obj.name));
  return [...hiddenIds].map(id => objects[id]?.name).filter(name => typeof name === 'string' && name.length >= 4 && !publicNames.has(name));
};
// Observe the real Worker messages caused by pointer actions. Keep only the
// public combat result; never copy hidden zones into the report. Pair replies
// by worker instance AND request id so retries cannot masquerade as one action.
const installCombatTrace = page => page.addInitScript(() => {
  window.__mirrorCombatTrace = []; window.__mirrorCombatRequests = [];
  const NativeWorker = window.Worker;
  let nextWorker = 0;
  const publicPosition = raw => {
    const s = raw?.state && raw?.derived ? raw.state : raw;
    if (!s) return null;
    return { turn: s.turn_number, phase: s.phase, waiting: s.waiting_for?.type,
      battlefield: s.battlefield, life: s.players?.map(p => p.life), graveyards: s.players?.map(p => p.graveyard),
      attackers: (s.combat?.attackers ?? []).map(a => ({ id: a.object_id, target: a.attack_target, blocked: a.blocked })) };
  };
  window.Worker = class extends NativeWorker {
    constructor(url, options) {
      super(url, options);
      this.mirrorWorkerId = ++nextWorker;
      this.mirrorPending = new Map();
      this.addEventListener('message', event => {
        const msg = event.data;
        const request = this.mirrorPending.get(msg?.id);
        if (!request) return;
        this.mirrorPending.delete(msg.id);
        const phaseReceipt = msg.data;
        const phaseSnapshot = phaseReceipt?.pair?.snapshot?.state;
        const mesaReply = msg.reply;
        window.__mirrorCombatTrace.push({ worker: this.mirrorWorkerId, id: msg.id, request,
          accepted: phaseReceipt ? phaseReceipt.kind === 'completed' && phaseReceipt.outcome?.status === 'applied' && phaseReceipt.pair?.kind === 'read'
            : mesaReply?.ok === true,
          result: publicPosition(phaseSnapshot ?? mesaReply?.state) });
      });
    }
    postMessage(message, transfer) {
      const command = message?.request?.command;
      const action = command?.kind === 'action' ? command.action : message?.op === 2 ? message.payload?.action : null;
      if (action?.type === 'DeclareAttackers' || action?.type === 'ChooseKeptPermanents') {
        const request = { actor: command?.actor ?? message.payload?.actor, action };
        this.mirrorPending.set(message.id, request);
        window.__mirrorCombatRequests.push(request);
      }
      if (transfer === undefined) super.postMessage(message);
      else super.postMessage(message, transfer);
    }
  };
});
const combatTrace = page => page.evaluate(() => window.__mirrorCombatTrace);
const phaseSelection = page => page.evaluate(async () => {
  const { useUiStore } = await import('/src/stores/uiStore.ts');
  return [...useUiStore.getState().selectedAttackers].sort((a, b) => a - b);
});
const mesaSelection = page => page.evaluate(async () => {
  const { session } = await import('/src/lib/game/session.svelte.ts');
  return Object.keys(session.attacks).map(Number).sort((a, b) => a - b);
});
const bounds = async (page, selector) => {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`zone is not visible: ${selector}`);
  return { x: box.x, y: box.y, width: box.width, height: box.height };
};
try {
  for (const scenario of scenarios) for (const [width, height] of viewports) {
    const raw = await readFile(`static/e2e-scenarios/${scenario}.json`);
    const fixture = JSON.parse(raw);
    const row = { scenario, viewport: { width, height }, fixtureSha256: createHash('sha256').update(raw).digest('hex'), status: 'error' };
    rows.push(row);
    const context = await browser.newContext({ viewport: { width, height }, locale: 'es-419', colorScheme: 'dark', reducedMotion: 'reduce', serviceWorkers: 'block' });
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
      await installCombatTrace(phase); await installCombatTrace(mesa);
      await phase.addInitScript(() => localStorage.setItem('phase-preferences', JSON.stringify({ version: 42, state: { language: 'es', logPanelLastChoice: 'closed', boardBackground: 'air_angelic_sky', animationSpeedMultiplier: 0, nativeEngineEnabled: false, priorityPassingMode: 'FullControl' } })));
      await mesa.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:theme', 'dark'); });
      await phase.goto(phaseUrl, { waitUntil: 'domcontentloaded' });
      await phase.getByRole('button', { name: 'Cargar estado de la partida', exact: true }).click({ timeout: 60000 });
      await phase.getByRole('textbox').fill(JSON.stringify(fixture.state));
      await phase.getByRole('button', { name: 'Cargar', exact: true }).click();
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
      row.privacy = { secretsTested: fixtureSecrets(fixture).length,
        phaseExposures: detectSecretExposure(await renderedContent(phase), fixtureSecrets(fixture)),
        mesaExposures: detectSecretExposure(await renderedContent(mesa), fixtureSecrets(fixture)) };
      if (row.privacy.phaseExposures || row.privacy.mesaExposures) throw new Error('Hidden-hand identity appeared in a rendered surface');
      row.phase = `${scenario}-${width}x${height}-phase.png`;
      row.mesa = `${scenario}-${width}x${height}-mesa.png`;
      await phase.mouse.move(0, 0); await mesa.mouse.move(0, 0);
      const phaseBefore = await phase.screenshot({ path: join(output, row.phase) });
      const mesaBefore = await mesa.screenshot({ path: join(output, row.mesa) });
      // Re-read after both screenshots: a capture straddling a state change is
      // not admitted as an equivalent initial pair.
      if (differences(phaseProjected, observe(await phaseObservation(phase))).length ||
          differences(mesaProjected, observe(await mesaObservation(mesa))).length) throw new Error('position changed while capturing the pair');
      // Record relationship separately: the bounds are structurally different
      // surfaces, so this is a diagnostic, not a claim of visual equivalence.
      try {
        const phaseZones = { own: await bounds(phase, '[data-testid="player-area-0"]'), opponent: await bounds(phase, '[data-testid="player-area-1"]') };
        const mesaZones = { own: await bounds(mesa, 'section[aria-label^="Tu campo de batalla"]'), opponent: await bounds(mesa, 'section[aria-label^="Campo de batalla"]') };
        row.geometry = { phase: phaseZones, mesa: mesaZones, differences: differences(zoneRelations(phaseZones), zoneRelations(mesaZones)) };
      } catch (error) { row.geometry = { error: String(error) }; }
      row.status = row.differences.length ? 'unmatched-observation'
        : row.geometry.error ? 'geometry-unavailable'
        : row.geometry.differences.length ? 'unmatched-zone-relations' : 'initial-projection-matches';
      // Inject faults at the observable boundary on live projections and DOM,
      // never into the engine or the upstream checkout. Restore each mutation.
      if (mutationMode && width === 390 && scenario === 'priority-empty' && !row.differences.length) {
        const legal = mesaProjected.legal;
        if (!legal.length || !fixtureSecrets(fixture).length || row.geometry.error) throw new Error('mutation fixture lacks action, secret or geometry');
        const missing = { ...mesaProjected, legal: legal.slice(1) };
        const duplicate = { ...mesaProjected, legal: [...legal, legal[0]].sort() };
        const actionMissing = differences(phaseProjected, missing).some(d => d.path === '$.legal');
        const actionDuplicated = differences(phaseProjected, duplicate).some(d => d.path === '$.legal');
        const staleCapture = compareInteraction({ selected: [], position: phaseProjected }, { selected: [], position: { ...mesaProjected, turn: mesaProjected.turn + 1 } }).length > 0;
        const secret = fixtureSecrets(fixture)[0];
        await mesa.evaluate(secret => { const n = document.createElement('span'); n.dataset.mirrorMutation = 'secret'; n.textContent = secret; document.body.append(n); }, secret);
        const leaked = detectSecretExposure(await renderedContent(mesa), [secret]) === 1;
        await mesa.locator('[data-mirror-mutation="secret"]').evaluate(n => n.remove());
        const own = mesa.locator('section[aria-label^="Tu campo de batalla"]');
        const oldStyle = await own.getAttribute('style');
        await own.evaluate(n => { n.style.position = 'fixed'; n.style.top = '0'; n.style.left = '0'; n.style.height = '20px'; });
        const moved = { ...row.geometry.mesa, own: await bounds(mesa, 'section[aria-label^="Tu campo de batalla"]') };
        const wrongZone = differences(zoneRelations(row.geometry.phase), zoneRelations(moved)).length > 0;
        await own.evaluate((n, oldStyle) => oldStyle === null ? n.removeAttribute('style') : n.setAttribute('style', oldStyle), oldStyle);
        row.mutations = { actionMissing, actionDuplicated, leaked, wrongZone, staleCapture,
          scope: 'Live projection and DOM probes; capture-position fault injected in projection, not a second screenshot.' };
        if (Object.values(row.mutations).slice(0, 5).some(v => v !== true)) throw new Error('one or more live-observation mutations escaped');
      }
      // Only begin an interaction after the engine-published initial projection
      // agrees. These two pointer clicks select and then cancel one attacker;
      // neither is an engine mutation and no randomness is consumed.
      if (!row.differences.length && scenario === 'declare-attackers') {
        const id = fixture.state.waiting_for.data.valid_attacker_ids[0];
        if (!Number.isInteger(id)) throw new Error('no attacker published');
        if ((await phaseSelection(phase)).length || (await mesaSelection(mesa)).length) throw new Error('unexpected existing attack selection');
        await phase.locator(`[data-permanent-card="${id}"]`).click();
        await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`).click();
        await phase.waitForFunction(async id => (await import('/src/stores/uiStore.ts')).useUiStore.getState().selectedAttackers.includes(id), id);
        await mesa.waitForFunction(async id => Object.hasOwn((await import('/src/lib/game/session.svelte.ts')).session.attacks, String(id)), id);
        await phase.mouse.move(0, 0); await mesa.mouse.move(0, 0);
        row.phaseSelected = `${scenario}-${width}x${height}-phase-selected.png`;
        row.mesaSelected = `${scenario}-${width}x${height}-mesa-selected.png`;
        const phaseAfter = await phase.screenshot({ path: join(output, row.phaseSelected) });
        const mesaAfter = await mesa.screenshot({ path: join(output, row.mesaSelected) });
        const pAfter = observe(await phaseObservation(phase));
        const mAfter = observe(await mesaObservation(mesa));
        const selectedDiff = compareInteraction({ selected: await phaseSelection(phase), position: pAfter }, { selected: await mesaSelection(mesa), position: mAfter });
        if (differences(phaseProjected, pAfter).length || differences(mesaProjected, mAfter).length) throw new Error('engine changed during draft selection');
        const feedback = compareFeedback(phaseBefore, phaseAfter, mesaBefore, mesaAfter);
        row.interaction = { kind: 'select-and-cancel-attacker', id, selectedDiff, feedback };
        if (selectedDiff.length) throw new Error('attack selections differ');
        if (feedback.phaseChanged && !feedback.mesaChanged) throw new Error('missing visual selection feedback');
        if (mutationMode && width === 390) {
          const otherId = fixture.state.waiting_for.data.valid_attacker_ids.find(value => value !== id);
          if (!Number.isInteger(otherId)) throw new Error('mutation needs a second attacker');
          await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${otherId}"]`).click();
          const incorrectSelection = compareInteraction({ selected: await phaseSelection(phase), position: pAfter },
            { selected: await mesaSelection(mesa), position: mAfter }).length > 0;
          await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${otherId}"]`).click();
          const restored = differences(await phaseSelection(phase), await mesaSelection(mesa)).length === 0;
          const injectedFeedback = compareFeedback(phaseBefore, phaseAfter, mesaBefore, mesaBefore);
          const missingTransition = injectedFeedback.phaseChanged && !injectedFeedback.mesaChanged;
          row.mutations = { incorrectSelection, restored, missingTransition,
            scope: 'Selection is an actual extra pointer action. Transition fault substitutes the observed before frame at the comparison boundary; it is not a disabled CSS animation.' };
          if (!incorrectSelection || !restored || !missingTransition) throw new Error('selection or transition mutation escaped');
        }
        await phase.locator(`[data-permanent-card="${id}"]`).click();
        await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`).click();
        await phase.waitForFunction(async id => !(await import('/src/stores/uiStore.ts')).useUiStore.getState().selectedAttackers.includes(id), id);
        await mesa.waitForFunction(async id => !Object.hasOwn((await import('/src/lib/game/session.svelte.ts')).session.attacks, String(id)), id);
        row.interaction.cancelled = (await phaseSelection(phase)).length === 0 && (await mesaSelection(mesa)).length === 0;
        if (!row.interaction.cancelled) throw new Error('attack selection did not cancel');
        // A complete declaration after cancellation. Capture the single worker
        // receipt before the AI can advance its own turn; compare only public
        // resulting facts because Mesa may hand the device to seat 1 afterwards.
        // Do not accidentally trigger either client's double-click inspection.
        await new Promise(resolve => setTimeout(resolve, 600));
        await phase.locator(`[data-permanent-card="${id}"]`).click();
        await mesa.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`).click();
        await phase.waitForFunction(async id => (await import('/src/stores/uiStore.ts')).useUiStore.getState().selectedAttackers.includes(id), id);
        await mesa.waitForFunction(async id => Object.hasOwn((await import('/src/lib/game/session.svelte.ts')).session.attacks, String(id)), id);
        await phase.getByRole('button', { name: /Confirmar atacantes/i }).click();
        await mesa.locator('[data-origin="draft"]').click();
        await phase.waitForFunction(() => window.__mirrorCombatTrace.length > 0, null, { timeout: 30000 });
        await mesa.waitForFunction(() => window.__mirrorCombatTrace.length > 0, null, { timeout: 30000 });
        const phaseTrace = await combatTrace(phase), mesaTrace = await combatTrace(mesa);
        const phaseRequests = await phase.evaluate(() => window.__mirrorCombatRequests.length);
        const mesaRequests = await mesa.evaluate(() => window.__mirrorCombatRequests.length);
        row.interaction.declaration = { phase: phaseTrace, mesa: mesaTrace, phaseRequests, mesaRequests };
        if (phaseTrace.length !== 1 || mesaTrace.length !== 1 || phaseRequests !== 1 || mesaRequests !== 1) throw new Error('declaration was not dispatched exactly once');
        const targets = fixture.state.waiting_for.data.valid_attack_targets_by_attacker?.[String(id)];
        if (!Array.isArray(targets) || targets.length !== 1) throw new Error('fixture does not have exactly one published attack target');
        const expected = { type: 'DeclareAttackers', data: { attacks: [[id, targets[0]]], bands: [] } };
        // Serde treats an omitted bands field and an explicit empty list alike.
        const normalizeDeclaration = action => ({ ...action, data: { ...action.data, bands: action.data?.bands ?? [] } });
        if (differences(expected, normalizeDeclaration(phaseTrace[0].request.action)).length || differences(expected, normalizeDeclaration(mesaTrace[0].request.action)).length || phaseTrace[0].request.actor !== 0 || mesaTrace[0].request.actor !== 0) throw new Error('declaration does not match the selected attacker and published target');
        if (!phaseTrace[0].accepted || !mesaTrace[0].accepted || !phaseTrace[0].result || !mesaTrace[0].result) throw new Error('declaration was not accepted or has no resulting state');
        const actionDiff = differences(normalizeDeclaration(phaseTrace[0].request.action), normalizeDeclaration(mesaTrace[0].request.action));
        const resultDiff = differences(phaseTrace[0].result, mesaTrace[0].result);
        if (!phaseTrace[0].result.attackers.some(a => a.id === id) || !mesaTrace[0].result.attackers.some(a => a.id === id)) throw new Error('accepted declaration did not record the selected attacker');
        row.interaction.declaration.differences = [...actionDiff, ...resultDiff];
        if (actionDiff.length || resultDiff.length) throw new Error('declared attack or immediate public result differs');
      }
      if (!row.differences.length && scenario === 'obligatory-decision') {
        const ids = fixture.state.waiting_for.data.eligible.slice(0, 2);
        if (ids.length !== 2 || fixture.state.waiting_for.data.required_count !== 2) throw new Error('keeper fixture must publish exactly two required choices');
        // Original Phase fans these three identical cards: the first two are
        // genuinely hit via their exposed left edge, not DOM-dispatched clicks.
        for (const id of ids) {
          await phase.locator(`[data-permanent-card="${id}"]`).click({ position: { x: 8, y: 60 }, timeout: 15000 });
          await mesa.locator(`section.battlefield [data-card-id="${id}"]`).click({ timeout: 15000 });
        }
        const selectedPhase = await phase.evaluate(async () => [...(await import('/src/stores/uiStore.ts')).useUiStore.getState().selectedCardIds]);
        const selectedMesa = await mesa.evaluate(async () => [...(await import('/src/lib/game/session.svelte.ts')).session.keepExactPick]);
        const selectedDiff = differences(selectedPhase, selectedMesa);
        if (selectedDiff.length || differences(ids, selectedPhase).length) throw new Error('direct keeper selection differs');
        row.phaseSelected = `${scenario}-${width}x${height}-phase-selected.png`;
        row.mesaSelected = `${scenario}-${width}x${height}-mesa-selected.png`;
        await phase.mouse.move(0, 0); await mesa.mouse.move(0, 0);
        await phase.screenshot({ path: join(output, row.phaseSelected) });
        await mesa.screenshot({ path: join(output, row.mesaSelected) });
        await phase.getByRole('button', { name: 'Confirm (2/2)', exact: true }).click();
        await mesa.locator('[data-board-choice] button.primary').click();
        await phase.waitForFunction(() => window.__mirrorCombatTrace.length > 0, null, { timeout: 30000 });
        await mesa.waitForFunction(() => window.__mirrorCombatTrace.length > 0, null, { timeout: 30000 });
        const phaseTrace = await combatTrace(phase), mesaTrace = await combatTrace(mesa);
        const phaseRequests = await phase.evaluate(() => window.__mirrorCombatRequests.length);
        const mesaRequests = await mesa.evaluate(() => window.__mirrorCombatRequests.length);
        if (phaseRequests !== 1 || mesaRequests !== 1 || phaseTrace.length !== 1 || mesaTrace.length !== 1) throw new Error('keeper choice did not dispatch exactly once');
        const expected = { type: 'ChooseKeptPermanents', data: { kept: ids } };
        const p = phaseTrace[0], m = mesaTrace[0];
        if (!p.accepted || !m.accepted || p.request.actor !== 0 || m.request.actor !== 0 || differences(expected, p.request.action).length || differences(expected, m.request.action).length) throw new Error('keeper action was not accepted with the selected identities');
        const resultDiff = differences(p.result, m.result);
        if (resultDiff.length || ids.some(id => !p.result.battlefield.includes(id)) || !p.result.graveyards[0].includes(fixture.state.waiting_for.data.eligible[2])) throw new Error('keeper result or sacrifice differs');
        row.interaction = { kind: 'choose-kept-permanents', selected: ids, selectedDiff, phaseTrace, mesaTrace, phaseRequests, mesaRequests, resultDiff };
      }
      if (errors.length) throw new Error(errors.join('; '));
    } catch (error) {
      row.status = 'error'; row.error = String(error); row.errors = errors;
    } finally { await context.close(); }
  }
} finally {
  await browser.close();
  const report = { pin, mesaCommit, mesaDirty, ciRunId: process.env.GITHUB_RUN_ID ?? null, originalProvenance, hashes, browser: browser.version(), conditions: { theme: 'dark', locale: 'es-419', phaseLanguage: 'es', log: 'closed', remoteArt: false, phaseBackground: 'air_angelic_sky', mesaBackground: 'practice/white', phaseMode: 'ai', viewer: 0 },
    limitations: 'Only the projected initial state and published actions are compared. Mesa WASM and fixture manifests pass content-addressed CI provenance checks; the original binary hash records identity, while its compilation provenance requires the workflow run. For matching attacker projections the harness attempts selection, cancellation and one declaration; for the keeper fixture it compares selected IDs and the immediate engine receipt including the sacrificed card; no later AI continuation, random consequence, meaningful animation or visual equality is certified. Original loads the state without the scenario seed; do not treat subsequent random actions as equivalent.', results: rows };
  await writeFile(join(output, 'manifest.json'), JSON.stringify(report, null, 2));
  const escape = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
  const sections = rows.map(r => `<section><h2>${escape(r.scenario)} · ${r.viewport.width}×${r.viewport.height}</h2><p>${escape(r.status)}</p>${r.error ? `<pre>${escape(r.error)}</pre>` : ''}${r.differences?.length ? `<pre>${escape(JSON.stringify(r.differences, null, 2))}</pre>` : ''}<details><summary>Geometría, privacidad y acciones</summary><pre>${escape(JSON.stringify({ geometry: r.geometry, privacy: r.privacy, interaction: r.interaction, mutations: r.mutations }, null, 2))}</pre></details>${r.phase && r.mesa ? `<div class="pair"><figure><figcaption>Phase original · inicial</figcaption><img loading="lazy" src="${escape(r.phase)}"></figure><figure><figcaption>Mesa Svelte · inicial</figcaption><img loading="lazy" src="${escape(r.mesa)}"></figure></div>` : ''}${r.phaseSelected && r.mesaSelected ? `<div class="pair"><figure><figcaption>Phase · selección</figcaption><img loading="lazy" src="${escape(r.phaseSelected)}"></figure><figure><figcaption>Mesa · selección</figcaption><img loading="lazy" src="${escape(r.mesaSelected)}"></figure></div>` : ''}</section>`).join('\n');
  await writeFile(join(output, 'index.html'), `<!doctype html><html lang="es"><meta charset="utf-8"><title>Phase Mirror · estado inicial</title><style>body{font:16px system-ui;background:#121923;color:#f1f5f9;margin:2rem}section{border-top:1px solid #64748b;padding:1rem 0}.pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}figure{margin:0}img{width:100%}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>Phase Mirror · observación inicial</h1><p>${escape(report.limitations)}</p><p>Pin: ${pin}. Los artefactos sin proyección equivalente no son comparaciones válidas.</p>${sections}</html>`);
}
console.log(JSON.stringify(rows, null, 2));
if (rows.some(r => r.status !== 'initial-projection-matches') || (mutationMode && (!rows.some(r => r.scenario === 'priority-empty' && r.mutations) || !rows.some(r => r.scenario === 'declare-attackers' && r.mutations)))) process.exitCode = 1;
