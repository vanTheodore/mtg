import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import phasePin from '../../docs/PHASE-UPSTREAM-PIN.json';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Printed card from the exact Phase 001873 integration-card fixture. The game
// starts via the normal INIT ABI: no state, window or control field is patched.
const mindslaver = JSON.parse(readFileSync('tests/e2e/fixtures/mindslaver-001873.json','utf8'));

if ((process.env.MESA_EXPECTED_PHASE ?? phasePin.commit) === '001873be20c735bc84321999b35ae14bf25cf18e') test('Control real: decisión, pase, cancelación, carrera, obsolescencia y privacidad', async ({page}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
  await installEngineWorkerTrace(page);
  await page.route('**/api.scryfall.com/**', route=>route.abort());
  await page.goto('/?e2e-scenario=priority-empty');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90000});
  const enginePin=await page.evaluate(async()=>{
    const response=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'});
    if(!response.ok) throw Error('Missing E2E engine manifest');
    return (await response.json()).inputs?.phasePinCommit;
  });
  expect(enginePin).toBe('001873be20c735bc84321999b35ae14bf25cf18e');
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
  await expect(page.locator('.board-overlay .arc[data-kind="target"]').first()).toBeAttached();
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
  const result=(await readEngineWorkerTrace(page)).find((e):e is WorkerTraceResponse=>
    e.kind==='response' && e.id===sent?.id && e.workerId===sent?.workerId);
  expect(result?.reply?.pass_turn_cancel_seats).toEqual([1]);
  expect(result?.reply?.private_pass_turn_shortcuts_present).toBe(false);
  expect(result?.reply?.visible_auto_pass_seats ?? []).not.toContain('1');
  const cancel=page.locator('[data-decision-cancel="cancel-auto-pass"]');
  await expect(cancel).toBeVisible();
  const cancellationBefore=await readEngineWorkerTrace(page);
  await cancel.click();
  await expect(cancel).toHaveCount(0);
  const cancellationTrace=(await readEngineWorkerTrace(page)).slice(cancellationBefore.length);
  const cancellation=cancellationTrace.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='CancelAutoPass');
  expect((cancellation?.payload as any)?.actor).toBe(0);
  const cancelled=cancellationTrace.find((e):e is WorkerTraceResponse=>e.kind==='response' && e.id===cancellation?.id && e.workerId===cancellation?.workerId);
  expect(cancelled?.reply?.ok).toBe(true);
  expect(cancelled?.reply?.pass_turn_cancel_seats ?? []).toEqual([]);
  // The pass parked on P0's response to the controlled player's spell. Pass
  // that real response window to reach a fresh decision owned by P1.
  await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    for(let i=0;i<12;i++) {
      const s=session.snapshot!;
      if(s.viewer===0 && s.state.active_player===1 && s.state.waiting_for.type==='Priority' && s.state.waiting_for.data?.player===1) return;
      if(session.needsHandoff) session.confirmHandoff();
      const action=s.legal.actions.find((a:any)=>a.type==='PassPriority');
      if(!action) throw Error('No pass to delegated window: '+JSON.stringify(s.state.waiting_for));
      const outcome=await session.dispatch(action);
      if(outcome.kind!=='accepted') throw Error('Could not reach delegated window: '+JSON.stringify(outcome));
    }
    throw Error('Delegated priority did not return');
  });

  // The queue is held deliberately to reproduce the race, but the window,
  // recommendation, authority and both actions are from the live Phase game.
  await controls.locator('button[data-priority-mode="AutoPass"]').click();
  await expect(controls).toHaveAttribute('data-engine-priority-mode','AutoPass');
  await expect(controls).toHaveAttribute('data-priority-sync','synced');
  const raceBefore=await readEngineWorkerTrace(page);
  const race=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const s=session.snapshot!;
    const actions=[...s.legal.actions,...Object.values(s.legal.by_object).flat()] as any[];
    const action=actions.find(a=>a.type==='CastSpell' && s.state.objects[String(a.data?.object_id)]?.name==='Lightning Bolt');
    if(!action || !s.auto_pass_recommended || s.viewer!==0 || s.state.waiting_for.data?.player!==1)
      throw Error('Missing real delegated recommended priority window: '+JSON.stringify({recommended:s.auto_pass_recommended,viewer:s.viewer,waiting:s.state.waiting_for}));
    let unblock!:()=>void;
    (session as any).queue=new Promise<void>(resolve=>{unblock=resolve;});
    session.setTutorialAutomationActive(false);
    (session as any).maybeAutoPass();
    await Promise.resolve();
    const automaticPending=(session as any).autoPassGate.pending;
    const client=(session as any).client;
    const original=client.action.bind(client);
    // Stop subsequent automatic windows only after the real manual response;
    // the competing recommendation has already entered the blocked queue.
    client.action=async (...args:any[])=>{
      const reply=await original(...args);
      if(args[1]?.type==='CastSpell') session.setTutorialAutomationActive(true);
      return reply;
    };
    try {
      const pending=session.dispatch(action);
      (session as any).maybeAutoPass();
      const held=(session as any).autoPassGate.held;
      unblock();
      const outcome=await pending;
      await (session as any).queue;
      return {automaticPending,held,outcome};
    } finally { client.action=original; session.setTutorialAutomationActive(true); }
  });
  expect(race.automaticPending).toBe(true);
  expect(race.held).toBe(true);
  expect(race.outcome.kind).toBe('accepted');
  const raceActions=(await readEngineWorkerTrace(page)).slice(raceBefore.length)
    .filter((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP);
  expect((raceActions[0]?.payload as any)?.action?.type).toBe('CastSpell');
  expect((raceActions[0]?.payload as any)?.actor).toBe(0);
  await expect(app).toHaveAttribute('data-waiting','TargetSelection');

  // Advance a genuine delegated decision, then retry its old expectation at
  // both boundaries. Neither the queue nor Phase may apply it twice.
  const staleBefore=await readEngineWorkerTrace(page);
  const stale=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    session.setPriorityMode('Standard');
    await (session as any).queue;
    const s=session.snapshot!;
    const actions=[...s.legal.actions,...Object.values(s.legal.by_object).flat()] as any[];
    if(s.viewer!==0 || s.state.waiting_for.type!=='TargetSelection' || s.state.waiting_for.data?.player!==1)
      throw Error('Not a genuine delegated target decision: '+JSON.stringify(s.state.waiting_for));
    const action=actions.find(a=>a.type==='ChooseTarget');
    if(!action) throw Error('No legal delegated target action for stale test');
    const expected={viewer:s.viewer,revision:s.revision,window:s.state.waiting_for.type,game:session.gameGeneration};
    const accepted=await session.dispatch(action,expected);
    const rejected=await session.dispatch(action,expected);
    const engine=await (session as any).client.action(expected.viewer,action,expected.revision);
    return {accepted,rejected,engine,revision:session.snapshot!.revision};
  });
  expect(stale.accepted.kind).toBe('accepted');
  expect(stale.rejected).toMatchObject({kind:'stale',code:'snapshot_changed_before_dispatch'});
  expect(stale.engine).toMatchObject({ok:false,code:'stale_action'});
  const staleTrace=(await readEngineWorkerTrace(page)).slice(staleBefore.length);
  expect(staleTrace.filter((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as any)?.action?.type==='ChooseTarget')).toHaveLength(2);

  // Finish the controlled turn using Phase's published legal actions; the
  // original controller must lose access to the other hand afterward.
  const restored=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    for(let i=0;i<100;i++) {
      const s=session.snapshot!;
      if(s.outcome) throw Error('Game ended before authority restoration');
      if(session.needsHandoff) session.confirmHandoff();
      if(s.state.active_player===0 && s.state.turn_number>14 && s.viewer===0 && s.state.waiting_for.type==='Priority') {
        const hand=s.state.players.find((p:any)=>p.id===1)?.hand ?? [];
        return {viewer:s.viewer,owner:s.state.waiting_for.data?.player,submitters:s.viewer_interaction?.authorizedSubmitters,
          visible:hand.filter((id:number)=>s.state.objects[String(id)]?.display_visible_to_viewer===true).length,handCount:hand.length};
      }
      const all=[...s.legal.actions,...Object.values(s.legal.by_object).flat()] as any[];
      const action=all.find(a=>a.type==='DeclareAttackers' && a.data.attacks?.length===0)
        ?? all.find(a=>a.type==='DeclareBlockers' && a.data.assignments?.length===0)
        ?? all.find(a=>a.type==='PassPriority');
      if(!action) throw Error('No progression action: '+s.state.waiting_for.type);
      const r=await session.dispatch(action);
      if(r.kind!=='accepted' && r.kind!=='stale') throw Error('Progression rejected: '+JSON.stringify(r));
    }
    throw Error('Did not reach next uncontrolled turn');
  });
  expect(restored).toMatchObject({viewer:0,owner:0,submitters:[0],visible:0});
  expect(restored.handCount).toBeGreaterThan(0);
  await expect(page.getByRole('region',{name:'Mano controlada · Jugador 2'})).toHaveCount(0);

  const nextSeat=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    for(let i=0;i<60;i++) {
      const s=session.snapshot!;
      if(s.viewer===1 && s.state.waiting_for.type==='Priority' && s.state.waiting_for.data?.player===1) {
        const own=s.state.players.find((p:any)=>p.id===1)?.hand ?? [];
        const other=s.state.players.find((p:any)=>p.id===0)?.hand ?? [];
        return {viewer:s.viewer,owner:s.state.waiting_for.data.player,authorized:s.viewer_interaction?.authorizedSubmitters,
          canSubmit:s.viewer_interaction?.canSubmit,handoff:session.needsHandoff,own:own.length,
          ownVisible:own.filter((id:number)=>s.state.objects[String(id)]?.display_visible_to_viewer===true).length,
          otherVisible:other.filter((id:number)=>s.state.objects[String(id)]?.display_visible_to_viewer===true).length};
      }
      if(s.outcome) throw Error('Game ended before P1 authority returned');
      if(session.needsHandoff) session.confirmHandoff();
      const all=[...s.legal.actions,...Object.values(s.legal.by_object).flat()] as any[];
      const action=all.find(a=>a.type==='DeclareAttackers' && a.data.attacks?.length===0)
        ?? all.find(a=>a.type==='DeclareBlockers' && a.data.assignments?.length===0)
        ?? all.find(a=>a.type==='PassPriority');
      if(!action) throw Error('No progression to P1: '+s.state.waiting_for.type);
      const result=await session.dispatch(action);
      if(result.kind!=='accepted' && result.kind!=='stale') throw Error('Progression to P1 rejected: '+JSON.stringify(result));
    }
    throw Error('P1 did not regain priority');
  });
  expect(nextSeat).toMatchObject({viewer:1,owner:1,authorized:[1],canSubmit:true,handoff:true,otherVisible:0});
  expect(nextSeat.own).toBeGreaterThan(0);
  expect(nextSeat.ownVisible).toBe(nextSeat.own);
  const handoff=page.getByRole('dialog',{name:'Paso de asiento'});
  await expect(handoff).toBeVisible();
  await expect(page.getByRole('region',{name:/Tu mano/})).toHaveCount(0);
  await handoff.getByRole('button',{name:'Estoy listo'}).click();
  await expect(page.getByRole('region',{name:'Tu mano · Jugador 2'})).toBeAttached();
});
