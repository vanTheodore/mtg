// Generate the fixture from legal decisions in Phase original; never patch a
// GameState. Both decks are synthetic. No Mesa code runs in this generator.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(process.env.PHASE_ORIGINAL_DIR ?? '/tmp/phase6-work/oracle');
const url=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:5192';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-genuine-blink');
const pin=JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json')).commit;
const provenance=JSON.parse(await readFile(join(root,'client/src/wasm/mirror-provenance.json')));
const wasmSha='91affaa6499a2717cae2f35d0865dda826b625f01dea8ede37a06c30bb24db16';
if(pin!=='001873be20c735bc84321999b35ae14bf25cf18e'||provenance.phaseCommit!==pin) throw Error('Wrong Phase pin');
if(createHash('sha256').update(await readFile(join(root,'client/src/wasm/engine_wasm_bg.wasm'))).digest('hex')!==wasmSha) throw Error('Wrong original WASM');
const served=await fetch(new URL('/src/wasm/engine_wasm_bg.wasm',url));
if(!served.ok) throw Error('Original server missing WASM');
const hash=createHash('sha256');for await(const chunk of served.body) hash.update(chunk);
if(hash.digest('hex')!==wasmSha) throw Error('Original server serves another WASM');
const cards={...JSON.parse(await readFile('static/data/cards.json')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json'))};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage();
  await page.route('**/card-data.json',r=>r.fulfill({json:cards}));
  await page.route('**/scryfall-data.json',r=>r.fulfill({json:{}}));
  await page.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const generated=await page.evaluate(async()=>{
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts');
    const {FORMAT_DEFAULTS}=await import('/src/stores/multiplayerStore.ts');
    const adapter=new WasmAdapter();await adapter.initialize();
    try {
      const deck={main_deck:[...Array(24).fill('Plains'),...Array(8).fill('Savannah Lions'),...Array(8).fill('Momentary Blink')]};
      const random=Math.random;
      try {
        Math.random=()=>42/Number.MAX_SAFE_INTEGER;
        await adapter.initializeGame({player:deck,opponent:deck,ai_decks:[],ai_difficulties:[]},FORMAT_DEFAULTS.Limited,2,undefined,0);
      } finally {Math.random=random;}
      for(const actor of [0,1]) await adapter.submitAction({type:'SetPriorityPassingMode',data:{mode:'FullControl'}},actor);
      let beforeState=null, target=null, incarnation=null, cast=false;
      const actionsTaken=[];
      for(let step=0;step<220;step++) {
        const state=JSON.parse(await adapter.exportPersistenceState()).state;
        const waiting=state.waiting_for;
        const actor=waiting.type==='MulliganDecision'?waiting.data.pending[0]?.player:waiting.data?.player??state.priority_player;
        if(!Number.isInteger(actor)) throw Error('No decision actor');
        if(target!==null && state.objects[target]?.zone==='Battlefield' && state.objects[target].incarnation>incarnation) {
          return {fixture:{id:'genuine-blink',seed:42,state:beforeState}, actions:actionsTaken,
            creatureId:target,incarnationBefore:incarnation,incarnationAfter:state.objects[target].incarnation};
        }
        const legal=await adapter.getLegalActionsForViewer(actor);
        const actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        const board=state.battlefield.map(id=>state.objects[id]);
        const lion=board.find(o=>o.name==='Savannah Lions'&&o.controller===0);
        const mana=board.filter(o=>o.name==='Plains'&&o.controller===actor&&!o.tapped).length;
        let action=actions.find(x=>x.type==='MulliganDecision'&&x.data.choice.type==='Keep');
        if(!action && waiting.type==='Priority') action=actions.find(x=>x.type==='PlayLand')
          ?? (actor===0&&!cast&&lion&&mana>=2 ? actions.find(x=>x.type==='CastSpell'&&state.objects[x.data.object_id]?.name==='Momentary Blink') : null)
          ?? (actor===0&&!lion&&mana>=1 ? actions.find(x=>x.type==='CastSpell'&&state.objects[x.data.object_id]?.name==='Savannah Lions') : null)
          ?? actions.find(x=>x.type==='PassPriority');
        if(!action && waiting.type==='TargetSelection') action=actions.find(x=>x.type==='ChooseTarget'&&x.data.target?.Object===lion?.id);
        if(!action && waiting.type==='DeclareAttackers') action=actions.find(x=>x.type==='DeclareAttackers'&&x.data.attacks?.length===0);
        if(!action && waiting.type==='DeclareBlockers') action=actions.find(x=>x.type==='DeclareBlockers'&&x.data.assignments?.length===0);
        if(!action) throw Error(`No legal driver action at ${step}: ${waiting.type}`);
        if(action.type==='CastSpell'&&state.objects[action.data.object_id]?.name==='Momentary Blink') {
          cast=true;target=lion.id;incarnation=lion.incarnation;beforeState=state;
        }
        await adapter.submitAction(action,actor);
        actionsTaken.push({i:step,actor,turn:state.turn_number,phase:state.phase,waiting:waiting.type,action:action.type});
      }
      throw Error('Blink did not resolve');
    } finally {adapter.dispose();}
  });
  await mkdir(out,{recursive:true});
  const summary={phaseCommit:pin,phaseOriginalEngineSha256:wasmSha,producerReferenceRun:provenance.referenceRun,seed:42,
    method:'Phase original WasmAdapter Limited, engine-published accepted actions; fixture captured before casting Momentary Blink, no state edits',
    decks:'both: 24 Plains, 8 Savannah Lions, 8 Momentary Blink',actions:generated.actions,
    creatureId:generated.creatureId,incarnationBefore:generated.incarnationBefore,incarnationAfter:generated.incarnationAfter};
  await writeFile(join(out,'genuine-blink-001873.json'),JSON.stringify(generated.fixture));
  await writeFile(join(out,'genuine-blink-001873-provenance.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({seed:42,actions:generated.actions.length,incarnationBefore:summary.incarnationBefore,incarnationAfter:summary.incarnationAfter,out}));
} finally {await browser.close();}
