// Compare the Svelte grouping port against the pinned, unmodified Phase module.
// Generated objects derive from a synthetic real-game public permanent; no game
// action or legal offer is fabricated or submitted.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const phaseDir=resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const pin=JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
if(execFileSync('git',['-C',phaseDir,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==pin) throw new Error('Wrong Phase checkout');
execFileSync('git',['-C',phaseDir,'diff','--exit-code'],{stdio:'inherit'});
if (!process.env.PHASE_DEVELOPED_FIXTURE) throw new Error('PHASE_DEVELOPED_FIXTURE is required');
const fixture=JSON.parse(await readFile(process.env.PHASE_DEVELOPED_FIXTURE,'utf8'));
const seed=fixture.state.objects[String(fixture.state.battlefield.find(id=>fixture.state.objects[String(id)].name==='Raging Goblin'))];
const cases=[];
for(let n=0;n<100;n++) {
 const objects=Array.from({length:1+n%13},(_,i)=>({...structuredClone(seed),id:i+1,
  name:(i+n)%7===0?'Different Goblin':'Raging Goblin',
  tapped:(i+n)%9===0, damage_marked:(i+n)%11===0?1:0,
  keywords:(i+n)%5===0?['Flying']:['Haste'],
  attachments:(i+n)%17===0?[999]:[], face_down:(i+n)%19===0,
  merge_kind:(i+n)%23===0?'Meld':null,
  abilities:[{unique:i}],
  printing:{set_code:'m21',collector_number:String((i+n)%3),automatic_art_catalog_version:1},
 }));
 const counterDisplay=Object.fromEntries(objects.filter(o=>(o.id+n)%4===0).map(o=>[String(o.id),{pills:[{counter:'charge',count:(o.id+n)%3+1,magnitude:(o.id+n)%8===0?'Unbounded':'Finite'}]}]));
 const ringBearers=objects.filter(o=>(o.id+n)%31===0).map(o=>o.id);
 cases.push({objects,counterDisplay,ringBearers});
}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
 const page=await browser.newPage();
 await page.goto(process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173',{waitUntil:'domcontentloaded'});
 const reference=await page.evaluate(async cases=>{
  const {groupByName}=await import('/src/viewmodel/battlefieldProps.ts');
  const {getGroupRenderMode}=await import('/src/components/board/groupRenderMode.ts');
  return cases.map(c=>[false,true].map(show=>groupByName(c.objects,new Set(c.ringBearers),new Set(),c.counterDisplay,show).map(g=>({ids:g.ids,modes:[false,true].flatMap(expanded=>[false,true].map(blockable=>getGroupRenderMode(g,{manualExpanded:expanded,containsBlockableAttackerDuringBlockers:blockable})))}))));
 },cases);
 await page.goto(process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173',{waitUntil:'domcontentloaded'});
 const actual=await page.evaluate(async cases=>{
  const {phaseGroupByName,phaseGroupMode}=await import('/src/lib/ui/phase-battlefield.ts');
  return cases.map(c=>[false,true].map(show=>phaseGroupByName(c.objects,{ringBearers:new Set(c.ringBearers),counterDisplay:c.counterDisplay,showOwnerPrintings:show}).map(g=>({ids:g.members.map(o=>o.id),modes:[false,true].flatMap(expanded=>[false,true].map(blockable=>phaseGroupMode(g.members.length,expanded,blockable)))}))));
 },cases);
 for(let i=0;i<cases.length;i++) if(JSON.stringify(reference[i])!==JSON.stringify(actual[i])) throw new Error(`Grouping differs in generated case ${i}: ${JSON.stringify({reference:reference[i],actual:actual[i]})}`);
 console.log(`Phase ${pin}: ${cases.length} generated cases × 2 owner-printing preferences × 4 render modes matched.`);
} finally {await browser.close();}
