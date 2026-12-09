// Real browser fetch/HTTP interception; synthetic identities and responses, no
// live Scryfall traffic. Counts evictions and network requests, not game latency.
import {chromium} from 'playwright-core';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage();let requests=0;
  await page.route('**/api.scryfall.com/**',async route=>{requests++;await route.fulfill({status:200,headers:{'access-control-allow-origin':'*'},json:{name:'Synthetic',image_uris:{normal:'https://cards.scryfall.io/normal/test.jpg'}}});});
  await page.goto(process.env.MESA_CYCLE_URL ?? 'http://127.0.0.1:5191');
  const report=await page.evaluate(async()=>{
    const path='/src/lib/game/scryfall.ts';const {CardImageResolver}=await import(path);
    const r=new CardImageResolver({storage:null,requestGapMs:0});
    const item=i=>({name:`Synthetic ${i}`,kind:'card',faceIndex:0});
    const start=performance.now();
    for(let i=0;i<300;i++) if((await r.resolve(item(i))).status!=='ready') throw Error('Lookup failed');
    const fillMs=performance.now()-start;
    const t=performance.now();for(let i=0;i<300;i++) await r.resolve(item(i));const hitsMs=performance.now()-t;
    await r.resolve(item(0));
    const add=performance.now();await r.resolve(item(300));const addMs=performance.now()-add;
    const hot=performance.now();await r.resolve(item(0));const hotMs=performance.now()-hot;
    const cold=performance.now();await r.resolve(item(1));const coldMs=performance.now()-cold;
    const size=r.memory.size;r.clear();
    return {fillMs,hitsMs,addMs,hotMs,coldMs,size,afterClear:r.memory.size};
  });
  const evidence={method:'Chromium intercepted successful API responses, 301 synthetic identities, requestGapMs=0 and storage disabled; not real Scryfall or game traffic',browser:browser.version(),requests,...report};
  if(requests!==302||report.size!==300||report.afterClear!==0) throw Error('Unexpected LRU traffic '+JSON.stringify(evidence));
  const output=process.env.MESA_LRU_OUTPUT ?? 'test-results/image-lru-traffic.json';
  await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
}finally{await browser.close();}
