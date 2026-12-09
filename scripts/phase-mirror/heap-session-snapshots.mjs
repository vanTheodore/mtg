// Production-browser investigation. Raw heap snapshots contain arbitrary page
// strings/objects and must stay local; only publish independently redacted
// summaries. A single SvelteKit document visits/leaves the real tutorial.
import {chromium} from 'playwright-core';
import {mkdir,open,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const url=process.env.MESA_HEAP_URL??'http://127.0.0.1:5193';
const out=resolve(process.env.MESA_HEAP_OUTPUT??'test-results/private-heap-snapshots');
const cycles=Number(process.env.MESA_HEAP_CYCLES??20);
const marks=new Set((process.env.MESA_HEAP_MARKS??'0,1,10,20').split(',').map(Number));
if(!Number.isInteger(cycles)||cycles<1||cycles>100)throw Error('MESA_HEAP_CYCLES must be 1..100');
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route('**/api.scryfall.com/**',r=>r.abort());
  await page.goto(url,{waitUntil:'networkidle'});
  const origin=await page.evaluate(()=>performance.timeOrigin);
  const cdp=await page.context().newCDPSession(page);await cdp.send('HeapProfiler.enable');
  const scripts=[]; if(process.env.MESA_HEAP_DEBUGGER==='1'){cdp.on('Debugger.scriptParsed',e=>scripts.push({scriptId:e.scriptId,url:e.url}));await cdp.send('Debugger.enable');}
  const domProbe=process.env.MESA_HEAP_DOM_PROBE==='1';
  if(domProbe)await cdp.send('DOM.enable');
  const samples=[];
  async function capture(cycle){
    await cdp.send('HeapProfiler.collectGarbage');
    const memory=await cdp.send('Runtime.getHeapUsage');
    const dom=await cdp.send('Memory.getDOMCounters');
    const detached=domProbe?await cdp.send('DOM.getDetachedDomNodes'):null;
    const file=await open(join(out,`closed-${cycle}.heapsnapshot`),'w');
    let writes=Promise.resolve();
    const chunk=({chunk})=>{writes=writes.then(()=>file.write(chunk));};
    cdp.on('HeapProfiler.addHeapSnapshotChunk',chunk);
    try{await cdp.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false});await writes;}finally{cdp.off('HeapProfiler.addHeapSnapshotChunk',chunk);await file.close();}
    samples.push({cycle,heapUsedBytes:memory.usedSize,heapTotalBytes:memory.totalSize,dom,detachedRoots:detached?.detachedNodes.length??null,workers:page.workers().length,timeOrigin:await page.evaluate(()=>performance.timeOrigin)});
    console.log(`snapshot ${cycle}: heap=${memory.usedSize}, nodes=${dom.nodes}, listeners=${dom.jsEventListeners}, workers=${page.workers().length}`);
  }
  if(marks.has(0))await capture(0);
  for(let i=1;i<=cycles;i++){
    await page.getByRole('link',{name:'Aprender a jugar'}).click();
    await page.waitForFunction(()=>{const a=document.querySelector('[data-tutorial-step]');return !!a&&!!a.getAttribute('data-phase')&&Number(a.getAttribute('data-actions-applied'))>0},{timeout:120000});
    await page.getByRole('link',{name:'Volver al inicio'}).first().click();
    await page.getByRole('button',{name:'Iniciar partida'}).waitFor({state:'visible',timeout:30000});
    if(process.env.MESA_HEAP_MOVE_MOUSE==='1')await page.mouse.move(0,0);
    if(process.env.MESA_HEAP_HOVER_ANCHOR==='1')await page.getByRole('link',{name:'Aprender a jugar'}).hover();
    if(await page.evaluate(()=>performance.timeOrigin)!==origin)throw Error('Navigation replaced the document');
    for(let n=0;n<100&&page.workers().length;n++)await page.waitForTimeout(20);
    if(page.workers().length)throw Error('Worker remained after close');
    await page.waitForTimeout(Number(process.env.MESA_HEAP_SETTLE_MS??100));
    if(marks.has(i))await capture(i);
    if(i%5===0)console.log(`completed ${i}/${cycles}`);
  }
  await writeFile(join(out,'metadata.json'),JSON.stringify({url,browser:browser.version(),cycles,domProbe,samples,scripts},null,2));
  if(process.env.MESA_HEAP_DEBUGGER==='1'){for(const script of scripts.filter(x=>x.url.startsWith(url))){const source=await cdp.send('Debugger.getScriptSource',{scriptId:script.scriptId});await writeFile(join(out,`script-${script.scriptId}.js`),source.scriptSource);}}
} finally{await browser.close();}
