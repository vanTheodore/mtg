import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

// The fixture is a Phase-original game at its unmodified CopyRetarget window.
const fixture=JSON.parse(readFileSync('tests/e2e/fixtures/genuine-spell-copy-001873.json','utf8'));
const origin=JSON.parse(readFileSync('tests/e2e/fixtures/genuine-spell-copy-001873-provenance.json','utf8'));

test('una copia genuina conserva identidad y retarget, y rechaza una decisión anterior', async ({page}) => {
  await page.goto('/ux?e2e-scenario=genuine-spell-copy');
  const result=await page.evaluate(async ({fixture,origin})=>{
    const path='/src/lib/engine/client.ts';
    const {EngineClient}=await import(/* @vite-ignore */ path);
    const client=new EngineClient();
    try {
      let s:any=await client.e2eScenario(fixture);
      if(!s.ok)throw Error(JSON.stringify(s));
      const start={waiting:s.state.waiting_for.type,stack:s.state.stack.map((x:any)=>x.id),
        copyToken:s.state.objects[String(origin.copyId)]?.is_token,
        originalToken:s.state.objects[String(origin.originalId)]?.is_token??false,revision:s.revision};
      const choice=s.legal.actions.find((a:any)=>a.type==='ChooseTarget'&&a.data.target?.Player===0);
      if(!choice)throw Error('Missing Phase retarget offer');
      const opponent:any=await client.view(1);
      const denied=await client.action(1,choice,s.revision);
      s=await client.action(0,choice,s.revision);
      if(!s.ok)throw Error('Retarget rejected');
      const stale=await client.action(0,choice,start.revision);
      const observations=[];
      for(let i=0;i<8&&s.state.stack.length;i++){
        const pass=s.legal.actions.find((a:any)=>a.type==='PassPriority');
        if(!pass||!s.derived.pass_submission)throw Error('Missing Phase pass offer');
        s=await client.action(s.viewer,pass,s.revision,s.derived.pass_submission);
        if(!s.ok)throw Error('Pass rejected');
        observations.push({stack:s.state.stack.map((x:any)=>x.id),life:s.state.players.map((p:any)=>p.life)});
      }
      return {start,opponentCanSubmit:opponent.derived.unique_authorized_submitter===1,deniedOk:denied.ok,
        staleOk:stale.ok,staleCode:stale.code,observations,copyExists:!!s.state.objects[String(origin.copyId)],life:s.state.players.map((p:any)=>p.life)};
    } finally {client.terminate();}
  },{fixture,origin});
  expect(result.start).toMatchObject({waiting:'CopyRetarget',stack:[origin.originalId,origin.copyId],copyToken:true,originalToken:false});
  expect(result.opponentCanSubmit).toBe(false);
  expect(result.deniedOk).toBe(false);
  expect(result.staleOk).toBe(false);
  expect(result.staleCode).toBe('stale_action');
  expect(result.observations).toContainEqual({stack:[origin.originalId],life:[17,20]});
  expect(result.life).toEqual([17,17]);
  expect(result.copyExists).toBe(false);
});

test('el panel real elige el nuevo objetivo de la copia genuina', async ({page})=>{
  await installEngineWorkerTrace(page);
  await page.route('**/e2e-scenarios/genuine-spell-copy.json',route=>route.fulfill({json:fixture}));
  await page.goto('/?e2e-scenario=genuine-spell-copy');
  const prompt=page.locator('[data-copy-retarget]');
  await expect(prompt).toBeVisible({timeout:30000});
  await expect(prompt).toContainText('Lightning Bolt');
  await prompt.getByRole('button',{name:'Jugador 1',exact:true}).click();
  await expect(prompt).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority');
  const trace=await readEngineWorkerTrace(page);
  const choices=trace.filter((e): e is WorkerTraceRequest => e.kind==='request'&&e.op===2&&(e.payload as any)?.action?.type==='ChooseTarget');
  expect(choices).toHaveLength(1);
  expect((choices[0].payload as any).action.data.target).toEqual({Player:0});
});
