// Standard/Standard, no FullControl: one genuine-game priority window for the
// SAME locally authorized seat. The engine-generated bound pass in Phase and
// Mesa's PassPriority are observed at their actual Worker boundaries.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { differences, observe } from './compare.mjs';

const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror-standard');
const fixturePath = 'tests/e2e/fixtures/genuine-standard-priority.json';
const fixtureBytes = await readFile(fixturePath), fixture = JSON.parse(fixtureBytes);
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== pin) throw new Error('Incorrect Phase checkout');
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], {stdio:'inherit'});
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], {stdio:'inherit'});
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw new Error('Phase engine provenance missing');
const database = { ...JSON.parse(await readFile('static/data/cards.json', 'utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json', 'utf8')) };
await mkdir(output, {recursive:true});
const sha = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const report = { phaseCommit:pin, phaseProvenance:provenance,
  mesaCommit:execFileSync('git', ['rev-parse', 'HEAD'], {encoding:'utf8'}).trim(),
  mesaDirty:Boolean(execFileSync('git', ['status', '--porcelain'], {encoding:'utf8'}).trim()),
  fixture:fixturePath, hashes:{fixture:createHash('sha256').update(fixtureBytes).digest('hex'), phaseEngine:await sha(join(phaseDir,'client/src/wasm/engine_wasm_bg.wasm')), mesaEngine:await sha('static/wasm-e2e/mtg_engine_wasm_e2e.wasm')},
  limitations:'One engine-recommended actor-0 window from a synthetic genuine game. Phase local authorizes seat 0; Mesa hotseat changes to seat 1 and requires handoff. Post-pass comparison is a filtered seat-1 engine observation, not matching UI perspectives. Does not establish seat-1 Standard parity, later priority windows, randomness, or visual parity. The preflight uses isolated engines; actual automation is observed separately at Worker boundaries.', status:'error' };
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
  const context = await browser.newContext({viewport:{width:390,height:844},locale:'es-419',serviceWorkers:'block'});
  const phase = await context.newPage(), mesa = await context.newPage();
  const errors=[];
  for (const page of [phase,mesa]) {
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      window.__priorityTrace = [];
      const Native = window.Worker;
      window.Worker = class extends Native {
        constructor(...args) {
          super(...args); this.pending = new Map();
          this.addEventListener('message', ({data}) => {
            // The offer is engine-published; verify the submitted interaction
            // matches it rather than guessing semantics from an opaque ID.
            const walk = (value, depth=0) => {
              if (!value || typeof value !== 'object' || depth > 12) return;
              if (value.pass_submission) window.__priorityTrace.push({offer:value.pass_submission});
              for (const [key, child] of Object.entries(value)) if (key !== 'objects' && child && typeof child === 'object') walk(child, depth+1);
            };
            walk(data);
            const entry = this.pending.get(data?.id); if (!entry) return;
            const p=data.data, m=data.reply;
            entry.accepted=p ? p.kind==='completed' && p.outcome?.status==='applied' && p.pair?.kind==='read' : m?.ok===true;
            this.pending.delete(data.id);
          });
        }
        postMessage(message, transfer) {
          const command=message?.request?.command;
          const action=command?.kind==='action' ? command.action : message?.op===2 ? message.payload?.action : null;
          const interaction=command?.kind==='interaction' ? command.submission : null;
          if (action || interaction) {
            const entry={actor:command?.actor ?? message.payload?.actor, action, interaction};
            this.pending.set(message.id,entry); window.__priorityTrace.push(entry);
          }
          if (transfer === undefined) super.postMessage(message); else super.postMessage(message,transfer);
        }
      };
    });
  }
  await phase.route('**/card-data.json', r => r.fulfill({json:database}));
  await phase.route('**/scryfall-data.json', r => r.fulfill({json:{}}));
  await phase.route('**/scryfall-sets.json', r => r.fulfill({json:{}}));
  await context.route('**/api.scryfall.com/**', r => r.abort());
  await phase.addInitScript(() => localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',priorityPassingMode:'Standard',phaseStops:[],animationSpeedMultiplier:1,nativeEngineEnabled:false}})));
  await mesa.addInitScript(() => localStorage.setItem('mesa:priorityPreferences',JSON.stringify({'0':{mode:'Standard',stops:{}},'1':{mode:'Standard',stops:{}}})));
  await phase.goto(phaseUrl,{waitUntil:'domcontentloaded'}); await mesa.goto(mesaUrl,{waitUntil:'domcontentloaded'});
  const preP=await phase.evaluate(async f => {
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts'); const a=new WasmAdapter(); await a.initialize(); await a.restoreState(f.state,'external');
    const r=await a.getViewerSnapshot(0), legal=await a.getLegalActionsForViewer(0); a.dispose();
    return {state:r.state,viewer:0,legalActions:r.actions,byObject:r.legalActionsByObject,recommended:legal.autoPassRecommended,hasBoundPass:!!r.state.derived?.pass_submission};
  },fixture);
  const preM=await mesa.evaluate(async f => {
    history.replaceState(null,'','/?e2e-scenario=standard-compare');
    const {EngineClient}=await import('/src/lib/engine/client.ts'); const a=new EngineClient(); const s=await a.e2eScenario(f); a.terminate();
    if (!s.ok) throw new Error('Mesa fixture restore failed');
    return {state:s.state,viewer:s.viewer,legalActions:s.legal.actions,byObject:s.legal.by_object,recommended:s.auto_pass_recommended};
  },fixture);
  report.beforeDiff=differences(observe(preP),observe(preM));
  if (report.beforeDiff.length || !preP.recommended || !preM.recommended || !preP.hasBoundPass || preP.state.waiting_for.type!=='Priority' || preP.state.priority_player!==0) throw new Error('Preflight is not an equivalent recommended actor-0 window');
  // Use Phase's own persistence service and local resume, avoiding import UI's
  // automatic vs-AI start. No game-state field is rewritten by the runner.
  const gameId=await phase.evaluate(async f => { const id=crypto.randomUUID(); const {saveGame}=await import('/src/services/gamePersistence.ts'); await saveGame(id,f.state); return id; },fixture);
  await mesa.route('**/e2e-scenarios/standard-compare.json', r => r.fulfill({json:{...fixture,id:'standard-compare'}}));
  await phase.goto(`${phaseUrl}/game/${gameId}?mode=local`,{waitUntil:'domcontentloaded'});
  await mesa.goto(`${mesaUrl}/?e2e-scenario=standard-compare`,{waitUntil:'domcontentloaded'});
  await phase.waitForFunction(() => window.__priorityTrace.some(e => e.interaction && e.accepted === true),null,{timeout:45000});
  await mesa.waitForFunction(() => window.__priorityTrace.some(e => e.action?.type==='PassPriority' && e.accepted===true),null,{timeout:45000});
  const pt=await phase.evaluate(() => window.__priorityTrace), mt=await mesa.evaluate(() => window.__priorityTrace);
  const bound=pt.filter(e=>e.interaction), pass=mt.filter(e=>e.action?.type==='PassPriority');
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const offeredBefore=bound.length===1 && pt.slice(0,pt.indexOf(bound[0])).some(e=>e.offer && same(e.offer,bound[0].interaction));
  const settings = trace => ['SetPhaseStops','SetPriorityPassingMode'].every(type => trace.some(e => e.actor===0 && e.accepted===true && e.action?.type===type && (type==='SetPhaseStops' ? e.action.data?.stops?.length===0 : e.action.data?.mode==='Standard')));
  if (bound.length!==1 || pass.length!==1 || !offeredBefore || bound[0].actor!==0 || pass[0].actor!==0 || !bound[0].accepted || !pass[0].accepted || !settings(pt) || !settings(mt)) throw new Error('Pass or Standard preference synchronization mismatch');
  const pState=await phase.evaluate(async () => { const g=(await import('/src/stores/gameStore.ts')).useGameStore.getState(); const u=(await import('/src/stores/uiStore.ts')).useUiStore.getState(); const p=(await import('/src/stores/preferencesStore.ts')).usePreferencesStore.getState(); const r=await g.adapter.getViewerSnapshot(1); return {config:{gameMode:g.gameMode,fullControl:u.fullControl,mode:p.priorityPassingMode,stops:p.phaseStops},observation:{state:r.state,viewer:1,legalActions:r.actions,byObject:r.legalActionsByObject}}; });
  const mState=await mesa.evaluate(async () => { const s=(await import('/src/lib/game/session.svelte.ts')).session; const r=s.snapshot; return {config:{fullControlSeats:s.fullControlSeats,preferences:s.priorityPreferences,handoff:s.needsHandoff},observation:{state:r.state,viewer:r.viewer,legalActions:r.legal.actions,byObject:r.legal.by_object}}; });
  if (pState.config.gameMode!=='local' || pState.config.fullControl || pState.config.mode!=='Standard' || pState.config.stops.length || mState.config.fullControlSeats.length || mState.config.preferences['0']?.mode!=='Standard' || Object.keys(mState.config.preferences['0']?.stops ?? {}).length || !mState.config.handoff || mState.observation.viewer!==1) throw new Error('Client mode or privacy handoff differs from tested contract');
  report.afterDiff=differences(observe(pState.observation),observe(mState.observation));
  if (pState.observation.state.waiting_for?.type !== 'Priority' || pState.observation.state.priority_player !== 1 || report.afterDiff.length) throw new Error('Post-pass seat-1 projections or priority differ');
  if (errors.length) throw new Error(`Page errors: ${errors.join('; ')}`);
  report.result={initialActor:0,recommendation:{phase:true,mesa:true},phaseBoundPassOfferedAndAccepted:true,mesaPassPriorityAccepted:true,phasePasses:bound.length,mesaPasses:pass.length,postPriority:1,phaseConfig:pState.config,mesaConfig:mState.config};
  report.status='one-standard-window-matched';
  await context.close();
} catch (error) { report.error=String(error?.stack ?? error); }
finally { await browser.close(); await writeFile(join(output,'manifest.json'),JSON.stringify(report,null,2)+'\n'); }
console.log(JSON.stringify(report,null,2));
if (report.status!=='one-standard-window-matched') process.exitCode=1;
