import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Printed card from the exact Phase 001873 integration-card fixture. The game
// starts via the normal INIT ABI: no state, window or control field is patched.
const mindslaver = JSON.parse(readFileSync('tests/e2e/fixtures/mindslaver-001873.json','utf8'));

if (process.env.MESA_EXPECTED_PHASE === '001873be20c735bc84321999b35ae14bf25cf18e') test('Mindslaver real: el controlador juega una carta y solicita pasar el turno controlado', async ({page}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
  await installEngineWorkerTrace(page);
  await page.route('**/api.scryfall.com/**', route=>route.abort());
  await page.goto('/?e2e-scenario=priority-empty');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90000});
  const setup = await page.evaluate(async card => {
    const path='/src/lib/game/session.svelte.ts';
    const {session}=await import(/* @vite-ignore */ path);
    const catalog=await fetch('/data/cards.json').then(r=>r.json());
    catalog.mindslaver=card;
    // Suppress only Mesa's automatic driver during scripted setup. Each action
    // is an actual Phase legal action sent through the real Worker and queue.
    session.setTutorialAutomationActive(true);
    session.setFullControlForNextStart(true);
    await session.start(catalog,{player:{main_deck:[...Array(32).fill('Plains'),...Array(8).fill('Mindslaver')]},opponent:{main_deck:[...Array(32).fill('Mountain'),...Array(8).fill('Lightning Bolt')]}},42);
    if(!session.snapshot) throw Error('No initial snapshot: '+session.error);
    let activated=false, casts=0, targets=0;
    for(let i=0;i<600;i++) {
      const s=session.snapshot!;
      if(s.outcome) throw Error('Game ended before controlled turn');
      if(session.needsHandoff) session.confirmHandoff();
      const objects=s.state.objects;
      const all=[...s.legal.actions,...Object.values(s.legal.by_object).flat()] as any[];
      const find=(f:(a:any)=>boolean)=>all.find(f);
      const mind=Object.values(objects).find((o:any)=>o.name==='Mindslaver' && o.zone==='Battlefield' && o.controller===0) as any;
      if(activated && s.state.active_player===1 && s.state.phase==='PreCombatMain' && s.viewer===0 && s.state.waiting_for.type==='Priority' && s.state.waiting_for.data?.player===1) {
        const land=find(a=>a.type==='PlayLand' && objects[String(a.data?.object_id)]?.owner===1);
        if(!land) throw Error('No controlled land offer');
        const unauthorized=await (session as any).client.action(1,land,s.revision);
        if(unauthorized.ok) throw Error('Controlled player improperly authorized');
        return {steps:i,casts,targets,turn:s.state.turn_number,land:land.data.object_id,viewer:s.viewer,
          owner:s.state.waiting_for.data?.player,submitters:s.viewer_interaction?.authorizedSubmitters,
          unique:s.derived.unique_authorized_submitter,unauthorized:unauthorized.code};
      }
      let action=find(a=>a.type==='MulliganDecision' && JSON.stringify(a.data.choice).includes('Keep'));
      if(!action && s.state.waiting_for.type==='TargetSelection') action=find(a=>JSON.stringify(a.data).includes('"Player":1'));
      if(!action && mind && !activated) action=find(a=>a.type==='ActivateAbility' && a.data.source_id===mind.id);
      if(!action && s.viewer===0 && !activated) action=find(a=>a.type==='CastSpell' && objects[String(a.data.object_id)]?.name==='Mindslaver');
      if(!action) action=find(a=>a.type==='PlayLand');
      if(!action && s.viewer===0 && s.state.phase==='PreCombatMain' && s.state.active_player===0 && !activated && (mind || Object.values(objects).some((o:any)=>o.name==='Mindslaver' && o.zone==='Hand' && o.controller===0)))
        action=find(a=>a.type==='TapLandForMana'||a.type==='ActivateManaSource');
      if(!action) action=find(a=>a.type==='DeclareAttackers' && a.data.attacks?.length===0) ?? find(a=>a.type==='DeclareBlockers' && a.data.assignments?.length===0) ?? find(a=>a.type==='PassPriority');
      if(!action) throw Error(`No setup action at ${i}: ${s.state.waiting_for.type}`);
      const isActivation=action.type==='ActivateAbility' && mind && action.data.source_id===mind.id;
      const result=await session.dispatch(action);
      if(result.kind==='stale') continue; // choose again from the new Phase window
      if(result.kind!=='accepted') throw Error(`Setup action ${i} ${action.type}: ${JSON.stringify(result)}`);
      if(isActivation) activated=true;
      if(action.type==='CastSpell' && objects[String(action.data.object_id)]?.name==='Mindslaver') casts++;
      if(action.type==='ChooseTarget' && isActivation===false) targets++;
    }
    throw Error('Controlled turn not reached');
  }, mindslaver);
  expect(setup).toMatchObject({viewer:0,owner:1,submitters:[0],unique:0});
  expect(setup.casts).toBeGreaterThan(0);
  expect(setup.targets).toBeGreaterThan(0);
  const app=page.locator('.app');
  await expect(app).toHaveAttribute('data-viewer','0');
  await expect(page.getByRole('region',{name:'Mano controlada · Jugador 2'})).toBeAttached();
  await page.getByRole('button',{name:/ver toda la mano/}).filter({visible:true}).click();
  const drawer=page.getByRole('dialog',{name:/Mano \(/});
  await expect(drawer).toBeVisible();
  const before=await readEngineWorkerTrace(page);
  await drawer.locator(`[data-card-id="${setup.land}"]`).click();
  await expect(drawer).not.toBeVisible();
  await expect.poll(async () => {
    const entries=(await readEngineWorkerTrace(page)).slice(before.length);
    const request=entries.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='PlayLand');
    return entries.some((e):e is WorkerTraceResponse=>e.kind==='response' && e.id===request?.id && e.workerId===request?.workerId && e.reply?.ok===true);
  }).toBe(true);
  const after=await readEngineWorkerTrace(page);
  const played=after.slice(before.length).find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='PlayLand');
  expect((played?.payload as any)?.actor).toBe(0);
  expect((played?.payload as any)?.action?.data?.object_id).toBe(setup.land);

  // A controlled player's actual Mountain supplies the mana for a real Bolt.
  // The subsequent target is selected through Mesa, not through the setup driver.
  const manaBefore=await readEngineWorkerTrace(page);
  await page.getByRole('region',{name:'Campo de batalla · Jugador 2'}).getByRole('button',{name:/Mountain.*Producir maná/}).last().click({timeout:15000});
  await expect.poll(async()=>{
    const entries=(await readEngineWorkerTrace(page)).slice(manaBefore.length);
    const req=entries.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='TapLandForMana');
    return entries.some(e=>e.kind==='response' && e.id===req?.id && e.workerId===req?.workerId && e.reply?.ok===true);
  }).toBe(true);
  const bolt=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */ path);
    const next=session.snapshot!;
    const cast=Object.values(next.legal.by_object).flat().find((a:any)=>a.type==='CastSpell' && next.state.objects[String(a.data?.object_id)]?.name==='Lightning Bolt') as any;
    if(!cast) throw Error('No controlled Bolt cast');
    return cast.data.object_id;
  });
  await page.getByRole('button',{name:/ver toda la mano/}).filter({visible:true}).click();
  await drawer.locator(`[data-card-id="${bolt}"]`).click();
  await expect(app).toHaveAttribute('data-waiting','TargetSelection');
  const target=page.locator('[data-player-target-button="true"]').first();
  await expect(target).toBeEnabled();
  const targetBefore=await readEngineWorkerTrace(page);
  await target.click();
  await expect.poll(async()=>{
    const entries=(await readEngineWorkerTrace(page)).slice(targetBefore.length);
    const req=entries.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='ChooseTarget');
    return entries.some(e=>e.kind==='response' && e.id===req?.id && e.workerId===req?.workerId && e.reply?.ok===true);
  }).toBe(true);
  await expect(app).toHaveAttribute('data-waiting','Priority');

  await page.locator('details[data-decision-tiers] summary').click();
  const controls=page.locator('[data-advanced-surface]');
  await controls.locator('button[data-priority-mode="SkipLowUseWindows"]').click();
  await expect(controls).toHaveAttribute('data-engine-priority-mode','SkipLowUseWindows');
  await expect(controls).toHaveAttribute('data-priority-sync','synced');
  const prior=await readEngineWorkerTrace(page);
  const offer=[...prior].reverse().find((e):e is WorkerTraceResponse=>e.kind==='response' && !!e.reply?.pass_turn_submission)?.reply?.pass_turn_submission;
  expect(offer).toBeTruthy();
  await controls.locator('[data-auto-pass-until="EndOfCurrentTurn"]').click();
  await expect.poll(async()=>{
    const entries=(await readEngineWorkerTrace(page)).slice(prior.length);
    const request=entries.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='SetAutoPass');
    return entries.some(e=>e.kind==='response' && e.id===request?.id && e.workerId===request?.workerId && e.reply?.ok===true);
  }).toBe(true);
  const sent=(await readEngineWorkerTrace(page)).slice(prior.length).find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='SetAutoPass');
  expect((sent?.payload as any)?.actor).toBe(0);
  expect((sent?.payload as any)?.pass_turn_submission).toEqual(offer);
});
