// Visual comparison of one private, Phase-generated position. The fixture is
// supplied externally because it contains both players' hidden zones. Screenshots
// show only seat 0; this is evidence of rendering, not a parity assertion.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { release, platform, arch } from 'node:os';
import { observe, differences } from './compare.mjs';
import { openPhaseLocal } from './phase-local.mjs';
const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const fixturePath = process.env.PHASE_DEVELOPED_FIXTURE;
if (!fixturePath) throw new Error('PHASE_DEVELOPED_FIXTURE is required');
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-developed-visual');
const theme = process.env.PHASE_MIRROR_THEME ?? 'dark';
if (!['dark', 'light'].includes(theme)) throw new Error('PHASE_MIRROR_THEME must be dark or light');
const viewports = process.env.PHASE_MIRROR_VIEWPORTS
  ? JSON.parse(process.env.PHASE_MIRROR_VIEWPORTS)
  : [{width:1440,height:900},{width:390,height:844},{width:320,height:844}];
if (!Array.isArray(viewports) || !viewports.length || viewports.some(v => !Number.isInteger(v.width) || !Number.isInteger(v.height) || v.width < 200 || v.height < 200)) throw new Error('Invalid viewport list');
if (new Set(viewports.map(v=>`${v.width}x${v.height}`)).size !== viewports.length) throw new Error('Duplicate viewport');
const productivePin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
// Explicitly opt in to a newer oracle while the product still runs an older
// engine. The report records both identities; public diffs in this mode are
// observations across engines, never a semantic-parity assertion.
const pin = process.env.PHASE_MIRROR_ORACLE_COMMIT ?? productivePin;
if (!/^[0-9a-f]{40}$/.test(pin)) throw new Error('Invalid Phase oracle commit');
if (execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], {encoding:'utf8'}).trim() !== pin) throw new Error('Wrong Phase checkout');
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], {stdio:'inherit'});
execFileSync('bun', ['run', 'phase:audit'], {stdio:'inherit'});
// If the working bridge has changed, verify the exact binary against an
// explicitly supplied clean baseline rather than pretending it was rebuilt.
const baseline = resolve(process.env.MESA_WASM_BASELINE ?? '.');
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], {stdio:'inherit', cwd:baseline});
const hashFile = async path => createHash('sha256').update(await readFile(path)).digest('hex');
const wasmHash = await hashFile('static/wasm-e2e/mtg_engine_wasm_e2e.wasm');
if (wasmHash !== await hashFile(join(baseline,'static/wasm-e2e/mtg_engine_wasm_e2e.wasm'))) throw new Error('Mesa WASM differs from verified baseline');
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw new Error('Missing Phase provenance');
const mesaHead = execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const mesaTree = execFileSync('git',['rev-parse','HEAD^{tree}'],{encoding:'utf8'}).trim();
if (process.env.MIRROR_EXPECTED_HEAD && mesaHead !== process.env.MIRROR_EXPECTED_HEAD) throw new Error('Wrong candidate checkout');
if (process.env.MIRROR_EXPECTED_HEAD && execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()) throw new Error('Candidate checkout is not clean');
const phaseWasmSha256 = await hashFile(join(phaseDir, 'client/src/wasm/engine_wasm_bg.wasm'));
const wasmManifest = JSON.parse(await readFile('static/wasm-e2e/manifest.json','utf8'));
const runtime = {node:process.version,os:platform(),arch:arch(),kernel:release(),runnerImage:process.env.ImageVersion ?? null,
  mesaLockSha256:await hashFile('bun.lock'),phaseLockSha256:await hashFile(join(phaseDir,'client/pnpm-lock.yaml'))};
const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes);
const waitingType = fixture.state.waiting_for.type;
if ((fixture.state.waiting_for.data?.player ?? fixture.state.priority_player) !== 0) throw new Error('Position must be actionable by seat 0');
const database = {...JSON.parse(await readFile('static/data/cards.json','utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json','utf8'))};
await mkdir(output,{recursive:true});
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
// Include untracked sources (git diff alone omits them). Ignore generated files
// under Git's ignore rules; the separately verified WASM has its own hash.
const workspaceHash = async () => {
  const hash=createHash('sha256');
  hash.update(execFileSync('git',['diff','--binary','HEAD'],{maxBuffer:64*1024*1024}));
  const untracked=execFileSync('git',['ls-files','--others','--exclude-standard','-z']).toString().split('\0').filter(Boolean).sort();
  for(const path of untracked) { hash.update('\0'+path+'\0'); hash.update(await readFile(path)); }
  return hash.digest('hex');
};
const sourceHash = await workspaceHash();
const report = {pin, productivePin, crossVersion:pin !== productivePin, phaseWasmSha256, phaseReferenceRun:provenance.referenceRun, runtime, waitingType, mesaServerSource: process.env.MESA_SERVER_SOURCE ?? 'working tree (same checkout as runner)', measurement: {theme, phaseTheme: 'upstream-default', artwork:'blocked', locale:'es-419', reducedMotion:true}, workspaceSha256:sourceHash, mesaCommit:mesaHead, mesaTree, mesaDirty:Boolean(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()), fixtureSha256:createHash('sha256').update(bytes).digest('hex'), mesaWasmSha256:wasmHash, mesaWasmInputKey:wasmManifest.inputKey, wasmBaseline:baseline === process.cwd() ? 'working tree' : 'external verified baseline', browser:browser.version(), limitations:'Fixture origin must be verified separately; seat 0 only. Remote artwork blocked. Phase uses its upstream default appearance; Mesa theme is recorded. An external baseline WASM may not include local Rust changes. When oracle and productive pins differ, state and results cross engine versions and cannot certify semantic parity. Captures may contain private hand data; do not publish without redaction. This is not a parity assertion.', rows:[]};
try {
 for (const viewport of viewports) {
  const row={viewport,status:'error',attempts:[]}; report.rows.push(row);
  for(let attempt=1; attempt<=3; attempt++) {
  let stage='context';
  const context=await browser.newContext({viewport,locale:'es-419',colorScheme:theme,reducedMotion:'reduce',serviceWorkers:'block',hasTouch:viewport.width<640});
  try {
   await context.route('**/api.scryfall.com/**',r=>r.abort()); await context.route('**/cards.scryfall.io/**',r=>r.abort());
   const phase=await context.newPage(), mesa=await context.newPage();
   // Phase's home navigation overlaps its import control on narrow viewports.
   // Import in a desktop-sized page, then resize the real game before measuring.
   await phase.setViewportSize({width:1440,height:900});
   await phase.route('**/card-data.json',r=>r.fulfill({json:database})); await phase.route('**/scryfall-data.json',r=>r.fulfill({json:{}})); await phase.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
   await phase.addInitScript(()=>localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',logPanelLastChoice:'closed',boardBackground:'air_angelic_sky',animationSpeedMultiplier:0,nativeEngineEnabled:false,priorityPassingMode:'FullControl'}})));
   await mesa.addInitScript((theme)=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:theme',theme);localStorage.setItem('mesa:handoffMode','turn');}, theme);
   await mesa.route('**/e2e-scenarios/mirror-developed.json',r=>r.fulfill({json:{...fixture,id:'mirror-developed'}}));
   stage='Phase admitted local restore'; await openPhaseLocal(phase, phaseUrl, fixture.state);
   await phase.setViewportSize(viewport);
   await phase.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
   stage='Mesa restore'; await mesa.goto(`${mesaUrl}/?e2e-scenario=mirror-developed`,{waitUntil:'domcontentloaded'});
   await mesa.locator('.app[data-busy="false"]').waitFor({timeout:90000});
   await mesa.waitForFunction(expected => document.querySelector('.app')?.getAttribute('data-waiting') === expected, waitingType, {timeout:90000});
   await mesa.waitForFunction(()=>document.querySelector('.app')?.getAttribute('data-priority-sync-pending')==='false',null,{timeout:30000});
   stage='measure'; const po=await phase.evaluate(async()=>{const s=(await import('/src/stores/gameStore.ts')).useGameStore.getState();return JSON.parse(JSON.stringify({state:s.gameState,viewer:0,legalActions:s.legalActions,byObject:s.legalActionsByObject}));});
   const mo=await mesa.evaluate(async()=>{const s=(await import('/src/lib/game/session.svelte.ts')).session.snapshot;return JSON.parse(JSON.stringify({state:s.state,viewer:s.viewer,legalActions:s.legal.actions,byObject:s.legal.by_object}));});
   row.publicDifferences=differences(observe(po),observe(mo));
   row.phaseGroups = await phase.evaluate(async () => {
    const s=(await import('/src/stores/gameStore.ts')).useGameStore.getState();
    const {buildPlayerBattlefieldView}=await import('/src/viewmodel/gameStateView.ts');
    const {usePreferencesStore}=await import('/src/stores/preferencesStore.ts');
    const showOwnerPrintings=usePreferencesStore.getState().showOwnerPrintings;
    return [0,1].map(p => {const view=buildPlayerBattlefieldView(s.gameState,p,showOwnerPrintings); return Object.fromEntries(['creatures','lands','support','planeswalkers','other'].map(k=>[k,view[k].map(g=>g.ids)]));});
   });
   row.mesaGroups = await mesa.evaluate(() => [0,1].map(p => {
    const side = p === 0 ? 'player' : 'opponent';
    const area=document.querySelector(`section.battlefield[data-side="${side}"]`);
    return Object.fromEntries(['creatures','lands','support'].map(k=>[k,[...(area?.querySelectorAll(`[data-zone="${k}"] [data-group-ids]`) ?? [])].map(g=>g.getAttribute('data-group-ids').split(' ').map(Number))]));
   }));
   // Measure public permanent identity, not DOM index or a representative's
   // legality. Collapsed Phase/Mesa cards can cover several public IDs.
   const geometry = async (page, kind) => page.evaluate(kind => {
    const output={};
    const rectOf=el=>{const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
     const hit=document.elementFromPoint(x,y); return {cx:x/innerWidth,cy:y/innerHeight,w:r.width/innerWidth,h:r.height/innerHeight,
      visible:r.width>0 && r.height>0 && r.right>0 && r.bottom>0 && r.left<innerWidth && r.top<innerHeight,
      centerHittable:Boolean(hit && (el===hit || el.contains(hit)))};};
    if(kind==='phase') {
     for(const el of document.querySelectorAll('[data-testid^="player-area-"] [data-object-id]')) {
      const ids=(el.getAttribute('data-grouped-ids') ?? el.getAttribute('data-object-id') ?? '').split(' ').filter(Boolean);
      for(const id of ids) output[id]=rectOf(el);
     }
    } else {
     for(const group of document.querySelectorAll('section.battlefield [data-group-ids]')) {
      const ids=(group.getAttribute('data-group-ids') ?? '').split(' ').filter(Boolean);
      for(const id of ids) {const el=group.querySelector(`[data-card-id="${id}"]`) ?? group.querySelector('[data-card-id]'); if(el) output[id]=rectOf(el);}
     }
    }
    return output;
   },kind);
   const phaseGeometry=await geometry(phase,'phase'), mesaGeometry=await geometry(mesa,'mesa');
   const publicIds=po.state.battlefield.map(String);
   const matched=publicIds.filter(id=>phaseGeometry[id] && mesaGeometry[id]);
   const delta=matched.map(id=>({id, ...Object.fromEntries(['cx','cy','w','h'].map(k=>[k,Math.abs(phaseGeometry[id][k]-mesaGeometry[id][k])])),
    visibilityMismatch:phaseGeometry[id].visible!==mesaGeometry[id].visible,
    centerHitMismatch:phaseGeometry[id].centerHittable!==mesaGeometry[id].centerHittable}));
   const percentile=(values, p)=>{const v=[...values].sort((a,b)=>a-b);return v.length ? v[Math.ceil(p*v.length)-1] : null;};
   // Only publish battlefield IDs: Phase's player-area selector can also see
   // private-zone elements. The full intermediate maps must not leave CI.
   const publicGeometry = map => Object.fromEntries(publicIds.filter(id=>map[id]).map(id=>[id,map[id]]));
   row.geometry={phase:publicGeometry(phaseGeometry),mesa:publicGeometry(mesaGeometry),matched:matched.length,total:publicIds.length,
    missing:publicIds.filter(id=>!phaseGeometry[id] || !mesaGeometry[id]),
    meanAbsolute:matched.length ? Object.fromEntries(['cx','cy','w','h'].map(k=>[k,delta.reduce((sum,d)=>sum+d[k],0)/matched.length])) : null,
    p95Absolute:matched.length ? Object.fromEntries(['cx','cy','w','h'].map(k=>[k,percentile(delta.map(d=>d[k]),.95)])) : null,
    maxAbsolute:matched.length ? Object.fromEntries(['cx','cy','w','h'].map(k=>[k,Math.max(...delta.map(d=>d[k]))])) : null,
    visibilityMismatches:delta.filter(d=>d.visibilityMismatch).length,centerHitMismatches:delta.filter(d=>d.centerHitMismatch).length};
   const prefix=`${viewport.width}x${viewport.height}`;
   await phase.mouse.move(0,0); await mesa.mouse.move(0,0);
   await Promise.all([phase,mesa].map(p=>p.evaluate(async()=>{await document.fonts.ready; await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));})));
   await phase.screenshot({path:join(output,`${prefix}-phase.png`),animations:'disabled'});
   await mesa.screenshot({path:join(output,`${prefix}-mesa.png`),animations:'disabled'});
   const poAfter=await phase.evaluate(async()=>{const s=(await import('/src/stores/gameStore.ts')).useGameStore.getState();return JSON.parse(JSON.stringify({state:s.gameState,viewer:0,legalActions:s.legalActions,byObject:s.legalActionsByObject}));});
   const moAfter=await mesa.evaluate(async()=>{const s=(await import('/src/lib/game/session.svelte.ts')).session.snapshot;return JSON.parse(JSON.stringify({state:s.state,viewer:s.viewer,legalActions:s.legal.actions,byObject:s.legal.by_object}));});
   if(differences(observe(po),observe(poAfter)).length || differences(observe(mo),observe(moAfter)).length) throw new Error('Public observation changed during capture');
   row.images=[`${prefix}-phase.png`,`${prefix}-mesa.png`];
   row.imageSha256=await Promise.all(row.images.map(image=>hashFile(join(output,image))));
   row.status='captured'; delete row.error;
  } catch(e){row.error=String(e); row.attempts.push({attempt,stage,error:row.error}); console.error(`${viewport.width}x${viewport.height} attempt ${attempt}, ${stage}: ${row.error}`);} finally {await context.close();}
  if(row.status==='captured') break;
  }
 }
} finally {
 await browser.close();
 report.workspaceSha256After=await workspaceHash();
 report.sourceChanged=report.workspaceSha256After!==sourceHash;
 report.fixtureSha256After=await hashFile(fixturePath);
 report.fixtureChanged=report.fixtureSha256After!==report.fixtureSha256;
 await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
}
if(report.sourceChanged || report.fixtureChanged || report.rows.some(r=>r.status!=='captured')) process.exitCode=1;
