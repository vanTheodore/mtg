// Genuine Phase-only counterexample: legal actions, synthetic decks, no state
// edits. The captured fixture is before Clone, not a manufactured board.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(process.env.PHASE_ORIGINAL_DIR??'/tmp/phase6-work/oracle');
const url=process.env.PHASE_ORIGINAL_URL??'http://127.0.0.1:5192';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT??'test-results/phase-token-clone');
const pin='001873be20c735bc84321999b35ae14bf25cf18e';
const expected='91affaa6499a2717cae2f35d0865dda826b625f01dea8ede37a06c30bb24db16';
const provenance=JSON.parse(await readFile(join(root,'client/src/wasm/mirror-provenance.json')));
if(JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json')).commit!==pin||provenance.phaseCommit!==pin)throw Error('Wrong pin');
if(createHash('sha256').update(await readFile(join(root,'client/src/wasm/engine_wasm_bg.wasm'))).digest('hex')!==expected)throw Error('Wrong original');
const response=await fetch(new URL('/src/wasm/engine_wasm_bg.wasm',url));if(!response.ok)throw Error('WASM unavailable');
const hash=createHash('sha256');for await(const bytes of response.body)hash.update(bytes);if(hash.digest('hex')!==expected)throw Error('Wrong served WASM');
const cards={...JSON.parse(await readFile('static/data/cards.json')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json'))};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage();
  await page.route('**/card-data.json',r=>r.fulfill({json:cards}));
  for(const name of ['scryfall-data','scryfall-sets']) await page.route(`**/${name}.json`,r=>r.fulfill({json:{}}));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const result=await page.evaluate(async()=>{
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts');const {FORMAT_DEFAULTS}=await import('/src/stores/multiplayerStore.ts');
    const a=new WasmAdapter();await a.initialize();
    try {
      const deck={main_deck:[...Array(12).fill('Plains'),...Array(12).fill('Island'),...Array(8).fill('Blade Splicer'),...Array(8).fill('Clone')]};
      const original=Math.random;try{Math.random=()=>42/Number.MAX_SAFE_INTEGER;await a.initializeGame({player:deck,opponent:deck,ai_decks:[],ai_difficulties:[]},FORMAT_DEFAULTS.Limited,2,undefined,0)}finally{Math.random=original}
      for(const actor of [0,1]) await a.submitAction({type:'SetPriorityPassingMode',data:{mode:'FullControl'}},actor);
      let fixture=null,cloneId=null,token=null,cast=false;const trace=[];
      for(let i=0;i<160;i++) {
        const s=JSON.parse(await a.exportPersistenceState()).state,w=s.waiting_for;
        const actor=w.type==='MulliganDecision'?w.data.pending[0]?.player:w.data?.player??s.priority_player;
        const board=s.battlefield.map(id=>s.objects[id]);
        const newToken=board.find(o=>o.name==='Phyrexian Golem'&&o.is_token);
        if(newToken&&!token)token={id:newToken.id,name:newToken.name,is_token:newToken.is_token,incarnation:newToken.incarnation};
        if(cast&&s.objects[cloneId]?.zone==='Graveyard')return {fixture,cloneId,token,cloneAfter:{zone:s.objects[cloneId].zone,incarnation:s.objects[cloneId].incarnation},trace};
        const legal=await a.getLegalActionsForViewer(actor),actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        const splicer=board.find(o=>o.name==='Blade Splicer'&&o.controller===0),mana=board.filter(o=>['Plains','Island'].includes(o.name)&&o.controller===actor&&!o.tapped).length;
        let action=actions.find(x=>x.type==='MulliganDecision'&&x.data.choice.type==='Keep');
        if(!action&&w.type==='Priority') action=actions.find(x=>x.type==='PlayLand')
          ?? (actor===0&&!cast&&splicer&&mana>=4?actions.find(x=>x.type==='CastSpell'&&s.objects[x.data.object_id]?.name==='Clone'):null)
          ?? (actor===0&&!splicer&&mana>=3?actions.find(x=>x.type==='CastSpell'&&s.objects[x.data.object_id]?.name==='Blade Splicer'):null)
          ?? actions.find(x=>x.type==='PassPriority');
        if(!action&&w.type==='DeclareAttackers')action=actions.find(x=>x.type==='DeclareAttackers'&&x.data.attacks?.length===0);
        if(!action&&w.type==='DeclareBlockers')action=actions.find(x=>x.type==='DeclareBlockers'&&x.data.assignments?.length===0);
        if(!action)throw Error(`No driver action at ${i}: ${w.type}`);
        if(action.type==='CastSpell'&&s.objects[action.data.object_id]?.name==='Clone'){cast=true;cloneId=action.data.object_id;fixture={id:'genuine-clone-token',seed:42,state:s};}
        await a.submitAction(action,actor);trace.push({i,actor,turn:s.turn_number,phase:s.phase,waiting:w.type,action:action.type});
      }
      throw Error('Counterexample not reached');
    } finally {a.dispose()}
  });
  await mkdir(out,{recursive:true});await writeFile(join(out,'fixture.json'),JSON.stringify(result.fixture));
  const clone=result.fixture.state.objects[String(result.cloneId)];
  const summary={phase:pin,seed:42,originalWasmSha256:expected,producerReferenceRun:provenance.referenceRun,cloneId:result.cloneId,token:result.token,unimplemented:clone.unimplemented_mechanics,cloneAfter:result.cloneAfter,actions:result.trace};
  await writeFile(join(out,'result.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify({out,cloneId:result.cloneId,token:result.token,cloneAfter:result.cloneAfter,actions:result.trace.length}));
} finally {await browser.close()}
