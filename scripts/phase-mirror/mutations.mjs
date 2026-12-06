// Integrated mutation test: mutate the served Svelte client modules, not the
// observed projection, engine replies or screenshots. Each mutant runs the real
// UI and WASM from the same genuinely played sacrifice position. Phase upstream
// and the engine remain untouched. These seven tests are narrowly scoped to
// this interaction; they are not a proof of the entire differential oracle.
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { observe, differences } from './compare.mjs';

const phaseDir = resolve(process.env.PHASE_CHECKOUT ?? '../phase');
const phaseUrl = process.env.PHASE_ORIGINAL_URL ?? 'http://127.0.0.1:4173';
const mesaUrl = process.env.MESA_MIRROR_URL ?? 'http://127.0.0.1:5173';
const out = resolve(process.env.PHASE_MIRROR_OUTPUT ?? 'test-results/phase-mirror-mutations');
const pin = JSON.parse(await readFile('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
if (execFileSync('git', ['-C', phaseDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() !== pin) throw Error('Incorrect Phase pin');
execFileSync('git', ['-C', phaseDir, 'diff', '--exit-code'], { stdio: 'inherit' });
execFileSync('bun', ['run', 'phase:audit'], { stdio: 'inherit' });
execFileSync('bun', ['scripts/engine-cache.ts', 'verify', '--kind', 'wasm-e2e', '--dir', 'static/wasm-e2e', '--require-ci'], { stdio: 'inherit' });
const provenance = JSON.parse(await readFile(join(phaseDir, 'client/src/wasm/mirror-provenance.json'), 'utf8'));
if (provenance.phaseCommit !== pin || !provenance.referenceRun) throw Error('Phase engine provenance missing');
const raw = await readFile('tests/e2e/fixtures/genuine-sacrifice.json'), fixture = JSON.parse(raw);
const candidates = fixture.state.waiting_for.data.cards, [id, other] = candidates;
if (fixture.state.waiting_for.type !== 'EffectZoneChoice' || candidates.length !== 2) throw Error('Expected genuine sacrifice');
const db = { ...JSON.parse(await readFile('static/data/cards.json', 'utf8')), ...JSON.parse(await readFile('static/data/catalog/packs/10e.json', 'utf8')) };
const mutants = [
  { id:'missing-candidate', module:'/src/lib/game/board-choice.ts', from:'eligible: list.cards,', to:'eligible: list.cards.slice(1),', kind:'selectable entities' },
  { id:'requires-confirmation', module:'/src/lib/game/board-choice.ts', from:'immediate: list.min === 1 && list.max === 1', to:'immediate: false', kind:'cardinality and gestures' },
  { id:'wrong-object', module:'/src/lib/game/session.svelte.ts', from:'selectFromListAction(prompt, [id])', to:'selectFromListAction(prompt, [prompt.cards.find(candidate => candidate !== id)])', kind:'action and resulting state' },
  { id:'wrong-actor', module:'/src/lib/engine/client.ts', from:'\t\t\tactor,\n\t\t\taction,\n\t\t\texpected_revision:', to:'\t\t\tactor: action.type === "SelectCards" ? 1 : actor,\n\t\t\taction,\n\t\t\texpected_revision:', kind:'actor and acceptance' },
  { id:'missing-dispatch', module:'/src/lib/game/session.svelte.ts', from:'if (action && s) void this.dispatch(action, {', to:'if (false && action && s) void this.dispatch(action, {', kind:'gesture and missing transition' },
  { id:'missing-feedback', module:'/src/lib/components/BoardCard.svelte', from:'<span class="choice-badge ', to:'<span style="display:none" class="choice-badge ', kind:'visual feedback' },
  { id:'displaced-lands', module:'/src/lib/components/Battlefield.svelte', style:true, from:'grid-column: 1; grid-row: 1;', to:'grid-column: 3; grid-row: 1;', kind:'geometry' }
];
await mkdir(out, { recursive:true });
const browser = await chromium.launch({ executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu'] });
const opts = { viewport:{width:1440,height:900}, locale:'es-419', colorScheme:'dark', reducedMotion:'reduce', serviceWorkers:'block' };
const report = { phaseCommit:pin, provenance, fixtureSha256:createHash('sha256').update(raw).digest('hex'), mesaCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(), mesaDirty:Boolean(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim()), conditions:opts,
  scope:'All mutants alter a served client module/style before initialization; no Phase source, engine response, projected observation or screenshot is edited. Same real-game position and pointer gesture. Seven independent faults cover this one choice only; missing feedback and moved lands are detected against the unmutated rendered baseline and Phase, not by claiming global pixel parity.', results:[] };
const installTrace = page => page.addInitScript(() => {
  window.__wire=[]; const Native=window.Worker;
  window.Worker=class extends Native {
    constructor(url,opts){ super(url,opts); this.pending=new Map(); this.addEventListener('message',e=>{const rec=this.pending.get(e.data?.id); if(!rec)return; const p=e.data.data,m=e.data.reply;rec.accepted=p ? p.kind==='completed' && p.outcome?.status==='applied' && p.pair?.kind==='read' : m?.ok===true; rec.code=m?.code; this.pending.delete(e.data.id)}); }
    postMessage(m,t){ const cmd=m?.request?.command;const action=cmd?.kind==='action'?cmd.action:m?.op===2?m.payload?.action:null;if(action?.type==='SelectCards'){const {interactionActionId,interaction_action_id,...rest}=action;const rec={actor:cmd?.actor??m.payload?.actor,action:rest};this.pending.set(m.id,rec);window.__wire.push(rec)} if(t===undefined)super.postMessage(m);else super.postMessage(m,t); }
  };
});
const phaseSnapshot = p => p.evaluate(async()=>{const s=(await import('/src/stores/gameStore.ts')).useGameStore.getState();return JSON.parse(JSON.stringify({state:s.gameState,viewer:0,legalActions:s.legalActions,byObject:s.legalActionsByObject}))});
const mesaSnapshot = p => p.evaluate(async()=>{const s=(await import('/src/lib/game/session.svelte.ts')).session.snapshot;return JSON.parse(JSON.stringify({state:s.state,viewer:s.viewer,legalActions:s.legal.actions,byObject:s.legal.by_object}))});
try {
  const context = await browser.newContext(opts); await context.route('**/api.scryfall.com/**',r=>r.abort()); await context.route('**/cards.scryfall.io/**',r=>r.abort());
  const phase=await context.newPage(); await installTrace(phase);
  await phase.route('**/card-data.json',r=>r.fulfill({json:db}));await phase.route('**/scryfall-data.json',r=>r.fulfill({json:{}}));await phase.route('**/scryfall-sets.json',r=>r.fulfill({json:{}}));
  await phase.addInitScript(()=>localStorage.setItem('phase-preferences',JSON.stringify({version:42,state:{language:'es',logPanelLastChoice:'closed',boardBackground:'air_angelic_sky',animationSpeedMultiplier:0,nativeEngineEnabled:false,priorityPassingMode:'FullControl'}})));
  await phase.goto(phaseUrl,{waitUntil:'domcontentloaded'});await phase.getByRole('button',{name:'Cargar estado de la partida',exact:true}).click({timeout:60000});await phase.getByRole('textbox').fill(JSON.stringify(fixture.state));await phase.getByRole('button',{name:'Cargar',exact:true}).click();await phase.getByTestId('player-area-0').waitFor({timeout:90000});
  const local=new URL(phase.url());if(local.searchParams.get('mode')!=='ai')throw Error('Phase import mode');local.searchParams.set('mode','local');await phase.goto(local.href,{waitUntil:'domcontentloaded'});await phase.getByTestId('player-area-0').waitFor({timeout:90000});
  const reference=observe(await phaseSnapshot(phase));
  for(const candidate of candidates) if(!await phase.locator(`[data-permanent-card="${candidate}"]`).count())throw Error('Phase candidate missing');
  const landId=fixture.state.battlefield.find(x=>fixture.state.objects[x].controller===0 && fixture.state.objects[x].name==='Swamp');
  const phaseLand=await phase.locator(`[data-permanent-card="${landId}"]`).boundingBox();
  await phase.mouse.move(0,0);await phase.screenshot({path:join(out,'phase-before.png')});
  await phase.locator(`[data-permanent-card="${id}"]`).click({position:{x:8,y:60}});
  await phase.waitForFunction(()=>window.__wire.some(e=>e.accepted===true),null,{timeout:30000});
  const referenceWire=await phase.evaluate(()=>window.__wire);
  if(referenceWire.length!==1 || referenceWire[0].actor!==0 || referenceWire[0].action.data.cards[0]!==id)throw Error('Phase did not send expected action');
  await phase.screenshot({path:join(out,'phase-after.png')});
  report.reference={candidateIds:candidates,action:referenceWire[0].action,actor:0,accepted:true,landX:phaseLand.x, before:'phase-before.png', after:'phase-after.png'};
  for(const mutant of [{id:'baseline',kind:'control'},...mutants]) {
    const row={id:mutant.id,kind:mutant.kind,status:'error'};report.results.push(row);
    const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message)); await installTrace(page);
    try {
      let applied=0;
      if(mutant.module) await page.route('**/src/lib/**',async(route,request)=>{
        const u=new URL(request.url());
        if(u.pathname!==mutant.module || Boolean(u.searchParams.has('type') && u.searchParams.get('type')==='style')!==Boolean(mutant.style))return route.continue();
        const response=await route.fetch(), body=await response.text(), parts=body.split(mutant.from);
        if(parts.length!==2)throw Error(`Mutation ${mutant.id} matched ${parts.length-1} times`);
        applied++;await route.fulfill({response,body:parts.join(mutant.to)});
      });
      await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:theme','dark');localStorage.setItem('mesa:handoffMode','turn');});
      await page.route('**/e2e-scenarios/mutation-sacrifice.json',r=>r.fulfill({json:{...fixture,id:'mutation-sacrifice'}}));
      await page.goto(`${mesaUrl}/?e2e-scenario=mutation-sacrifice`,{waitUntil:'domcontentloaded'});
      await page.locator('.app[data-waiting="EffectZoneChoice"][data-busy="false"]').waitFor({timeout:90000});
      await page.waitForFunction(()=>document.querySelector('.app')?.getAttribute('data-priority-sync-pending')==='false',null,{timeout:30000});
      await page.evaluate(async()=>{let s=(await import('/src/lib/game/session.svelte.ts')).session;s.fullControlSeats=[0,1]});
      const diff=differences(reference,observe(await mesaSnapshot(page))); if(diff.length)throw Error(`Initial engine position differs: ${JSON.stringify(diff).slice(0,600)}`);
      const card=page.locator(`section.battlefield[data-side="player"] [data-card-id="${id}"]`);
      const selectable=await card.getAttribute('data-targetable');
      const badge=await card.locator('xpath=ancestor::*[contains(@class,"host-wrap")][1]').locator('[data-choice-badge]').isVisible();
      const land=await page.locator(`section.battlefield[data-side="player"] [data-card-id="${landId}"]`).boundingBox();
      await page.mouse.move(0,0);await page.screenshot({path:join(out,`${mutant.id}-before.png`)});
      await card.click();
      // Wait for an actual receipt if one is expected; missing-action mutants
      // are allowed a full second for UI/worker scheduling before being judged.
      if(!['missing-candidate','requires-confirmation','missing-dispatch'].includes(mutant.id)) await page.waitForFunction(()=>window.__wire.some(e=>e.accepted!==undefined),null,{timeout:30000});
      else await page.waitForTimeout(1000);
      const wire=await page.evaluate(()=>window.__wire), sent=wire[0];
      const state=await mesaSnapshot(page), grave=state.state.players[0].graveyard;
      await page.screenshot({path:join(out,`${mutant.id}-after.png`)});
      row.images={before:`${mutant.id}-before.png`,after:`${mutant.id}-after.png`};
      row.actual={mutationApplications:applied,selectable,badge,landX:land.x,wire,chosenInGraveyard:grave.includes(id),otherInGraveyard:grave.includes(other),waiting:state.state.waiting_for.type};
      if(mutant.module && applied!==1)throw Error('Mutation was not applied exactly once');
      let detected=false;
      switch(mutant.id){
        case 'baseline': detected=selectable==='true' && badge && wire.length===1 && sent.actor===0 && sent.accepted===true && !differences(sent.action,report.reference.action).length && grave.includes(id); break;
        case 'missing-candidate': detected=selectable==='false' && wire.length===0; break;
        case 'requires-confirmation': detected=wire.length===0 && await page.locator('[data-board-choice] button.primary').isVisible(); break;
        case 'wrong-object': detected=wire.length===1 && sent.actor===0 && sent.accepted===true && sent.action.data.cards[0]===other && grave.includes(other) && !grave.includes(id); break;
        case 'wrong-actor': detected=wire.length===1 && sent.actor===1 && sent.accepted===false && !grave.includes(id); break;
        case 'missing-dispatch': detected=wire.length===0 && !grave.includes(id) && state.state.waiting_for.type==='EffectZoneChoice'; break;
        case 'missing-feedback': detected=!badge && wire.length===1 && sent.accepted===true && grave.includes(id); break;
        case 'displaced-lands': detected=Math.abs(land.x-phaseLand.x)>150 && wire.length===1 && sent.accepted===true && grave.includes(id); break;
      }
      if(errors.length)throw Error(errors.join('; '));
      if(!detected)throw Error('Control/mutation was not detected by the stated observable');
      row.status=mutant.id==='baseline'?'control-passed':'mutation-detected';
    }catch(e){row.error=String(e)}finally{await page.close()}
  }
  await context.close();
} finally {await browser.close();await writeFile(join(out,'manifest.json'),JSON.stringify(report,null,2))}
console.log(JSON.stringify(report,null,2));
if(report.results.length!==8 || report.results.some(r=>r.status==='error'))process.exitCode=1;
