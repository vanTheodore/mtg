// Restore Mesa's genuine engine fixture; capture before any click. This does
// not equate the pinned engine to a newer Phase oracle.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/mesa-manual');
const url=process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const fixture=await readFile('static/e2e-scenarios/manual-payment.json');
const wasm=await readFile('static/wasm-e2e/mtg_engine_wasm_e2e.wasm');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage']});
const report={mesaCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),mesaDirty:!!execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),pin:JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit,fixtureSha256:digest(fixture),wasmSha256:digest(wasm),browser:browser.version(),settings:{locale:'es-419',reducedMotion:true,artwork:'blocked',theme:'default',priority:'FullControl',fixture:'restored engine state'},rows:[]};
try {
 for (const viewport of [{width:320,height:844},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  const c=await browser.newContext({viewport,locale:'es-419',reducedMotion:'reduce'});
  try {
   await c.route('**/api.scryfall.com/**',r=>r.abort()); await c.route('**/cards.scryfall.io/**',r=>r.abort());
   await c.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
   const p=await c.newPage();await p.goto(`${url}/?e2e-scenario=manual-payment`);
   await p.locator('.app[data-waiting="Priority"][data-busy="false"]').waitFor({timeout:90000});
   await p.waitForFunction(()=>document.querySelector('.app')?.getAttribute('data-priority-sync-pending')==='false');await p.waitForTimeout(1000);
   const button=p.getByRole('button',{name:'Manual',exact:true});
   const geometry=await button.evaluate(el=>{const r=el.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,points:[[.5,.5],[.15,.15],[.85,.15],[.15,.85],[.85,.85]].map(([x,y])=>{const hit=document.elementFromPoint(r.x+r.width*x,r.y+r.height*y);return {own:!!hit&&(hit===el||el.contains(hit)),interceptor:hit?.outerHTML.slice(0,250)};})};});
   const image=`${viewport.width}x${viewport.height}-mesa.png`;await p.screenshot({path:join(out,image)});
   let clickError=null;try{await button.click({timeout:2500});}catch(e){clickError=String(e).slice(0,1200);}
   report.rows.push({viewport,geometry,clickError,pressed:await button.getAttribute('aria-pressed'),image});
  } finally {await c.close();}
 }
} finally {await browser.close();}
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
