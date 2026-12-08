import { expect, test } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

// The starting fixture is produced by Phase before the cast. Raw GameState
// serialization intentionally drops shortcut runtime, so the cast, offer and
// shortening must all happen in the same live WASM session as the assertion.
if (process.env.MESA_PHASE_CANDIDATE === '7799') {
  test('7799: el WASM real niega el autopase hasta una divergencia', async ({page}, testInfo) => {
    test.setTimeout(180_000);
    await page.goto('/?e2e-scenario=candidate-shortcut-start');
    const result=await page.evaluate(async () => {
      const path='/src/lib/engine/client.ts';
      const {EngineClient}=await import(/* @vite-ignore */path);
      const response=await fetch('/e2e-scenarios/candidate-shortcut-start.json');
      if(!response.ok) throw Error('Missing Phase-generated starting fixture');
      const bytes=await response.arrayBuffer();
      const fixture=JSON.parse(new TextDecoder().decode(bytes));
      const fixtureHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
      const manifest=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'}).then(r=>r.json());
      if(manifest.inputs?.phasePinCommit!=='7799bb6fca248b98a1ae7812edbf4e9d77c203aa') throw Error('Not candidate WASM');
      const client=new EngineClient();
      const trace:any[]=[];
      try {
        let snap:any=await client.e2eScenario(fixture);
        if(!snap.ok || snap.viewer!==0 || snap.state.waiting_for.type!=='Priority') throw Error('Unexpected initial state');
        const legal=(s:any):any[]=>[...(s.legal.actions??[]),...Object.values(s.legal.by_object??{}).flat()];
        const targetPlayer=(a:any,player:number)=>a.type==='ChooseTarget' && a.data?.target?.Player===player;
        async function act(action:any) {
          if(!action) throw Error(`Missing action: ${JSON.stringify({waiting:snap.state.waiting_for,legal:legal(snap)})}`);
          const before={viewer:snap.viewer,waiting:snap.state.waiting_for.type,revision:snap.revision};
          const reply:any=await client.action(snap.viewer,action,snap.revision);
          trace.push({before,action,ok:reply.ok,after:reply.ok?{viewer:reply.viewer,waiting:reply.state.waiting_for.type,revision:reply.revision,refusal:reply.derived.auto_pass_refusal??null}:reply});
          if(!reply.ok) throw Error(`Rejected: ${JSON.stringify(trace.at(-1))}`);
          snap=reply;
        }
        const chain=(Object.values(snap.state.objects) as any[]).find(o=>o.name==='Chain of Smog' && o.zone==='Hand');
        await act(legal(snap).find(a=>a.type==='CastSpell' && a.data?.object_id===chain?.id && a.data?.payment_mode?.type==='Auto'));
        for(let i=0;i<8 && snap.state.waiting_for.type==='TargetSelection';i++) await act(legal(snap).find(a=>targetPlayer(a,0)));
        if(snap.state.waiting_for.type!=='PrecastCopyShortcutOffer') throw Error(`No shortcut offer: ${JSON.stringify(snap.state.waiting_for)}`);
        await act(legal(snap).find(a=>a.type==='PrecastCopyShortcut' && a.data?.response?.type==='Propose'));
        if(snap.state.waiting_for.type!=='RespondToPrecastCopyShortcut') throw Error(`No shortcut response: ${JSON.stringify(snap.state.waiting_for)}`);
        await act(legal(snap).find(a=>a.type==='PrecastCopyShortcut' && a.data?.response?.type==='Shorten'));
        if(snap.viewer!==1 || snap.state.waiting_for.type!=='Priority' || snap.derived.auto_pass_refusal!=='ShortenedShortcut') throw Error(`Genuine refusal not published: ${JSON.stringify(trace)}`);
        const arm={type:'SetAutoPass',data:{mode:{type:'UntilTurnBoundary',until:'EndOfCurrentTurn'}}};
        const refused:any=await client.action(snap.viewer,arm,snap.revision);
        if(refused.ok) throw Error('Engine accepted the refused auto-pass');
        const bolt=(Object.values(snap.state.objects) as any[]).find(o=>o.name==='Lightning Bolt' && o.zone==='Hand');
        const beforeRevision=snap.revision;
        await act(legal(snap).find(a=>a.type==='CastSpell' && a.data?.object_id===bolt?.id && a.data?.payment_mode?.type==='Auto'));
        await act(legal(snap).find(a=>targetPlayer(a,0)));
        const after={revision:snap.revision,refusal:snap.derived.auto_pass_refusal??null,waiting:snap.state.waiting_for.type,viewer:snap.viewer};
        const armed:any=await client.action(snap.viewer,arm,snap.revision);
        return {fixtureHash,wasm:manifest.outputs,trace,beforeRevision,refused,after,armed:{ok:armed.ok,revision:armed.revision,viewer:armed.viewer,error:armed.error}};
      } finally {client.terminate();}
    });
    await testInfo.attach('candidate-shortened-shortcut.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
    expect(result.refused.ok).toBe(false);
    expect(result.after).toMatchObject({refusal:null,waiting:'Priority',viewer:1});
    expect(result.after.revision).toBeGreaterThan(result.beforeRevision);
    expect(result.armed.ok).toBe(true);
    expect(result.armed.revision).toBeGreaterThan(result.after.revision);
  });

  test('7799: la mesa protege la negativa genuina del shortcut', async ({page}) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn');});
    await installEngineWorkerTrace(page);
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=candidate-shortcut-start');
    const app=page.locator('.app');
    await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
    const driver=createBoardDriver(page);
    await driver.settleSeat();
    await driver.clickCard(driver.hand.locator('[data-card-id]').filter({hasText:'Chain of Smog'}).first());
    await page.locator('section[aria-label="Decisión pendiente"] button').filter({hasText:/^Lanzar Chain of Smog/}).first().click();
    await expect(app).toHaveAttribute('data-waiting','TargetSelection',{timeout:30_000});
    await page.locator('[data-player-id="0"] [data-player-target-button="true"]').click();
    await expect(app).toHaveAttribute('data-waiting','PrecastCopyShortcutOffer',{timeout:30_000});
    await page.getByRole('button',{name:'Proponer el atajo'}).click();
    await expect(app).toHaveAttribute('data-waiting','RespondToPrecastCopyShortcut',{timeout:30_000});
    await driver.settleSeat();
    await page.getByRole('button',{name:/^Acortar en el punto /}).first().click();
    await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
    await expect(app).toHaveAttribute('data-viewer','1');
    await driver.settleSeat();
    await expect.poll(async () => {
      const trace=await readEngineWorkerTrace(page);
      const reply=trace.filter(entry=>entry.kind==='response' && entry.reply?.viewer===1).at(-1);
      return reply?.kind==='response' ? reply.reply?.auto_pass_refusal : undefined;
    }).toBe('ShortenedShortcut');
    const options=page.locator('section[aria-label="Decisión pendiente"] details[data-decision-tiers]');
    if(await options.count() && !await options.evaluate((el:HTMLDetailsElement)=>el.open)) await options.locator('summary').click();
    const passTurn=page.locator('button[data-auto-pass-until="EndOfCurrentTurn"]');
    if(await passTurn.count()) await expect(passTurn).toBeDisabled();
    const before=(await readEngineWorkerTrace(page)).length;
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const requests=(await readEngineWorkerTrace(page)).slice(before).filter((entry):entry is WorkerTraceRequest=>entry.kind==='request' && entry.op===ENGINE_ACTION_OP);
    expect(requests.filter(entry=>(entry.payload as {action?:{type?:string}}).action?.type==='SetAutoPass')).toHaveLength(0);
  });
}
