// Dynamic, paired observation of stack-panel gestures on the same
// synthetic GameScenario position with Phase-authored casts. This is NOT a resolution or parity test.
// Uses the existing Phase admission and Mesa restore paths. Videos and reports
// may contain hands: use only a synthetic fixture and review before publication.
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openPhaseLocal } from './phase-local.mjs';

const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/stack-motion');
const fixturePath = process.env.PHASE_STACK_FIXTURE ?? 'static/e2e-scenarios/priority-long-stack.json';
const ffmpeg = process.env.FFMPEG_PATH ?? 'ffmpeg';
const theme = process.env.PHASE_MIRROR_THEME ?? 'dark';
if (!['dark','light'].includes(theme)) throw Error('Invalid theme');
const viewports = process.env.PHASE_MIRROR_VIEWPORTS ? JSON.parse(process.env.PHASE_MIRROR_VIEWPORTS) : [{width:1440,height:900},{width:390,height:844},{width:844,height:390}];
const sha = b => createHash('sha256').update(b).digest('hex');
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
if (execFileSync('git',['-C',phaseDir,'rev-parse','HEAD'],{encoding:'utf8'}).trim() !== pin) throw Error('Wrong Phase checkout');
execFileSync('git',['-C',phaseDir,'diff','--exit-code'],{stdio:'inherit'});
const provenance = JSON.parse(await readFile(join(phaseDir,'client/src/wasm/mirror-provenance.json'),'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw Error('Wrong Phase WASM provenance');
execFileSync('bun',['scripts/engine-cache.ts','verify','--kind','wasm-e2e','--dir','static/wasm-e2e','--require-ci'],{stdio:'inherit'});
const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes);
if (fixture.id !== 'priority-long-stack' || fixture.state.players.some(p => p.hand.length)) throw Error('Expected the synthetic, empty-hand long-stack fixture');
const cards = {...JSON.parse(await readFile('static/data/cards.json','utf8')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json','utf8'))};
await mkdir(output,{recursive:true});
const workspaceHash = async () => {
  const hash=createHash('sha256');
  hash.update(execFileSync('git',['diff','--binary','HEAD'],{maxBuffer:64*1024*1024}));
  const paths=execFileSync('git',['ls-files','--others','--exclude-standard','-z']).toString().split('\0').filter(Boolean).sort();
  for(const path of paths) { hash.update('\0'+path+'\0'); hash.update(await readFile(path)); }
  return hash.digest('hex');
};
const sourceHash = await workspaceHash();
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
const report = {pin, fixtureSha256:sha(bytes), phaseWasmSha256:sha(await readFile(join(phaseDir,'client/src/wasm/engine_wasm_bg.wasm'))), phaseReferenceRun:provenance.referenceRun, mesaWasmSha256:sha(await readFile('static/wasm-e2e/mtg_engine_wasm_e2e.wasm')), mesaCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), mesaDirty:!!execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(), workspaceSha256:sourceHash, browser:browser.version(), settings:{locale:'es-419',theme,phaseTheme:'upstream-default',artwork:'blocked',motion:'normal'}, rows:[], limitations:'Synthetic empty-hand GameScenario, Phase-authored casts. The capture compares collapse/expand only, not resolution or action equivalence. Playwright records independently; alignment uses colored frame markers inserted only during capture (magenta collapse, cyan expand). Each gesture is a real browser click; independent video frames are aligned to the first marker at 25 fps, not to an engine clock. Phase and Mesa WASM are distinct bridge builds from the same pinned engine. Review videos; they do not certify parity.'};
try {
  for (const viewport of viewports) {
    const phaseContext = await browser.newContext({viewport:{width:1440,height:900},locale:'es-419',colorScheme:theme,reducedMotion:'no-preference',recordVideo:{dir:join(output,'raw-phase'),size:{width:viewport.width,height:viewport.height}}});
    const mesaContext = await browser.newContext({viewport,locale:'es-419',colorScheme:theme,reducedMotion:'no-preference',recordVideo:{dir:join(output,'raw-mesa'),size:{width:viewport.width,height:viewport.height}}});
    try {
      for (const context of [phaseContext,mesaContext]) { await context.route('**/api.scryfall.com/**',r=>r.abort()); await context.route('**/cards.scryfall.io/**',r=>r.abort()); }
      const phase=await phaseContext.newPage();
      const mesa=await mesaContext.newPage();
      await phase.route('**/card-data.json',r=>r.fulfill({json:cards})); await phase.route('**/scryfall-data.json',r=>r.fulfill({json:{}})); await phase.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
      await phase.addInitScript(()=>localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',logPanelLastChoice:'closed',boardBackground:'air_angelic_sky',nativeEngineEnabled:false,priorityPassingMode:'FullControl'}})));
      await mesa.addInitScript(theme=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:theme',theme);localStorage.setItem('mesa:handoffMode','turn');},theme);
      await mesa.route('**/e2e-scenarios/mirror-developed.json',r=>r.fulfill({json:{...fixture,id:'mirror-developed'}}));
      await openPhaseLocal(phase,phaseUrl,fixture.state); await phase.setViewportSize(viewport);
      await mesa.goto(`${mesaUrl}/?e2e-scenario=mirror-developed`,{waitUntil:'domcontentloaded'});
      await mesa.locator('.app[data-waiting="Priority"][data-busy="false"]').waitFor({timeout:90000});
      await mesa.waitForFunction(()=>document.querySelector('.app')?.getAttribute('data-priority-sync-pending')==='false');
      await phase.getByTestId('stack-panel').waitFor(); await mesa.locator('.stack[data-count="11"]').waitFor();
      await Promise.all([phase.mouse.move(0,0),mesa.mouse.move(0,0)]);
      // A stable common starting position precedes both recorded gestures.
      const publicState = async (page,kind)=>page.evaluate(async kind=>{
        const s=kind==='phase'?(await import('/src/stores/gameStore.ts')).useGameStore.getState().gameState:(await import('/src/lib/game/session.svelte.ts')).session.snapshot.state;
        return {stack:s.stack.map(e=>e.id),priority:s.priority_player,waiting:s.waiting_for.type,life:s.players.map(p=>p.life)};
      },kind);
      const before=await Promise.all([publicState(phase,'phase'),publicState(mesa,'mesa')]);
      if(JSON.stringify(before[0])!==JSON.stringify(before[1])) throw Error('Different initial public state');
      // Capture-only visual timing marker: it is outside the stack and takes
      // no input. Its first colored frame aligns each gesture in the two videos.
      await Promise.all([phase,mesa].map(p=>p.evaluate(()=>{
        let index=0;
        document.addEventListener('click',()=>{
          const marker=document.createElement('div');
          marker.style.cssText=`position:fixed;z-index:2147483647;left:0;top:0;width:16px;height:16px;pointer-events:none;background:${index++ === 0 ? '#ff00ff' : '#00ffff'}`;
          document.body.appendChild(marker); setTimeout(()=>marker.remove(),250);
        },true);
      })));
      const origin=performance.now(); await new Promise(r=>setTimeout(r,800));
      const collapse=performance.now(); await Promise.all([phase.getByRole('button',{name:'Contraer el panel de la pila'}).click(),mesa.getByRole('button',{name:'Contraer pila'}).click()]);
      await new Promise(r=>setTimeout(r,1500));
      const expand=performance.now(); await Promise.all([phase.getByTestId('stack-collapsed-tab').click(),mesa.getByRole('button',{name:/Expandir pila/}).click()]);
      await new Promise(r=>setTimeout(r,1500));
      const after=await Promise.all([publicState(phase,'phase'),publicState(mesa,'mesa')]);
      if(JSON.stringify(before)!==JSON.stringify(after)) throw Error('A display gesture changed a public engine position');
      const end=performance.now();
      const pv=phase.video(),mv=mesa.video();
      await Promise.all([phaseContext.close(),mesaContext.close()]);
      const phasePath=await pv.path(),mesaPath=await mv.path();
      const markerTimes = path => {
        const pixels = execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-i',path,'-vf','fps=25,crop=4:4:4:4,scale=1:1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1024*1024});
        const found={collapse:null,expand:null};
        for(let i=0;i+2<pixels.length;i+=3) {
          const [r,g,b]=pixels.subarray(i,i+3), t=i/3/25;
          if(found.collapse===null && r>200 && g<60 && b>200) found.collapse=t;
          if(found.expand===null && r<60 && g>200 && b>200) found.expand=t;
        }
        if(found.collapse===null || found.expand===null) throw Error(`Missing synchronization marker in ${path}: ${JSON.stringify(found)}`);
        return found;
      };
      const pm=markerTimes(phasePath), mm=markerTimes(mesaPath);
      const videos=[];
      for(const gesture of ['collapse','expand']) {
        const name=`${viewport.width}x${viewport.height}-${gesture}.mp4`;
        const phaseOffset=Math.max(0,pm[gesture]-.7), mesaOffset=Math.max(0,mm[gesture]-.7);
        execFileSync(ffmpeg,['-hide_banner','-loglevel','error','-y','-ss',phaseOffset.toFixed(3),'-i',phasePath,'-ss',mesaOffset.toFixed(3),'-i',mesaPath,'-filter_complex','[0:v][1:v]hstack=inputs=2[v]','-map','[v]','-t','2.2','-pix_fmt','yuv420p',join(output,name)],{stdio:'inherit'});
        videos.push({gesture,file:name,sha256:sha(await readFile(join(output,name)))});
      }
      report.rows.push({viewport,videos,initial:before[0],final:after[0],timelineMs:{collapse:Math.round(collapse-origin),expand:Math.round(expand-origin),end:Math.round(end-origin)},markerSeconds:{phase:pm,mesa:mm}});
    } finally {await phaseContext.close().catch(()=>{}); await mesaContext.close().catch(()=>{});}
  }
} finally {await browser.close();}
report.workspaceSha256After=await workspaceHash();
report.sourceChanged=report.workspaceSha256After!==sourceHash;
if(report.sourceChanged) throw Error('Workspace changed during capture');
await writeFile(join(output,'report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
