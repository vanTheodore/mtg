import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

// The native Phase generator reaches this state by casting Chain of Smog and
// actually proposing and shortening its shortcut. Nothing injects a refusal
// into a Mesa snapshot. The independent worker then proves the reducer and the
// published refusal agree before and after a real divergent Bolt.
if (process.env.MESA_PHASE_CANDIDATE === '7799') test('7799: un shortcut acortado niega el autopase hasta una acción diferente', async ({page}, testInfo) => {
  test.setTimeout(180_000);
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn');});
  await installEngineWorkerTrace(page);
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=candidate-shortened-shortcut');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
  await expect(page.locator('.app')).toHaveAttribute('data-viewer','1');
  // Read the UI's actual worker reply, not a separately imported Svelte module
  // (Vite can create a second HMR module instance for a dynamic import).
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

  const result=await page.evaluate(async () => {
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */path);
    const response=await fetch('/e2e-scenarios/candidate-shortened-shortcut.json');
    if(!response.ok) throw Error('Missing genuine shortcut fixture');
    const bytes=await response.arrayBuffer();
    const fixture=JSON.parse(new TextDecoder().decode(bytes));
    const fixtureHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const manifest=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'}).then(r=>r.json());
    if(manifest.inputs?.phasePinCommit!=='7799bb6fca248b98a1ae7812edbf4e9d77c203aa') throw Error('Not candidate WASM');
    const client=new EngineClient();
    try {
      let snap:any=await client.e2eScenario(fixture);
      if(!snap.ok || snap.viewer!==1 || snap.derived.auto_pass_refusal!=='ShortenedShortcut') throw Error('Genuine refusal not published');
      const legal=(s:any):any[]=>[...(s.legal.actions??[]),...Object.values(s.legal.by_object??{}).flat()];
      const arm={type:'SetAutoPass',data:{mode:{type:'UntilTurnBoundary',until:'EndOfCurrentTurn'}}};
      const refused:any=await client.action(snap.viewer,arm,snap.revision);
      if(refused.ok) throw Error('Engine accepted the refused auto-pass');
      const bolt=(Object.values(snap.state.objects) as any[]).find(o=>o.name==='Lightning Bolt' && o.zone==='Hand');
      const cast=legal(snap).find(a=>a.type==='CastSpell' && a.data?.object_id===bolt?.id && a.data?.payment_mode?.type==='Auto');
      if(!cast) throw Error('Divergent Lightning Bolt not offered');
      const beforeRevision=snap.revision;
      snap=await client.action(snap.viewer,cast,snap.revision);
      if(!snap.ok) throw Error(`Divergent cast rejected: ${JSON.stringify(snap)}`);
      const target=legal(snap).find(a=>a.type==='ChooseTarget' && (a.data?.target?.Player===0 || (a.data?.target?.type==='Player' && a.data.target.data===0)));
      if(!target) throw Error(`P0 not offered as target: ${JSON.stringify(snap.state.waiting_for)}`);
      snap=await client.action(snap.viewer,target,snap.revision);
      if(!snap.ok || snap.viewer!==1) throw Error(`Divergent target rejected: ${JSON.stringify(snap)}`);
      const after={revision:snap.revision,refusal:snap.derived.auto_pass_refusal??null,waiting:snap.state.waiting_for.type};
      const armed:any=await client.action(snap.viewer,arm,snap.revision);
      return {fixtureHash,wasm:manifest.outputs,beforeRevision,refused,after,armed:{ok:armed.ok,revision:armed.revision,viewer:armed.viewer,error:armed.error}};
    } finally {client.terminate();}
  });
  await testInfo.attach('candidate-shortened-shortcut.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
  expect(result.refused.ok).toBe(false);
  expect(result.after).toMatchObject({refusal:null,waiting:'Priority'});
  expect(result.after.revision).toBeGreaterThan(result.beforeRevision);
  expect(result.armed.ok).toBe(true);
  expect(result.armed.revision).toBeGreaterThan(result.after.revision);
});
