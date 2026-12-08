// Produce a synthetic game through original Phase actions, before and after
// Telepathy resolves. No game-state or visibility field is patched. The fixture
// contains only public synthetic card names; never use a player's saved game.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const phaseDir=resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const output=resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-reveal');
const pin=JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json','utf8')).commit;
if(execFileSync('git',['-C',phaseDir,'rev-parse','HEAD'],{encoding:'utf8'}).trim()!==pin) throw Error('Wrong Phase checkout');
execFileSync('git',['-C',phaseDir,'diff','--exit-code'],{stdio:'inherit'});
const provenance=JSON.parse(await readFile(join(phaseDir,'client/src/wasm/mirror-provenance.json'),'utf8'));
if(provenance.phaseCommit!==pin || !provenance.referenceRun) throw Error('Missing Phase binary provenance');
const cards={...JSON.parse(await readFile('static/data/cards.json','utf8')),...JSON.parse(await readFile('static/data/catalog/packs/10e.json','utf8'))};
await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
try {
  const page=await browser.newPage();
  await page.route('**/card-data.json',r=>r.fulfill({json:cards}));
  await page.route('**/scryfall-data.json',r=>r.fulfill({json:{}}));
  await page.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
  await page.goto(phaseUrl,{waitUntil:'domcontentloaded'});
  const generated=await page.evaluate(async()=>{
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts');
    const {FORMAT_DEFAULTS}=await import('/src/stores/multiplayerStore.ts');
    for(let attempt=0;attempt<10;attempt++){
      const adapter=new WasmAdapter(); await adapter.initialize();
      const deck={main_deck:[...Array(24).fill('Island'),...Array(8).fill('Telepathy'),...Array(8).fill('Unsummon')]};
      await adapter.initializeGame({player:deck,opponent:deck,ai_decks:[],ai_difficulties:[]},FORMAT_DEFAULTS.Limited,2,undefined,0);
      for(const player of [0,1]) await adapter.submitAction({type:'SetPriorityPassingMode',data:{mode:'FullControl'}},player);
      let before=null, cast=false; const trace=[];
      for(let step=0;step<350;step++){
        const saved=JSON.parse(await adapter.exportPersistenceState()); const state=saved.state, waiting=state.waiting_for;
        const actor=waiting.type==='MulliganDecision' ? waiting.data.pending[0]?.player : waiting.data?.player ?? state.priority_player;
        if(!Number.isInteger(actor)) break;
        if(cast && state.battlefield.some(id=>state.objects[id]?.name==='Telepathy' && state.objects[id]?.controller===0)) {
          const view=await adapter.getViewerSnapshot(0); const other=state.players[1].hand;
          const shown=other.map(id=>view.state.objects[id]);
          if(other.length && shown.every(o=>o?.display_visible_to_viewer===true && o.name!=='Hidden Card')) {
            adapter.dispose(); return {before,after:saved,trace,shown:shown.map(o=>o.name)};
          }
        }
        const legal=await adapter.getLegalActionsForViewer(actor);
        const actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        let action=actions.find(a=>a.type==='MulliganDecision' && a.data.choice.type==='Keep');
        if(!action && waiting.type==='Priority'){
          const telepathy=actor===0 && !cast ? actions.find(a=>a.type==='CastSpell' && state.objects[a.data.object_id]?.name==='Telepathy') : null;
          if(telepathy){before=saved; action=telepathy; cast=true;}
          else action=actions.find(a=>a.type==='PlayLand') ?? actions.find(a=>a.type==='PassPriority');
        }
        if(!action && waiting.type==='DeclareAttackers') action={type:'DeclareAttackers',data:{attacks:[],bands:[]}};
        if(!action && waiting.type==='DeclareBlockers') action={type:'DeclareBlockers',data:{assignments:[]}};
        if(!action) break;
        await adapter.submitAction(action,actor);
        trace.push({step,actor,waiting:waiting.type,action:action.type});
      }
      adapter.dispose();
    }
    throw Error('No genuine Telepathy disclosure reached');
  });
  const hashes={};
  for(const phase of ['before','after']) {
    const state=generated[phase].state;
    const bytes=Buffer.from(JSON.stringify({id:`genuine-reveal-${phase}`,seed:state.rng_seed,state}));
    hashes[phase]=createHash('sha256').update(bytes).digest('hex');
    await writeFile(join(output,`genuine-reveal-${phase}.json`),bytes);
  }
  await writeFile(join(output,'provenance.json'),JSON.stringify({pin,provenance,method:'Unmodified original Phase WASM; actions submitted, no state or visibility patched',hashes,trace:generated.trace,shown:generated.shown},null,2));
  console.log(JSON.stringify({hashes,steps:generated.trace.length,shown:generated.shown,output}));
} finally {await browser.close();}
