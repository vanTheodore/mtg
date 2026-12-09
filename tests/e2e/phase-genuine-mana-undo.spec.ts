import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const fixture = JSON.parse(readFileSync('tests/e2e/fixtures/genuine-mana-undo-001873.json', 'utf8'));
const origin = JSON.parse(readFileSync('tests/e2e/fixtures/genuine-mana-undo-001873-provenance.json', 'utf8'));

test('giro, undo, consumo y oferta obsoleta siguen la autoridad Phase en una partida genuina', async ({page}) => {
  await page.goto('/ux?e2e-scenario=genuine-mana-undo');
  const result = await page.evaluate(async ({fixture,landId}) => {
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */ path);
    const client=new EngineClient();
    try {
      let state:any=await client.e2eScenario(fixture);
      if(!state.ok)throw Error(JSON.stringify(state));
      const offer=state.derived.pass_submission;
      const tap=state.legal.by_object[String(landId)]?.find((a:any)=>a.type==='TapLandForMana');
      if(!tap||!offer)throw Error('Phase did not offer the expected actions');
      state=await client.action(0,tap,state.revision);
      if(!state.ok)throw Error('Tap rejected');
      const afterTap={tapped:state.state.objects[String(landId)].tapped, pool:state.state.players[0].mana_pool.total,
        undo:state.derived.undoable_mana_taps, revision:state.revision};
      const rival:any=await client.view(1);
      if(!rival.ok)throw Error('Rival view failed');
      const rivalUndo=await client.action(1,{type:'UntapLandForMana',data:{object_id:landId}},state.revision);
      const undo=await client.action(0,{type:'UntapLandForMana',data:{object_id:landId}},state.revision);
      if(!undo.ok)throw Error('Undo rejected: '+JSON.stringify(undo));
      state=undo;
      const afterUndo={tapped:state.state.objects[String(landId)].tapped,pool:state.state.players[0].mana_pool.total,revision:state.revision};
      const retap=state.legal.by_object[String(landId)]?.find((a:any)=>a.type==='TapLandForMana');
      if(!retap)throw Error('Phase did not offer retap');
      state=await client.action(0,retap,state.revision);
      const cast=state.legal.actions.find((a:any)=>a.type==='CastSpell'&&state.state.objects[String(a.data.object_id)]?.name==='Savannah Lions');
      if(!cast)throw Error('Phase did not offer cast');
      state=await client.action(0,cast,state.revision);
      if(!state.ok)throw Error('Cast rejected');
      const afterCast={tapped:state.state.objects[String(landId)].tapped,pool:state.state.players[0].mana_pool.total,
        undo:state.derived.undoable_mana_taps??[],revision:state.revision,stack:state.state.stack.length};
      const stale=await client.action(0,{type:'PassPriority'},state.revision,offer);
      const denied=await client.action(0,{type:'UntapLandForMana',data:{object_id:landId}},state.revision);
      const final:any=await client.view(0);
      return {afterTap,rivalUndoOffered:rival.derived.undoable_mana_taps??[],rivalUndoOk:rivalUndo.ok,
        afterUndo,afterCast,staleOk:stale.ok,staleCode:stale.code,deniedOk:denied.ok,
        final:{revision:final.revision,tapped:final.state.objects[String(landId)].tapped,stack:final.state.stack.length}};
    } finally {client.terminate();}
  },{fixture,landId:origin.landId});
  expect(result.afterTap).toMatchObject({tapped:true,pool:1,undo:[origin.landId]});
  expect(result.rivalUndoOffered).not.toContain(origin.landId);
  expect(result.rivalUndoOk).toBe(false);
  expect(result.afterUndo).toMatchObject({tapped:false,pool:0});
  expect(result.afterCast).toMatchObject({tapped:true,pool:0,stack:1});
  expect(result.afterCast.undo).not.toContain(origin.landId);
  expect(result.staleOk).toBe(false);
  expect(result.staleCode).toBe('stale_action');
  expect(result.deniedOk).toBe(false);
  expect(result.final).toEqual({revision:result.afterCast.revision,tapped:true,stack:1});
});
