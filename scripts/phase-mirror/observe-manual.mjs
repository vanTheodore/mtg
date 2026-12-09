// A focused oracle observation, not a semantic parity test. The restored state
// predates the candidate; report both source and WASM so mixed builds cannot be
// mistaken for a complete oracle. Usage: PHASE_CHECKOUT=... PHASE_ORIGINAL_URL=...
// PHASE_MIRROR_OUTPUT=... PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=... bun ...
import {chromium} from 'playwright-core';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve, join} from 'node:path';
import {openPhaseLocal} from './phase-local.mjs';
const dir=resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const url=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-manual');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const phaseCommit=execFileSync('git',['-C',dir,'rev-parse','HEAD'],{encoding:'utf8'}).trim();
execFileSync('git',['-C',dir,'diff','--exit-code'],{stdio:'inherit'});
const provenance=JSON.parse(await readFile(join(dir,'client/src/wasm/mirror-provenance.json'),'utf8'));
if(provenance.phaseCommit!==phaseCommit || !/^\d+$/.test(provenance.referenceRun)) throw Error('WASM provenance does not match source');
const wasmSha256=hash(await readFile(join(dir,'client/src/wasm/engine_wasm_bg.wasm')));
const fixtureBytes=await readFile('static/e2e-scenarios/manual-payment.json');
const fixture=JSON.parse(fixtureBytes);
const cards={...JSON.parse(await readFile('static/data/cards.json','utf8')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json','utf8'))};
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const report={phaseCommit,wasmSha256,referenceRun:provenance.referenceRun,fixtureSha256:hash(fixtureBytes),browser:browser.version(),settings:{locale:'es-419',reducedMotion:true,artwork:'blocked',priorityPassingMode:'FullControl',phaseTheme:'upstream-default',fixture:'restored pre-existing engine state; not a naturally reached 7799 game'},rows:[]};
try {
  for(const viewport of [{width:320,height:844},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
    const c=await browser.newContext({viewport:{width:1440,height:900},locale:'es-419',reducedMotion:'reduce'});
    try {
      await c.route('**/api.scryfall.com/**',r=>r.abort()); await c.route('**/cards.scryfall.io/**',r=>r.abort());
      const p=await c.newPage();
      await p.route('**/card-data.json',r=>r.fulfill({json:cards}));
      await p.route('**/scryfall-data.json',r=>r.fulfill({json:{}})); await p.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
      await p.addInitScript(()=>localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',logPanelLastChoice:'closed',boardBackground:'air_angelic_sky',animationSpeedMultiplier:0,nativeEngineEnabled:false,priorityPassingMode:'FullControl',dismissedFlowHelpNudge:true,dismissedSandboxToolsNudge:true,dismissedReportCardNudge:true}})));
      await openPhaseLocal(p,url,fixture.state); await p.setViewportSize(viewport); await p.waitForTimeout(1000);
      const button=p.locator('[data-player-hud-side-controls] button').first();
      if((await button.textContent())?.trim()!=='Manual') throw Error('Unexpected HUD control');
      const geometry=await button.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,points:[[.5,.5],[.15,.15],[.85,.15],[.15,.85],[.85,.85]].map(([x,y])=>{const hit=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);return {own:!!hit&&(hit===el||el.contains(hit)),interceptor:hit?.outerHTML.slice(0,250)};})};});
      const image=`${viewport.width}x${viewport.height}-phase.png`;
      await p.screenshot({path:join(out,image)}); // before click auto-scroll
      let clickError=null;try{await button.click({timeout:2500});}catch(e){clickError=String(e).slice(0,1200);}
      report.rows.push({viewport,geometry,clickError,pressed:await button.getAttribute('aria-pressed'),image});
    } finally {await c.close();}
  }
} finally {await browser.close();}
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
