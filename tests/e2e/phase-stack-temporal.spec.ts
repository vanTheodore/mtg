import { expect, test } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace } from './support/engine-worker-trace';

// The first case mutates the DTO deliberately. It exercises presentation races,
// not an engine resolution. Names are synthetic and must be scrubbed at once.
test('una salida pierde autoridad, revocaciones y reentrada interrumpen la animación', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
  await page.goto('/?e2e-scenario=priority-long-stack');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  const result=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const original=session.snapshot;
    const top=original.state.stack.at(-1); const id=top.id, source=String(top.source_id);
    // Add a disclosure and select it as a real callout would be selected.
    session.snapshot={...original,derived:{...original.derived,stack_display_groups:[],stack_revealed_cards:{[id]:['Temporal Secret']}}};
    session.selectedStackEntryId=id; await tick();
    const hadReveal=document.body.textContent?.includes('Temporal Secret');
    const current=session.snapshot;
    // Remove the entry but keep the current source visible: the outgoing face
    // must still use the same artwork component, not a decorative placeholder.
    session.snapshot={...current,state:{...current.state,stack:current.state.stack.filter((e:{id:number})=>e.id!==id)},derived:{...current.derived,stack_display_groups:[],stack_revealed_cards:{}}};
    await tick();
    const visibleDeparture=document.querySelector(`[data-stack-departure="${id}"]`)?.textContent;
    // Revoke the source while it is already departing; no old face can linger.
    const hidden={...current.state.objects[source],name:'Hidden Card',display_visible_to_viewer:false};
    session.snapshot={...session.snapshot,state:{...session.snapshot.state,objects:{...session.snapshot.state.objects,[source]:hidden}}};
    await tick();
    const departing=document.querySelector(`[data-stack-departure="${id}"]`);
    const after={exists:!!departing,inert:departing?.hasAttribute('inert'),hidden:departing?.getAttribute('aria-hidden'),buttons:departing?.querySelectorAll('button').length,secret:document.documentElement.outerHTML.includes('Temporal Secret'),selected:session.selectedStackEntryId,face:departing?.textContent};
    // Reappearance cancels the stale exit rather than duplicating an ID.
    session.snapshot=original; await tick();
    const reentry={departures:document.querySelectorAll(`[data-stack-departure="${id}"]`).length,live:document.querySelectorAll(`button[data-stack-entry-id="${id}"]`).length};
    return {hadReveal,visibleDeparture,after,reentry};
  });
  expect(result.hadReveal).toBe(true);
  expect(result.visibleDeparture).toContain('Go for the Throat');
  expect(result.after).toMatchObject({exists:true,inert:true,hidden:'true',buttons:0,secret:false,selected:null});
  expect(result.after.face).toContain('Objeto en la pila');
  expect(result.after.face).not.toContain('Go for the Throat');
  expect(result.reentry).toEqual({departures:0,live:1});
});

// Same GameScenario is independently restored in each browser. P1's position
// is reached by a real P0 pass, not a patched state. To hold the otherwise
// automatically skipped P1 window, the test calls the existing temporary
// Full Control preference setter during the real privacy handoff.
test('dos contextos: revelación parcial y privacidad visual para ambos asientos', async ({browser,baseURL}) => {
  const contexts=await Promise.all([browser.newContext({baseURL}),browser.newContext({baseURL})]);
  try {
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    for(const page of pages) {
      await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','every');});
      // Deterministic image-service response for the owner's private card;
      // this makes the real presentation cache exercise the handoff boundary.
      await page.route('**/api.scryfall.com/**',route=>{
        const url=new URL(route.request().url());
        return url.searchParams.get('exact') === 'Private Untold'
          ? route.fulfill({json:{name:'Private Untold',image_uris:{normal:'https://cards.scryfall.io/normal/private-untold.jpg'}}})
          : route.abort();
      });
      await page.goto('/?e2e-scenario=stack-reveal-reflexive');
      await createBoardDriver(page).waitForDecision(90_000);
      await expect(page.locator('.app')).toHaveAttribute('data-viewer','0');
    }
    const [p0,p1]=pages;
    await expect(p0!.locator('.bottom-hand-dock')).toContainText('Private Untold');
    await p0!.locator('button[data-stack-entry-id="9"]').click();
    await expect(p0!.locator('[data-stack-revealed]')).toContainText('Library Beast');
    await p1!.locator('button[data-stack-entry-id="9"]').click();
    await expect.poll(()=>p1!.evaluate(()=>localStorage.getItem('mesa:scryfall:v3')?.includes('private untold') ?? false),{timeout:20_000}).toBe(true);
    await p1!.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
    const handoff=p1!.locator('.handoff');
    await expect(handoff).toBeVisible({timeout:30_000});
    await expect(p1!.locator('.app')).toHaveAttribute('data-viewer','1');
    // Hidden DOM and detached callout are checked while the barrier is up.
    await expect(p1!.locator('[data-stack-entry-id]')).toHaveCount(0);
    await expect(p1!.locator('[data-stack-callout]')).toHaveCount(0);
    await expect(p1!.locator('body')).not.toContainText('Private Untold');
    expect(await p1!.evaluate(()=>document.documentElement.outerHTML.includes('Private Untold'))).toBe(false);
    expect(await p1!.evaluate(()=>localStorage.getItem('mesa:scryfall:v3')?.toLowerCase().includes('private untold') ?? false)).toBe(false);
    const filtered=await p1!.evaluate(async()=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
      const reply=await session.client.view(1);
      session.setFullControl(true);
      return {viewer:reply.viewer,secret:JSON.stringify(reply).includes('Private Untold'),revealed:reply.derived.stack_revealed_cards['9']};
    });
    expect(filtered).toMatchObject({viewer:1,secret:false,revealed:['Library Beast']});
    await handoff.locator('button').click();
    await expect(p1!.locator('.app')).toHaveAttribute('data-viewer','1');
    await p1!.locator('button[data-stack-entry-id="9"]').click();
    await expect(p1!.locator('[data-stack-revealed]')).toContainText('Library Beast');
    expect(await p1!.evaluate(()=>document.documentElement.outerHTML.includes('Private Untold'))).toBe(false);
    await p1!.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
    await createBoardDriver(p1!).waitForDecision(30_000);
    await expect(p1!.locator('[data-stack-revealed]')).toHaveCount(0);
    await expect(p1!.locator('button[data-stack-entry-id="9"]')).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context=>context.close())); }
});

// A separate genuine run: no Full Control preference or setter. Both passes are
// automatic and both privacy curtains are exercised while the ability resolves.
test('autopase genuino cruza dos relevos sin exponer la mano ni conservar la presentación anterior', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('mesa:handoffMode','every'));
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=stack-reveal-reflexive');
  const app = page.locator('.app'), curtain = page.locator('.handoff');
  await expect(curtain).toBeVisible({timeout:90_000});
  await expect(app).toHaveAttribute('data-viewer','1');
  await expect(app).toHaveAttribute('data-auto-passes','1');
  await expect(page.locator('[data-stack-entry-id], [data-stack-callout], [data-stack-departure]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Private Untold');
  const before = await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const view=await session.client.view(1);
    return {full:session.fullControl, secret:view.state.objects['5'].name,
      revealed:view.derived.stack_revealed_cards?.['9'], stack:view.state.stack.map((e:{id:number})=>e.id)};
  });
  expect(before).toEqual({full:false,secret:'Hidden Card',revealed:['Library Beast'],stack:[9]});
  await curtain.getByRole('button',{name:'Estoy listo'}).click();
  await expect(app).toHaveAttribute('data-viewer','0',{timeout:30_000});
  await expect(curtain).toBeVisible();
  await expect.poll(async () => Number(await app.getAttribute('data-auto-passes'))).toBeGreaterThanOrEqual(2);
  await expect(page.locator('[data-stack-entry-id], [data-stack-callout], [data-stack-departure]')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('Private Untold');
  const after = await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const view=await session.client.view(1);
    return {full:session.fullControl,secret:view.state.objects['5'].name,revealed:view.derived.stack_revealed_cards?.['9'],
      stack:view.state.stack.map((e:{id:number})=>e.id),counters:view.state.objects['1'].counters};
  });
  expect(after).toMatchObject({full:false,secret:'Hidden Card',stack:[],counters:{P1P1:4}});
  expect(after.revealed).toBeUndefined();
  const trace=await readEngineWorkerTrace(page);
  const passes=trace.filter(event => event.kind==='request' && event.op===ENGINE_ACTION_OP && (event.payload as {action?:{type?:string}})?.action?.type==='PassPriority');
  expect(passes.length).toBeGreaterThanOrEqual(2);
  for (const action of passes) expect(trace.some(reply => reply.kind==='response' && reply.workerId===action.workerId && reply.id===action.id && reply.reply?.ok===true)).toBe(true);
});

// Real response on top of the reflexive, then Normal mode resolves both with
// four automatic passes and four private seat changes. Only the initial cast is
// held in Full Control; all resolution passes happen with it disabled.
test('una respuesta real y la habilidad revelada se resuelven en autopase a través de cuatro relevos', async ({page}) => {
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','every'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=stack-reveal-reflexive');
  const app=page.locator('.app'), curtain=page.locator('.handoff');
  await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  await page.locator('.bottom-hand-dock [data-card-id="5"]').first().click();
  await page.getByRole('button',{name:'Lanzar Private Untold',exact:true}).first().click();
  await expect(page.locator('.stack')).toHaveAttribute('data-count','2');
  await page.getByRole('button',{name:'Normal',exact:true}).click();
  for (const [index,expected] of [
    {viewer:1,stack:[9,5],counters:0}, {viewer:0,stack:[9],counters:0},
    {viewer:1,stack:[9],counters:0}, {viewer:0,stack:[],counters:4}
  ].entries()) {
    await expect(curtain).toBeVisible({timeout:30_000});
    await expect(app).toHaveAttribute('data-viewer',String(expected.viewer));
    await expect.poll(async()=>Number(await app.getAttribute('data-auto-passes'))).toBeGreaterThanOrEqual(index+1);
    await expect(page.locator('[data-stack-entry-id], [data-stack-callout], [data-stack-departure]')).toHaveCount(0);
    const filtered=await page.evaluate(async()=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
      const p1=await session.client.view(1);
      return {full:session.fullControl,stack:p1.state.stack.map((e:{id:number})=>e.id),
        counters:p1.state.objects['1'].counters?.P1P1 ?? 0, drawn:p1.state.objects['6'].name,
        revealed:p1.derived.stack_revealed_cards?.['9']};
    });
    expect(filtered.full).toBe(false);
    expect(filtered.stack).toEqual(expected.stack);
    expect(filtered.counters).toBe(expected.counters);
    if (index>=1) expect(filtered.drawn).toBe('Hidden Card');
    if (index<3) expect(filtered.revealed).toEqual(['Library Beast']);
    else expect(filtered.revealed).toBeUndefined();
    if (index<3) await curtain.getByRole('button',{name:'Estoy listo'}).click();
  }
  const trace=await readEngineWorkerTrace(page);
  const actions=trace.filter(event=>event.kind==='request' && event.op===ENGINE_ACTION_OP);
  expect(actions.some(event=>event.kind==='request' && (event.payload as {action?:{type?:string}})?.action?.type==='CastSpell')).toBe(true);
  const passes=actions.filter(event=>event.kind==='request' && (event.payload as {action?:{type?:string}})?.action?.type==='PassPriority');
  expect(passes.length).toBeGreaterThanOrEqual(4);
  for(const action of passes) expect(trace.some(reply=>reply.kind==='response' && reply.workerId===action.workerId && reply.id===action.id && reply.reply?.ok===true)).toBe(true);
});

// A real P1 Counterspell is answered by two real passes. On P0's last pass it
// resolves without changing the viewer; immediately pass the next published
// priority window while its inert exit is visibly in flight. No DTO is edited.
test('un relevo real interrumpe la salida visible de una respuesta resuelta', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','every'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=priority-resolve-own');
  const app=page.locator('.app'), handoff=page.locator('.handoff'), pass=page.locator('[data-decision-primary]').filter({hasText:'Pasar'});
  await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  await page.locator('.bottom-hand-dock [data-card-id]').filter({hasText:'Lightning Bolt'}).first().click();
  await page.getByRole('button',{name:/Lanzar Lightning Bolt/}).first().click();
  await page.locator('[data-target-choice]').filter({hasText:'Jugador 2'}).first().click();
  await expect(page.locator('.stack')).toHaveAttribute('data-count','1');
  await pass.click();
  await expect(handoff).toBeVisible();
  await expect(app).toHaveAttribute('data-viewer','1');
  // Hold the genuine response window; no state is injected.
  await page.evaluate(async()=>{const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path); session.setFullControl(true);});
  await handoff.getByRole('button',{name:'Estoy listo'}).click();
  await expect(app).toHaveAttribute('data-priority-sync-pending','false');
  await page.locator('.bottom-hand-dock [data-card-id]').filter({hasText:'Counterspell'}).first().click();
  await page.getByRole('button',{name:/Lanzar Counterspell/}).first().click();
  const target=page.locator('[data-target-choice]').filter({hasText:'Lightning Bolt'}).first();
  if(await target.isVisible().catch(()=>false)) await target.click();
  await expect(page.locator('.stack')).toHaveAttribute('data-count','2');
  const ids=await page.locator('button[data-stack-entry-id]').evaluateAll(nodes=>nodes.map(n=>Number(n.getAttribute('data-stack-entry-id'))));
  await pass.click();
  await expect(handoff).toBeVisible();
  await expect(app).toHaveAttribute('data-viewer','0');
  await handoff.getByRole('button',{name:'Estoy listo'}).click();
  await expect(app).toHaveAttribute('data-priority-sync-pending','false');
  // Observe actual animation and use the published button, not a direct engine
  // call. A frame callback is necessary to hit the in-flight race reliably.
  await page.evaluate(()=>{
    const w=window as typeof window & { __exitHandoff?: Record<string,unknown> };
    const started=performance.now();
    const frame=()=>{
      const ghost=document.querySelector<HTMLElement>('[data-stack-departure]');
      const button=document.querySelector<HTMLButtonElement>('[data-decision-primary]');
      const app=document.querySelector<HTMLElement>('.app');
      if(ghost && button && !button.disabled && app?.dataset.busy==='false' && app.dataset.prioritySyncPending==='false') {
        const animated=ghost.closest<HTMLElement>('.stack.leaving') ?? ghost;
        const animation=animated.getAnimations().find(a=>a.playState==='running');
        if(animation) {
          w.__exitHandoff={id:Number(ghost.dataset.stackDeparture),time:animation.currentTime,duration:animation.effect?.getComputedTiming().duration,opacity:getComputedStyle(animated).opacity,
            inert:ghost.inert,hidden:ghost.getAttribute('aria-hidden'),buttons:ghost.querySelectorAll('button').length,viewer:app.dataset.viewer,at:performance.now()};
          button.click();
          const observer=new MutationObserver(()=>{
            if(document.querySelector('.handoff')) {
              Object.assign(w.__exitHandoff!,{handoffAt:performance.now(),viewerAfter:app.dataset.viewer,ghostAfter:!!document.querySelector('[data-stack-departure]')});
              observer.disconnect();
            }
          });
          observer.observe(document.body,{childList:true,subtree:true});
          return;
        }
      }
      if(performance.now()-started<10000) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await pass.click();
  await expect(handoff).toBeVisible({timeout:15_000});
  const observation=await page.evaluate(()=>(window as typeof window & {__exitHandoff?:{id:number,time:number,duration:number,opacity:string,inert:boolean,hidden:string,buttons:number,viewer:string,at:number,handoffAt:number,viewerAfter:string,ghostAfter:boolean}}).__exitHandoff);
  expect(observation).toBeDefined();
  expect(ids).toContain(observation!.id);
  expect(observation).toMatchObject({inert:true,hidden:'true',buttons:0,viewer:'0',viewerAfter:'1',ghostAfter:false});
  expect(Number(observation!.opacity)).toBeGreaterThan(0);
  expect(Number(observation!.time)).toBeLessThan(observation!.duration);
  expect(observation!.handoffAt-observation!.at).toBeLessThan(observation!.duration-Number(observation!.time));
  await expect(page.locator('[data-stack-entry-id], [data-stack-callout], [data-stack-departure]')).toHaveCount(0);
  const view=await page.evaluate(async()=>{const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path); const reply=await session.client.view(1);return {stack:reply.state.stack.map((e:{id:number})=>e.id),viewer:reply.viewer,
    zones:[reply.state.objects['1'].zone,reply.state.objects['2'].zone],life:reply.state.players.map((p:{life:number})=>p.life)};});
  expect(view).toEqual({stack:[],viewer:1,zones:['Graveyard','Graveyard'],life:[20,20]});
  await handoff.getByRole('button',{name:'Estoy listo'}).click();
  await expect(page.locator('[data-stack-entry-id], [data-stack-callout], [data-stack-departure]')).toHaveCount(0);
  const trace=await readEngineWorkerTrace(page);
  const passes=trace.filter(event=>event.kind==='request' && event.op===ENGINE_ACTION_OP && (event.payload as {action?:{type?:string}})?.action?.type==='PassPriority');
  expect(passes.length).toBeGreaterThanOrEqual(4);
  for(const action of passes) expect(trace.some(reply=>reply.kind==='response' && reply.workerId===action.workerId && reply.id===action.id && reply.reply?.ok===true)).toBe(true);
});

// Phase generated the ability and P1's response with actual actions. The
// browser supplies P0's decisive pass; the revealed ability remains live.
test('la revelación genuina continúa bajo la resolución de una respuesta rival', async ({page}) => {
  await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
  await page.route('**/api.scryfall.com/**',route=>route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=stack-reveal-response');
  const app=page.locator('.app'), bubble=page.locator('[data-stack-callout]');
  await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  await expect(app).toHaveAttribute('data-priority-sync-pending','false');
  await expect(page.locator('.stack')).toHaveAttribute('data-count','2');
  await page.locator('[data-stack-details="10"]').click();
  await expect(bubble).toHaveAttribute('data-stack-entry-id','10');
  await expect(bubble).toContainText('Library Beast');
  await page.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
  await expect(page.locator('.stack')).toHaveAttribute('data-count','1');
  await expect(page.locator('button[data-stack-entry-id="9"]')).toHaveCount(0);
  await expect(bubble).toHaveAttribute('data-stack-entry-id','10');
  await expect(bubble).toContainText('Library Beast');
  const view=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const p1=await session.client.view(1);
    return {viewer:p1.viewer,stack:p1.state.stack.map((e:{id:number})=>e.id),life:p1.state.players.map((p:{life:number})=>p.life),
      response:p1.state.objects['9'].zone,secret:p1.state.objects['5'].name,revealed:p1.derived.stack_revealed_cards?.['10']};
  });
  expect(view).toEqual({viewer:1,stack:[10],life:[20,21],response:'Graveyard',secret:'Hidden Card',revealed:['Library Beast']});
  const trace=await readEngineWorkerTrace(page);
  const pass=trace.find(event=>event.kind==='request' && event.op===ENGINE_ACTION_OP && (event.payload as {action?:{type?:string}})?.action?.type==='PassPriority');
  expect(pass).toBeDefined();
  expect(trace.some(reply=>reply.kind==='response' && reply.workerId===pass!.workerId && reply.id===pass!.id && reply.reply?.ok===true)).toBe(true);
});
