// Generate a developed synthetic game with Phase's real engine and accepted
// actions. The full state contains synthetic hidden hands; keep it out of public
// evidence. No object, phase, decision or legal offer is fabricated.
import { chromium } from 'playwright-core';
import {createHash} from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
const phaseDir = resolve(process.env.PHASE_ORIGINAL_DIR ?? '/tmp/phase6-work/oracle');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:5192';
const output = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-developed-pinned-private');
const creatureGoal = Number(process.env.PHASE_DEVELOPED_CREATURES ?? 4);
if (!Number.isInteger(creatureGoal) || creatureGoal < 1 || creatureGoal > 12) throw new Error('Invalid creature goal');
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (pin !== '001873be20c735bc84321999b35ae14bf25cf18e') throw Error('Wrong Phase pin');
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
const expected = '91affaa6499a2717cae2f35d0865dda826b625f01dea8ede37a06c30bb24db16';
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw Error('Missing Phase binary provenance');
if (createHash('sha256').update(await readFile(join(phaseDir,'client/src/wasm/engine_wasm_bg.wasm'))).digest('hex')!==expected) throw Error('Wrong original WASM');
const response=await fetch(new URL('/src/wasm/engine_wasm_bg.wasm',phaseUrl));if(!response.ok)throw Error('WASM unavailable');
const hash=createHash('sha256');for await(const bytes of response.body)hash.update(bytes);if(hash.digest('hex')!==expected)throw Error('Wrong served WASM');
const minBattlefield=Number(process.env.PHASE_DENSE_MIN_BATTLEFIELD??24);
if (!Number.isInteger(minBattlefield)||minBattlefield<12||minBattlefield>50)throw Error('Invalid battlefield goal');
const cards = {...JSON.parse(await readFile('static/data/cards.json', 'utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json', 'utf8'))};
await mkdir(output, {recursive:true});
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,args:['--no-sandbox','--disable-dev-shm-usage'],env:{...process.env,...(process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH?{LD_LIBRARY_PATH:process.env.PLAYWRIGHT_CHROMIUM_LIB_PATH}:{})}});
try {
  const page = await browser.newPage();
  await page.route('**/card-data.json', r => r.fulfill({json:cards}));
  await page.route('**/scryfall-data.json', r => r.fulfill({json:{}}));
  await page.route('**/scryfall-sets.json', r => r.fulfill({json:{}}));
  await page.goto(phaseUrl, {waitUntil:'domcontentloaded'});
  const generated = await page.evaluate(async ({creatureGoal,minBattlefield}) => {
    const {WasmAdapter} = await import('/src/adapter/wasm-adapter.ts');
    const {FORMAT_DEFAULTS} = await import('/src/stores/multiplayerStore.ts');
    for (let attempt=0; attempt<5; attempt++) {
      const adapter = new WasmAdapter(); await adapter.initialize();
      const deck = {main_deck:[...Array(24).fill('Mountain'),...Array(12).fill('Raging Goblin'),...Array(4).fill('Lightning Bolt')]};
      const random=Math.random;
      try { Math.random=()=> (42+attempt)/Number.MAX_SAFE_INTEGER; await adapter.initializeGame({player:deck,opponent:deck,ai_decks:[],ai_difficulties:[]},FORMAT_DEFAULTS.Limited,2,undefined,0); } finally { Math.random=random; }
      const control={type:'SetPriorityPassingMode',data:{mode:'FullControl'}};
      await adapter.submitAction(control,0); await adapter.submitAction(control,1);
      const trace=[];
      for (let step=0; step<600; step++) {
        const saved=JSON.parse(await adapter.exportPersistenceState()), state=saved.state, waiting=state.waiting_for;
        const actor=waiting.type==='MulliganDecision' ? waiting.data.pending[0]?.player : waiting.data?.player ?? state.priority_player;
        if (!Number.isInteger(actor)) break;
        const ownCreatures=state.battlefield.filter(id=>state.objects[id]?.controller===0 && state.objects[id]?.name==='Raging Goblin').length;
        if (waiting.type==='DeclareAttackers' && actor===0 && ownCreatures>=creatureGoal && state.battlefield.length>=minBattlefield) {
          adapter.dispose(); return {saved, trace};
        }
        const legal=await adapter.getLegalActionsForViewer(actor);
        const actions=[...legal.actions,...Object.values(legal.legalActionsByObject).flat()];
        let action=actions.find(x=>x.type==='MulliganDecision' && x.data.choice.type==='Keep');
        if (!action && waiting.type==='Priority') {
          const creatures=state.battlefield.filter(id=>state.objects[id]?.controller===actor && state.objects[id]?.name==='Raging Goblin').length;
          const lands=state.battlefield.filter(id=>state.objects[id]?.controller===actor && state.objects[id]?.name==='Mountain' && !state.objects[id]?.tapped).length;
          action=actions.find(x=>x.type==='PlayLand') ?? (creatures<creatureGoal && lands>=1 ? actions.find(x=>x.type==='CastSpell' && state.objects[x.data.object_id]?.name==='Raging Goblin') : null) ?? actions.find(x=>x.type==='PassPriority');
        }
        if (!action && waiting.type==='DeclareAttackers') action={type:'DeclareAttackers',data:{attacks:[],bands:[]}};
        if (!action && waiting.type==='DeclareBlockers') action={type:'DeclareBlockers',data:{assignments:[]}};
        if (!action && (waiting.type==='DiscardDownToHandSize'||waiting.type==='DiscardToHandSize')) {
          // Use only the exact engine offer; never select private cards in a report.
          action=actions.find(x=>x.type==='SelectCards'||x.type==='DiscardCards');
        }
        if (!action) break;
        await adapter.submitAction(action,actor);
        trace.push({step,actor,phase:state.phase,waiting:waiting.type,action:action.type,battlefield:state.battlefield.length,hand0:state.players[0].hand.length});
      }
      adapter.dispose();
    }
    throw new Error('No developed state found in five real games');
  }, {creatureGoal,minBattlefield});
  const s=generated.saved.state;
  // The adapter draws its seed at initialization; never label that game as 42.
  if (!Number.isSafeInteger(s.rng_seed)) throw new Error('Phase did not expose a reproducible game seed');
  await writeFile(join(output,'developed.json'),JSON.stringify({id:'developed',seed:s.rng_seed,state:s}));
  await writeFile(join(output,'provenance.json'),JSON.stringify({pin,provenance,engineWasmSha256:expected,method:'Phase original WASM engine, actions accepted, no state patched',trace:generated.trace,turn:s.turn_number,phase:s.phase,battlefield:s.battlefield.length,hand0:s.players[0].hand.length},null,2));
  console.log(JSON.stringify({turn:s.turn_number,phase:s.phase,battlefield:s.battlefield.length,hand0:s.players[0].hand.length,actions:generated.trace.length,output}));
} finally {await browser.close();}
