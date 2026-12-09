// Phase original only: real 3/4-seat FreeForAll games, no Mesa bridge or HUD.
// No hidden cards, identifiers or interaction tokens are written to the report.
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
const root=resolve(process.env.PHASE_ORIGINAL_DIR ?? '/tmp/phase6-work/oracle');
const url=process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:5192';
const output=process.env.MESA_MULTIPLAYER_OUTPUT ?? 'test-results/phase-multiplayer.json';
const pin=JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json')).commit;
const provenance=JSON.parse(await readFile(join(root,'client/src/wasm/mirror-provenance.json')));
if(pin!=='001873be20c735bc84321999b35ae14bf25cf18e'||provenance.phaseCommit!==pin) throw Error('Wrong Phase pin');
const digests={
  'engine_wasm.js':'f186497acb84c2afbeb9fa399a790b80ef978a3b0254a4d98156ce31cf873e69',
  'engine_wasm_bg.wasm':'91affaa6499a2717cae2f35d0865dda826b625f01dea8ede37a06c30bb24db16',
  'draft_wasm.js':'be517e5ec2b8bc7f3545ff09f59179bfc510b628a307b84b925bcac012902eb7',
  'draft_wasm_bg.wasm':'22a1a65ee668871855c43c5d3866c8722f7f0f98d6ec5c2ea4522cd3cc5784aa'
};
for(const [name,expected] of Object.entries(digests)) if(createHash('sha256').update(await readFile(join(root,'client/src/wasm',name))).digest('hex')!==expected) throw Error(`Wrong original WASM ${name}`);
// Vite transforms JavaScript, but serves the WASM bytes unchanged. Check the
// actual HTTP-served engine as well as all four local artifact hashes.
for (const name of ['engine_wasm_bg.wasm']) {
  const response=await fetch(new URL(`/src/wasm/${name}`,url));
  if(!response.ok) throw Error(`Original server missing ${name}`);
  const hash=createHash('sha256');
  for await (const chunk of response.body) hash.update(chunk);
  if(hash.digest('hex')!==digests[name]) throw Error(`Original server serves different ${name}`);
}
const cards=JSON.parse(await readFile('static/data/cards.json'));
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page=await browser.newPage();
  await page.route('**/card-data.json',r=>r.fulfill({json:cards}));
  await page.route('**/scryfall-data.json',r=>r.fulfill({json:{}}));
  await page.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
  await page.goto(url,{waitUntil:'domcontentloaded'});
  const report=await page.evaluate(async()=>{
    const {WasmAdapter}=await import('/src/adapter/wasm-adapter.ts');
    const {FORMAT_DEFAULTS}=await import('/src/stores/multiplayerStore.ts');
    const results=[];
    for(const count of [3,4]) {
      const a=new WasmAdapter(); await a.initialize();
      try {
        const deck={main_deck:[...Array(24).fill('Mountain'),...Array(16).fill('Raging Goblin')]};
        // Phase's adapter generates the seed from Math.random at INIT; fix only
        // that host value, not any engine state or legal decision.
        const random=Math.random;
        try {
          Math.random=()=> (count===3 ? 42 : 77) / Number.MAX_SAFE_INTEGER;
          await a.initializeGame({player:deck,opponent:deck,ai_decks:Array(count-2).fill(deck),ai_difficulties:[]},FORMAT_DEFAULTS.FreeForAll,count,undefined,0);
        } finally {Math.random=random;}
        const initial=JSON.parse(await a.exportPersistenceState());
        const seen=new Set(), actionCounts={}, privacyChecks=[];
        let finished=0, lastTurn=0;
        for(let step=0;step<100;step++) {
          const full=JSON.parse(await a.exportPersistenceState()).state;
          if(full.players.length!==count) throw Error('Incorrect player count');
          const waiting=full.waiting_for;
          const actor=waiting.type==='MulliganDecision' ? waiting.data.pending[0]?.player : waiting.data?.player ?? full.priority_player;
          if(!Number.isInteger(actor)||actor<0||actor>=count) throw Error('Unsupported decision '+waiting.type);
          const legal=await a.getLegalActionsForViewer(actor);
          if(!legal.viewerInteraction.canSubmit||!legal.viewerInteraction.authorizedSubmitters.includes(actor)) throw Error('Actor lacks authority');
          if(step%10===0) {
            for(let viewer=0;viewer<count;viewer++) {
              const state=await a.getFilteredState(viewer);
              if(waiting.type==='Priority' && viewer!==actor) {
                const other=await a.getLegalActionsForViewer(viewer);
                if(other.viewerInteraction.canSubmit || other.viewerInteraction.authorizedSubmitters.includes(viewer)) throw Error('Non-actor has priority authority');
              }
              for(const player of state.players) for(const id of player.hand) {
                const obj=state.objects[id];
                if(!obj) throw Error('Missing filtered hand object');
                if(player.id===viewer && obj.display_visible_to_viewer!==true) throw Error('Own hand not visible');
                if(player.id!==viewer && (obj.display_visible_to_viewer===true || obj.name!=='Hidden Card')) throw Error('Opponent hand leaked');
              }
            }
            privacyChecks.push(step);
          }
          const actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
          let action=actions.find(x=>x.type==='MulliganDecision' && x.data.choice.type==='Keep');
          if(!action && waiting.type==='Priority') action=actions.find(x=>x.type==='PlayLand') ?? actions.find(x=>x.type==='PassPriority');
          if(!action && waiting.type==='DeclareAttackers') action=actions.find(x=>x.type==='DeclareAttackers' && x.data.attacks?.length===0);
          if(!action && waiting.type==='DeclareBlockers') action=actions.find(x=>x.type==='DeclareBlockers' && x.data.assignments?.length===0);
          if(!action) throw Error('No accepted driver action in '+waiting.type);
          await a.submitAction(action,actor);
          seen.add(actor); actionCounts[action.type]=(actionCounts[action.type]??0)+1; finished++; lastTurn=full.turn_number;
        }
        results.push({players:count,seed:initial.state.rng_seed,steps:finished,lastTurn,actors:[...seen].sort(),actionCounts,privacyChecks});
      } finally {a.dispose();}
    }
    return results;
  });
  const evidence={pin,producerReferenceRun:provenance.referenceRun,digests,method:'Phase original FreeForAll, engine-published legal actions; hands checked through each viewer-filtered state',results:report};
  await mkdir(dirname(output),{recursive:true});
  await writeFile(output,JSON.stringify(evidence,null,2));console.log(JSON.stringify(evidence));
} finally {await browser.close();}
