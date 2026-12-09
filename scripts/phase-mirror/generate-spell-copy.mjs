// Real Phase original spell-copy game, synthetic decks, legal actions only.
// The fixture is an unmodified persistence state at Phase's CopyRetarget prompt.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(process.env.PHASE_ORIGINAL_DIR??'/tmp/phase6-work/oracle');
const url=process.env.PHASE_ORIGINAL_URL??'http://127.0.0.1:5192';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT??'test-results/phase-genuine-spell-copy');
const pin='001873be20c735bc84321999b35ae14bf25cf18e';
const expected='91affaa6499a2717cae2f35d0865dda826b625f01dea8ede37a06c30bb24db16';
const provenance=JSON.parse(await readFile(join(root,'client/src/wasm/mirror-provenance.json')));
if(JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json')).commit!==pin||provenance.phaseCommit!==pin)throw Error('Wrong pin');
if(createHash('sha256').update(await readFile(join(root,'client/src/wasm/engine_wasm_bg.wasm'))).digest('hex')!==expected)throw Error('Wrong original WASM');
const response=await fetch(new URL('/src/wasm/engine_wasm_bg.wasm',url));if(!response.ok)throw Error('WASM unavailable');
const hash=createHash('sha256');for await(const bytes of response.body)hash.update(bytes);if(hash.digest('hex')!==expected)throw Error('Wrong served WASM');
const cards={...JSON.parse(await readFile('static/data/cards.json')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json'))};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage();await page.route('**/card-data.json',r=>r.fulfill({json:cards}));
  for(const name of ['scryfall-data','scryfall-sets'])await page.route(`**/${name}.json`,r=>r.fulfill({json:{}}));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const result=await page.evaluate(async()=>{
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts');
    const {FORMAT_DEFAULTS}=await import('/src/stores/multiplayerStore.ts');
    const a=new WasmAdapter();await a.initialize();
    try {
      const deck={main_deck:[...Array(12).fill('Mountain'),...Array(12).fill('Island'),...Array(8).fill('Lightning Bolt'),...Array(8).fill('Twincast')]};
      const random=Math.random;
      try{Math.random=()=>42/Number.MAX_SAFE_INTEGER;await a.initializeGame({player:deck,opponent:deck,ai_decks:[],ai_difficulties:[]},FORMAT_DEFAULTS.Limited,2,undefined,0)}finally{Math.random=random}
      for(const actor of [0,1])await a.submitAction({type:'SetPriorityPassingMode',data:{mode:'FullControl'}},actor);
      let fixture=null,copyId=null,originalId=null,bolt=false,copy=false;const actionsTaken=[];
      for(let step=0;step<250;step++) {
        const state=JSON.parse(await a.exportPersistenceState()).state,w=state.waiting_for;
        const actor=w.type==='MulliganDecision'?w.data.pending[0]?.player:w.data?.player??state.priority_player;
        if(!Number.isInteger(actor))throw Error('No decision actor');
        const stack=state.stack,board=state.battlefield.map(id=>state.objects[id]);
        if(fixture&&stack.length===0&&state.players[0].life===17&&state.players[1].life===17){
          if(state.objects[copyId])throw Error('Resolved copy still exists');
          return {fixture,copyId,originalId,actions:actionsTaken,life:state.players.map(p=>p.life),copyCeased:true};
        }
        if(w.type==='CopyRetarget'&&!fixture){
          copyId=w.data.copy_id;originalId=stack.find(x=>x.id!==copyId)?.id;
          if(!originalId||!state.objects[copyId]?.is_token||state.objects[originalId]?.is_token)throw Error('Copy identity not reached');
          fixture={id:'genuine-spell-copy',seed:42,state};
        }
        const legal=await a.getLegalActionsForViewer(actor),actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        const lands=board.filter(o=>o.controller===0&&!o.tapped);
        const enoughBlue=lands.filter(o=>o.name==='Island').length>=2,enoughRed=lands.some(o=>o.name==='Mountain');
        let action=actions.find(x=>x.type==='MulliganDecision'&&x.data.choice.type==='Keep');
        if(!action&&w.type==='Priority'){
          const hand=state.players[0].hand.map(id=>state.objects[id]);
          if(actor===0&&!bolt&&enoughBlue&&enoughRed&&hand.some(o=>o.name==='Lightning Bolt')&&hand.some(o=>o.name==='Twincast')){
            action=actions.find(x=>x.type==='CastSpell'&&state.objects[x.data.object_id]?.name==='Lightning Bolt');if(action)bolt=true;
          }
          if(actor===0&&bolt&&!copy&&stack.length){action=actions.find(x=>x.type==='CastSpell'&&state.objects[x.data.object_id]?.name==='Twincast');if(action)copy=true;}
          action=action??actions.find(x=>x.type==='PlayLand')??actions.find(x=>x.type==='PassPriority');
        }
        if(!action&&w.type==='TargetSelection'&&state.objects[w.data.pending_cast?.object_id]?.name==='Lightning Bolt')action=actions.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===1);
        if(!action&&w.type==='CopyRetarget')action=actions.find(x=>x.type==='ChooseTarget'&&x.data.target?.Player===0);
        if(!action&&w.type==='DeclareAttackers')action=actions.find(x=>x.type==='DeclareAttackers'&&x.data.attacks.length===0);
        if(!action&&w.type==='DeclareBlockers')action=actions.find(x=>x.type==='DeclareBlockers'&&x.data.assignments.length===0);
        if(!action)throw Error(`No legal action for ${w.type} at ${step}`);
        await a.submitAction(action,actor);
        actionsTaken.push({step,actor,turn:state.turn_number,waiting:w.type,action:action.type,stack:stack.length});
      }
      throw Error('Copy did not resolve');
    } finally {a.dispose();}
  });
  await mkdir(out,{recursive:true});
  await writeFile(join(out,'genuine-spell-copy-001873.json'),JSON.stringify(result.fixture));
  const summary={phaseCommit:pin,phaseOriginalEngineSha256:expected,producerReferenceRun:provenance.referenceRun,seed:42,
    method:'Phase original Limited, legal actions, synthetic decks, capture at CopyRetarget; no state edits',
    decks:'both: 12 Mountain, 12 Island, 8 Lightning Bolt, 8 Twincast',copyId:result.copyId,originalId:result.originalId,
    life:result.life,copyCeased:result.copyCeased,actions:result.actions};
  await writeFile(join(out,'genuine-spell-copy-001873-provenance.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({out,steps:result.actions.length,copyId:result.copyId,originalId:result.originalId,life:result.life}));
} finally {await browser.close();}
