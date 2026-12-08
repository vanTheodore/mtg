import { expect, test } from '@playwright/test';

// This scenario is generated only by the disposable 7799 candidate job. It
// starts with a real delayed block trigger already on the stack, then runs the
// blink and trigger resolution through the candidate WASM worker/ABI.
// The production-pin suite has no candidate-only fixture. This is registered
// only in the explicit candidate run, where a missing fixture is a hard error.
if (process.env.MESA_PHASE_CANDIDATE === '7799') test('7799: el bloqueo conserva el controlador de la encarnación anterior al blink', async ({page}, testInfo) => {
  test.setTimeout(180_000);
  await page.goto('/?e2e-scenario=candidate-blocker-blink');
  const result = await page.evaluate(async () => {
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */path);
    const fixtureResponse=await fetch('/e2e-scenarios/candidate-blocker-blink.json');
    if(!fixtureResponse.ok) throw new Error(`Missing candidate fixture: ${fixtureResponse.status}`);
    const bytes=await fixtureResponse.arrayBuffer();
    const fixture=JSON.parse(new TextDecoder().decode(bytes));
    const fixtureHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const manifest=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'}).then(r=>r.json());
    if(manifest.inputs?.phasePinCommit!=='7799bb6fca248b98a1ae7812edbf4e9d77c203aa') throw new Error('Not the candidate WASM');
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
      return {fixtureHash, wasm:manifest.outputs, initial, returned, final:{life:snap.state.players.map((p:any)=>p.life),stack:snap.state.stack.length,waiting:snap.state.waiting_for.type},trace};
    } finally {client.terminate();}
  });
  await testInfo.attach('candidate-blocker-blink.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
  expect(result.initial.life).toEqual([20,20]);
  expect(result.returned).not.toBeNull();
  expect(result.returned!.incarnation).not.toBe(result.initial.incarnation);
  expect(result.returned!.controller).toBe(0);
  expect(result.final.stack).toBe(0);
  expect(result.final.life).toEqual([20,19]);
});
