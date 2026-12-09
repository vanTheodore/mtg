// Repeated real browser sessions using the production bridge/WASM, no synthetic
// engine. Run with MESA_CYCLE_URL and PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
// output contains counts/timings only, never card identities or hidden zones.
import {chromium} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
const url = process.env.MESA_CYCLE_URL ?? 'http://127.0.0.1:5191';
const output = process.env.MESA_CYCLE_OUTPUT ?? 'test-results/session-cycles.json';
const cycles = Number(process.env.MESA_CYCLES ?? 6);
if (!Number.isInteger(cycles) || cycles < 1 || cycles > 100) throw Error('MESA_CYCLES must be 1–100');
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const libraryPath = process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH;
const browser = await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(libraryPath?{LD_LIBRARY_PATH:libraryPath}:{})}});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass','off');
    const active = {resize:new Map(), intersection:new Map(), mutation:new Map()};
    let id = 0;
    for (const [name, ctor] of [['resize','ResizeObserver'],['intersection','IntersectionObserver'],['mutation','MutationObserver']]) {
      const Base = window[ctor]; if (!Base) continue;
      window[ctor] = class extends Base {
        constructor(...args) { super(...args); this._mesaId = ++id; this._mesaTargets = new Set(); }
        observe(target, ...args) { this._mesaTargets.add(target); active[name].set(this._mesaId, this._mesaTargets.size); return super.observe(target,...args); }
        unobserve(target) { this._mesaTargets.delete(target); if (this._mesaTargets.size) active[name].set(this._mesaId,this._mesaTargets.size); else active[name].delete(this._mesaId); return super.unobserve(target); }
        disconnect() { this._mesaTargets.clear(); active[name].delete(this._mesaId); return super.disconnect(); }
      };
    }
    window.__mesaObserverCounts = () => Object.fromEntries(Object.entries(active).map(([key,map])=>[key,{instances:map.size,targets:[...map.values()].reduce((a,b)=>a+b,0)}]));
  });
  let imageRequests = 0;
  await page.route('**/api.scryfall.com/**', async route => {imageRequests++; await route.abort();});
  await page.goto(url, {waitUntil:'networkidle'});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('HeapProfiler.enable');
  // DOM.getDetachedDomNodes retains inspected handles in this Chromium/CDP
  // session; keep it opt-in so repeated samples do not create apparent leaks.
  const domProbe=process.env.MESA_CYCLE_DOM_PROBE==='1';
  if(domProbe)await cdp.send('DOM.enable');
  const samples = [];
  async function sample(label, engine = null, wallMs = null, outcome = null) {
    await cdp.send('HeapProfiler.collectGarbage');
    const [dom, heap, observers] = await Promise.all([cdp.send('Memory.getDOMCounters'),cdp.send('Runtime.getHeapUsage'),page.evaluate(()=>window.__mesaObserverCounts())]);
    const detached = domProbe ? await cdp.send('DOM.getDetachedDomNodes') : null;
    samples.push({label,heapUsedBytes:heap.usedSize,heapTotalBytes:heap.totalSize,dom,detachedRoots:detached?.detachedNodes.length??null,retainedDetachedNodeIds:detached?.detachedNodes.reduce((n,e)=>n+e.retainedNodeIds.length,0)??null,observers,workers:page.workers().length,imageRequests,engine,wallMs,outcome});
  }
  await sample('baseline');
  for (let i=0;i<cycles;i++) {
    const started=Date.now();
    const result=await page.evaluate(async seed=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(path);
      const catalog=await fetch('/data/cards.json').then(r=>r.json());
      session.setTutorialAutomationActive(true);
      await session.start(catalog,{player:{main_deck:[...Array(24).fill('Plains'),...Array(16).fill('Savannah Lions')]},opponent:{main_deck:[...Array(24).fill('Mountain'),...Array(16).fill('Raging Goblin')]}},seed);
      if(session.status!=='ready'||!session.snapshot) throw Error('Session failed: '+session.error);
      const snapshot=session.snapshot;
      const keep=snapshot.legal.actions.find(a=>a.type==='MulliganDecision' && a.data?.choice?.type==='Keep');
      if(!keep) throw Error('No Phase Keep offer');
      const actionResult=(await session.dispatch(keep)).kind;
      await new Promise(r=>setTimeout(r,300));
      return {revision:session.snapshot?.revision,actionResult,engine:session.lastMetrics};
    },process.env.MESA_CYCLE_SAME_SEED === '1' ? 42 : 42+i);
    if(result.actionResult && result.actionResult!=='accepted') throw Error('Real action not accepted: '+result.actionResult);
    await sample(`open-${i}`,result.engine,Date.now()-started,{seed:process.env.MESA_CYCLE_SAME_SEED === '1' ? 42 : 42+i,revision:result.revision,actionResult:result.actionResult});
    await page.evaluate(async()=>{const path='/src/lib/game/session.svelte.ts';(await import(path)).session.reset();});
    await page.waitForFunction(()=>!document.querySelector('.board'));
    // The browser closes workers asynchronously; await it rather than attributing
    // a transient still-closing target to retention.
    for(let n=0; n<100 && page.workers().length; n++) await page.waitForTimeout(20);
    if(page.workers().length) throw Error('Worker remained after reset');
    await page.waitForTimeout(100);
    await sample(`closed-${i}`);
  }
  const report={method:`Chromium real UI, production WASM, ${cycles} fresh seeded starts, accepted Keep, GC before samples; Scryfall requests aborted`,domProbe,browser:browser.version(),samples};
  await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
} finally {await browser.close();}
