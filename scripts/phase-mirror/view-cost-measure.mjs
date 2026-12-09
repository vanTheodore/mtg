// Repeated read-only bridge snapshots of a genuine seeded Phase state. The
// E2E WASM restores the unmodified state; no actions or state edits are made.
// The actual board renders the reply. Metrics contain no card/hand identities.
import {chromium} from 'playwright-core';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
const url=process.env.MESA_COST_URL??'http://127.0.0.1:5191';
const output=resolve(process.env.MESA_COST_OUTPUT??'test-results/view-cost.json');
const fixturePath=process.env.MESA_COST_FIXTURE??'tests/e2e/fixtures/genuine-developed-001873.json';
const fixture=JSON.parse(await readFile(fixturePath));
const rounds=Number(process.env.MESA_COST_ROUNDS??25);
if(!Number.isInteger(rounds)||rounds<6||rounds>100)throw Error('MESA_COST_ROUNDS must be 6..100');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
  await page.route('**/api.scryfall.com/**',r=>r.abort());
  await page.route('**/e2e-scenarios/perf-readonly.json',r=>r.fulfill({json:fixture}));
  await page.goto(`${url}/?e2e-scenario=perf-readonly`,{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>{const app=document.querySelector('.app'), waiting=app?.getAttribute('data-waiting');return !!waiting&&waiting!=='none'&&app?.getAttribute('data-busy')==='false'},{timeout:120000});
  const result=await page.evaluate(async rounds=>{
    const path='/src/lib/game/session.svelte.ts';const {session}=await import(path);
    session.setTutorialAutomationActive(true);
    for(let i=0;i<400 && (session.status!=='ready'||session.busy||session.prioritySyncPending);i++)await new Promise(r=>setTimeout(r,25));
    if(!session.snapshot||session.busy||session.prioritySyncPending||session.status!=='ready')throw Error('Board did not settle: '+session.error);
    const initial=session.snapshot;
    const shape={viewer:initial.viewer,revision:initial.revision,waiting:initial.state.waiting_for.type,
      battlefield:initial.state.battlefield.length,stack:initial.state.stack.length,objects:Object.keys(initial.state.objects).length};
    const rows=[];
    for(let i=0;i<rounds;i++){
      const start=performance.now();
      const reply=await session.client.snapshot();
      const afterWire=performance.now();
      if(!reply.ok||reply.revision!==shape.revision||reply.viewer!==shape.viewer)throw Error('State changed during read-only sampling');
      await session.apply(reply);
      const afterApply=performance.now();
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      rows.push({...session.lastMetrics,driver_wire_ms:afterWire-start,driver_apply_ms:afterApply-afterWire,driver_total_ms:performance.now()-start});
    }
    return {shape,rows};
  },rounds);
  const report={method:'Repeated read-only OP.SNAPSHOT on the same genuine Phase state, E2E WASM + live board, first five discarded for steady-state summary; network art blocked; no actions',fixture:fixturePath,browser:browser.version(),warmup:5,...result};
  await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2));
  console.log(JSON.stringify({shape:result.shape,output}));
} finally {await browser.close();}
