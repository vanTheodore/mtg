import { expect, test } from '@playwright/test';

// A Phase-generated priority window with a payable Bolt and an opposing
// Counterspell. All mode changes and passes are submitted through candidate
// WASM, not injected into a Svelte snapshot.
if (process.env.MESA_PHASE_CANDIDATE === '7799') test('7799: modos y respuesta rival proceden del motor real', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.goto('/?e2e-scenario=priority-resolve-own');
  const result = await page.evaluate(async () => {
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */path);
    const fixtureResponse=await fetch('/e2e-scenarios/priority-resolve-own.json');
    if (!fixtureResponse.ok) throw Error('Missing candidate fixture');
    const bytes=await fixtureResponse.arrayBuffer();
    const fixture=JSON.parse(new TextDecoder().decode(bytes));
    const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    const manifest=await fetch('/wasm-e2e/manifest.json',{cache:'no-store'}).then(r=>r.json());
    if(manifest.inputs?.phasePinCommit!=='7799bb6fca248b98a1ae7812edbf4e9d77c203aa') throw Error('Not candidate WASM');
    const client=new EngineClient();
    const trace:any[]=[];
    try {
      let snap:any=await client.e2eScenario(fixture);
      if (!snap.ok || snap.viewer!==0 || snap.state.waiting_for.type!=='Priority') throw Error('Unexpected fixture window');
      const legal=(s:any):any[]=>[...(s.legal.actions??[]),...Object.values(s.legal.by_object??{}).flat()];
      const bolt=(Object.values(snap.state.objects) as any[]).find(o=>o.name==='Lightning Bolt' && o.zone==='Hand');
      if(!bolt || !legal(snap).some(a=>a.type==='CastSpell' && a.data?.object_id===bolt.id)) throw Error('Payable Bolt is missing');
      const window=(s:any)=>({viewer:s.viewer, waiting:s.state.waiting_for.type,phase:s.state.phase,stack:s.state.stack.length,recommendation:s.auto_pass_recommended});
      const initial=window(snap);
      async function act(action:any) {
        const before=window(snap);
        const reply:any=await client.action(snap.viewer,action,snap.revision);
        trace.push({before,action,ok:reply.ok,after:reply.ok?window(reply):reply});
        if(!reply.ok) throw Error(`Rejected: ${JSON.stringify(trace.at(-1))}`);
        snap=reply;
      }
      const modes:Record<string,any>={};
      for(const mode of ['Standard','FullControl','SkipLowUseWindows','AutoPass','Standard']) {
        await act({type:'SetPriorityPassingMode',data:{mode}});
        modes[`${mode}${mode==='Standard' && modes.Standard ? 'Again' : ''}`]=window(snap);
      }
      const cast=legal(snap).find(a=>a.type==='CastSpell' && a.data?.object_id===bolt.id && a.data?.payment_mode?.type==='Auto');
      if(!cast) throw Error('Auto Bolt not offered');
      await act(cast);
      const target=legal(snap).find(a=>a.type==='ChooseTarget' && (a.data?.target?.Player===1 || (a.data?.target?.type==='Player' && a.data.target.data===1)));
      if(!target) throw Error(`Opponent target not offered: ${JSON.stringify(snap.state.waiting_for)}`);
      await act(target);
      for(let i=0;i<5 && snap.viewer!==1;i++) {
        const pass=legal(snap).find(a=>a.type==='PassPriority');
        if(!pass) throw Error('No pass on path to response');
        await act(pass);
      }
      const counter=(Object.values(snap.state.objects) as any[]).find(o=>o.name==='Counterspell' && o.zone==='Hand');
      const response={...window(snap),counterOffered:!!counter && legal(snap).some(a=>a.type==='CastSpell' && a.data?.object_id===counter.id)};
      return {fixtureHash:hash,wasm:manifest.outputs,initial,modes,response,trace};
    } finally {client.terminate();}
  });
  await testInfo.attach('candidate-priority-contracts.json',{body:JSON.stringify(result,null,2),contentType:'application/json'});
  expect(result.initial.recommendation).toBe(false);
  for(const mode of ['Standard','FullControl','SkipLowUseWindows','AutoPass','StandardAgain']) {
    expect(result.modes[mode]).toMatchObject({viewer:0,waiting:'Priority',phase:result.initial.phase,stack:0,recommendation:mode==='AutoPass'});
  }
  expect(result.response).toMatchObject({viewer:1,waiting:'Priority',stack:1,recommendation:false,counterOffered:true});
});
