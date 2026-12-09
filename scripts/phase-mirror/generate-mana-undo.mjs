// Generate the undo fixture from legal decisions in Phase original; never patch a
// GameState. Both decks are synthetic. No Mesa code runs in this generator.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
const root=resolve(process.env.PHASE_ORIGINAL_DIR ?? '/tmp/phase6-work/oracle');
const url=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:5192';
const out=resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-genuine-mana-undo');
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
      const actionsTaken=[];
      for(let step=0;step<120;step++) {
        const state=JSON.parse(await adapter.exportPersistenceState()).state;
        const waiting=state.waiting_for;
        const actor=waiting.type==='MulliganDecision'?waiting.data.pending[0]?.player:waiting.data?.player??state.priority_player;
        if(!Number.isInteger(actor))throw Error('No decision actor');
        const legal=await adapter.getLegalActionsForViewer(actor);
        const actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        const board=state.battlefield.map(id=>state.objects[id]);
        const land=board.find(o=>o.name==='Plains'&&o.controller===0&&!o.tapped);
        if(actor===0 && waiting.type==='Priority' && land) {
          const id=land.id;
          const before=state;
          const view=await adapter.getViewerSnapshot(0);
          const oldPass=view.state.derived.pass_submission;
          const tap=legal.legalActionsByObject[id].find(a=>a.type==='TapLandForMana');
          if(!tap||!oldPass)throw Error('Expected Phase offers missing');
          await adapter.submitAction(tap,0);
          const afterTap=JSON.parse(await adapter.exportPersistenceState()).state;
          const tapView=await adapter.getViewerSnapshot(0),otherView=await adapter.getViewerSnapshot(1);
          if(!tapView.state.derived.undoable_mana_taps?.includes(id)||otherView.state.derived.undoable_mana_taps?.includes(id))throw Error('Undo authority mismatch');
          const undo={type:'UntapLandForMana',data:{object_id:id}};
          await adapter.submitAction(undo,0);
          const afterUndo=JSON.parse(await adapter.exportPersistenceState()).state;
          const retap=(await adapter.getLegalActionsForViewer(0)).legalActionsByObject[id].find(a=>a.type==='TapLandForMana');
          if(!retap)throw Error('Retap offer missing');
          await adapter.submitAction(retap,0);
          const cast=(await adapter.getLegalActionsForViewer(0)).actions.find(a=>a.type==='CastSpell'&&before.objects[a.data.object_id]?.name==='Savannah Lions');
          if(!cast)throw Error('Creature cast offer missing');
          await adapter.submitAction(cast,0);
          const afterCast=JSON.parse(await adapter.exportPersistenceState()).state;
          const castView=await adapter.getViewerSnapshot(0);
          let staleRejected=false;try{await adapter.submitInteraction(oldPass,0)}catch{staleRejected=true}
          const afterStale=JSON.parse(await adapter.exportPersistenceState()).state;
          if(!afterTap.objects[id].tapped||afterUndo.objects[id].tapped||afterUndo.players[0].mana_pool.mana.length!==0
            ||!afterCast.objects[id].tapped||afterCast.players[0].mana_pool.mana.length!==0
            ||castView.state.derived.undoable_mana_taps?.includes(id)||!staleRejected
            ||JSON.stringify(afterCast)!==JSON.stringify(afterStale))throw Error('Undo or stale decision invariant failed');
          return {fixture:{id:'genuine-mana-undo',seed:42,state:before},landId:id,actions:actionsTaken,
            result:{tapProduced:afterTap.players[0].mana_pool.mana.length,undoRestored:!afterUndo.objects[id].tapped,
              unauthorizedUndoOffered:!!otherView.state.derived.undoable_mana_taps?.includes(id),
              castConsumed:afterCast.players[0].mana_pool.mana.length===0,staleRejected}};
        }
        let action=actions.find(x=>x.type==='MulliganDecision'&&x.data.choice.type==='Keep');
        if(!action&&waiting.type==='Priority')action=actions.find(x=>x.type==='PlayLand')??actions.find(x=>x.type==='PassPriority');
        if(!action && waiting.type==='DeclareAttackers') action=actions.find(x=>x.type==='DeclareAttackers'&&x.data.attacks?.length===0);
        if(!action && waiting.type==='DeclareBlockers') action=actions.find(x=>x.type==='DeclareBlockers'&&x.data.assignments?.length===0);
        if(!action) throw Error(`No legal driver action at ${step}: ${waiting.type}`);
        await adapter.submitAction(action,actor);
        actionsTaken.push({i:step,actor,turn:state.turn_number,phase:state.phase,waiting:waiting.type,action:action.type});
      }
      throw Error('No undo window reached');
    } finally {adapter.dispose();}
  });
  await mkdir(out,{recursive:true});
  const summary={phaseCommit:pin,phaseOriginalEngineSha256:wasmSha,producerReferenceRun:provenance.referenceRun,
    seed:42,method:'Phase original Limited, engine-issued legal actions, capture before tap; no state edits',
    decks:'both: 24 Plains, 8 Savannah Lions, 8 Momentary Blink',actions:generated.actions,
    landId:generated.landId,result:generated.result};
  await writeFile(join(out,'genuine-mana-undo-001873.json'),JSON.stringify(generated.fixture));
  await writeFile(join(out,'genuine-mana-undo-001873-provenance.json'),JSON.stringify(summary,null,2)+'\n');
  console.log(JSON.stringify({seed:42,actions:generated.actions.length,landId:summary.landId,result:summary.result,out}));
} finally {await browser.close();}
