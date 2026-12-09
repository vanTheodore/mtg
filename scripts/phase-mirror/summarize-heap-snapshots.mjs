// Redact V8 snapshots into aggregate counts only; do not publish raw snapshots,
// retained strings, object IDs, card names, source code, URLs or hidden zones.
import {readdir,readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
const directory=resolve(process.argv[2]??'test-results/private-heap-snapshots');
const output=resolve(process.argv[3]??'test-results/heap-summary.json');
const meta=JSON.parse(await readFile(join(directory,'metadata.json')));
const files=(await readdir(directory)).filter(f=>/^closed-\d+\.heapsnapshot$/.test(f)).sort((a,b)=>Number(a.match(/\d+/)[0])-Number(b.match(/\d+/)[0]));
const samples=[];
for(const file of files){
  const heap=JSON.parse(await readFile(join(directory,file)));
  const fields=heap.snapshot.meta.node_fields,types=heap.snapshot.meta.node_types[0],step=fields.length;
  const type=fields.indexOf('type'),name=fields.indexOf('name'),size=fields.indexOf('self_size'),detached=fields.indexOf('detachedness');
  const counts={code:0,codeSelfBytes:0,contexts:0,anonymousClosures:0,resourceTiming:0,navigationHistory:0,layoutShift:0,detachedTutorialRoots:0};
  for(let i=0;i<heap.nodes.length;i+=step){
    const kind=types[heap.nodes[i+type]],label=heap.strings[heap.nodes[i+name]];
    if(kind==='code'){counts.code++;counts.codeSelfBytes+=heap.nodes[i+size];}
    if(kind==='object'&&label==='system / Context')counts.contexts++;
    if(kind==='closure'&&label==='')counts.anonymousClosures++;
    if(kind==='native'&&label==='PerformanceResourceTiming')counts.resourceTiming++;
    if(kind==='native'&&label==='NavigationHistoryEntry')counts.navigationHistory++;
    if(kind==='native'&&label==='LayoutShift')counts.layoutShift++;
    if(kind==='native'&&heap.nodes[i+detached]===2&&/^<div class="app svelte-[^\"]+" data-tutorial-step=/.test(label))counts.detachedTutorialRoots++;
  }
  const cycle=Number(file.match(/\d+/)[0]);const observed=meta.samples.find(s=>s.cycle===cycle);
  if(!observed)throw Error(`Missing metadata for ${cycle}`);
  samples.push({cycle,heapUsedBytes:observed.heapUsedBytes,heapTotalBytes:observed.heapTotalBytes,dom:observed.dom,workers:observed.workers,counts});
}
await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify({browser:meta.browser,cycles:meta.cycles,domProbe:meta.domProbe??true,samples},null,2)+'\n');
console.log(JSON.stringify({output,samples:samples.length}));
