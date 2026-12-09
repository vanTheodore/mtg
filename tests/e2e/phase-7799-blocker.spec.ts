import { expect, test, type Page } from '@playwright/test';

// The disposable candidate job generates this real delayed block trigger,
// then runs blink and trigger resolution through its WASM worker/ABI. A missing
// fixture or a WASM that does not match the explicit candidate is a hard error.
async function runBlockerScenario(page: Page, stripStamps: boolean) {
  const expectedPhase = process.env.MESA_EXPECTED_PHASE ?? '7799bb6fca248b98a1ae7812edbf4e9d77c203aa';
  if (!/^[a-f0-9]{40}$/.test(expectedPhase)) throw Error('Invalid expected Phase commit');
  await page.goto('/?e2e-scenario=candidate-blocker-blink');
  return page.evaluate(async ({stripStamps, expectedPhase}) => {
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */path);
    const fixtureResponse=await fetch('/e2e-scenarios/candidate-blocker-blink.json');
    if(!fixtureResponse.ok) throw new Error(`Missing candidate fixture: ${fixtureResponse.status}`);
    const bytes=await fixtureResponse.arrayBuffer();
    const fixture=JSON.parse(new TextDecoder().decode(bytes));
    const fixtureHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const stamps:unknown[]=[];
    const inspect=(value:any):void=>{
      if(!value || typeof value!=='object') return;
      if(Object.hasOwn(value,'blocker_incarnations')) {
        stamps.push(value.blocker_incarnations);
        if(stripStamps) delete value.blocker_incarnations;
      }
      for(const child of Object.values(value)) inspect(child);
    };
    inspect(fixture.state);
    if(stamps.length===0 || !stamps.every(stamp=>JSON.stringify(stamp)==='[0]')) throw Error(`Unexpected real blocker stamps: ${JSON.stringify(stamps)}`);
    const manifest=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'}).then(r=>r.json());
    if(manifest.inputs?.phasePinCommit!==expectedPhase) throw new Error('Not the candidate WASM');
    const client=new EngineClient();
    const trace:unknown[]=[];
    try {
      let snap:any=await client.e2eScenario(fixture);
      if(!snap.ok) throw Error(`fixture restore: ${JSON.stringify(snap)}`);
      const objects=Object.values(snap.state.objects) as any[];
      const blocker=objects.find(o=>o.name==='Grizzly Bears' && o.zone==='Battlefield');
      const flicker=objects.find(o=>o.name==='Flicker of Fate' && o.zone==='Hand');
      if(!blocker || !flicker || blocker.controller!==1 || !snap.state.stack.length || snap.viewer!==0) throw Error('Fixture did not reach the required response window');
      // Phase omits the default zero GameObject incarnation on the wire.
      // Normalize that documented serde default before comparing identities;
      // comparing undefined to a later number would be a false-positive test.
      const firstIncarnation=blocker.incarnation ?? 0;
      if(!Number.isSafeInteger(firstIncarnation) || firstIncarnation<0) throw Error('Invalid initial incarnation');
      const initial={id:blocker.id, incarnation:firstIncarnation, controller:blocker.controller,life:snap.state.players.map((p:any)=>p.life),stack:snap.state.stack.length};
      const legal=(s:any):any[]=>[...(s.legal.actions ?? []),...Object.values(s.legal.by_object ?? {}).flat()];
      async function act(action:any) {
        const before={viewer:snap.viewer,revision:snap.revision,waiting:snap.state.waiting_for.type,action};
        const next=await client.action(snap.viewer,action,snap.revision);
        trace.push({...before,ok:next.ok,after:next.ok?{revision:next.revision,waiting:next.state.waiting_for.type,events:next.events}:next});
        if(!next.ok) throw Error(`rejected: ${JSON.stringify(trace.at(-1))}`);
        snap=next;
      }
      const cast=legal(snap).find(a=>a.type==='CastSpell' && a.data?.object_id===flicker.id && a.data?.payment_mode?.type==='Auto');
      if(!cast) throw Error('Flicker is not offered by the candidate engine');
      await act(cast);
      const choice=legal(snap).find(a=>a.type==='ChooseTarget' && (a.data?.target?.Object===blocker.id || (a.data?.target?.type==='Object' && a.data.target.data===blocker.id)));
      if(!choice) throw Error(`Blocker not offered as target: ${JSON.stringify(snap.state.waiting_for)}`);
      await act(choice);
      let returned:any=null;
      for(let i=0;i<16;i++) {
        const current=snap.state.objects[String(blocker.id)];
        const incarnation=current?.incarnation ?? 0;
        if(current && Number.isSafeInteger(incarnation) && incarnation>=0 && incarnation!==initial.incarnation && current.zone==='Battlefield') returned={incarnation,controller:current.controller};
        if(returned && snap.state.stack.length===0) break;
        const pass=legal(snap).find(a=>a.type==='PassPriority');
        if(!pass) throw Error(`Unexpected decision during resolution: ${JSON.stringify(snap.state.waiting_for)}`);
        await act(pass);
      }
      return {fixtureHash, stamps, stripStamps, wasm:manifest.outputs, initial, returned, final:{life:snap.state.players.map((p:any)=>p.life),stack:snap.state.stack.length,waiting:snap.state.waiting_for.type},trace};
    } finally {client.terminate();}
  }, {stripStamps, expectedPhase});
}

if (process.env.MESA_PHASE_CANDIDATE === '7799') test('7799: el bloqueo conserva el controlador de la encarnación anterior al blink', async ({page}, testInfo) => {
  test.setTimeout(180_000);
  const result = await runBlockerScenario(page, false);
  await testInfo.attach('candidate-blocker-blink.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
  expect(result.initial.life).toEqual([20,20]);
  expect(result.returned).not.toBeNull();
  expect(result.returned!.incarnation).not.toBe(result.initial.incarnation);
  expect(result.returned!.controller).toBe(0);
  expect(result.final.stack).toBe(0);
  expect(result.final.life).toEqual([20,19]);
});

// Controlled sensitivity check, not a substitute for the genuine run above:
// deleting the two recorded incarnation stamps emulates the legacy event and
// must make its ID-only lookup select the returned blocker's controller.
if (process.env.MESA_PHASE_CANDIDATE === '7799') test('7799: quitar las encarnaciones cambia el controlador afectado', async ({page}, testInfo) => {
  test.setTimeout(180_000);
  const result = await runBlockerScenario(page, true);
  await testInfo.attach('candidate-blocker-mutation.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
  expect(result.stamps).toEqual([[0],[0]]);
  expect(result.initial.incarnation).toBe(0);
  expect(result.returned).toEqual({incarnation:2,controller:0});
  expect(result.final.stack).toBe(0);
  expect(result.final.life).toEqual([19,20]);
});
