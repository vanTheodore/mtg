import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Deliberately constructed coverage fixture, not a naturally reached game:
// extend the repository's GameScenario to five visually identical permanents,
// but offer only three IDs. The actual answer is validated by Phase WASM.
test('selector de pila limita miembros y cantidad a la elección publicada', async ({page}) => {
  const fixture=JSON.parse(await readFile('static/e2e-scenarios/obligatory-decision.json','utf8'));
  for(const id of [4,5]) fixture.state.objects[String(id)]={...structuredClone(fixture.state.objects['1']),id};
  fixture.state.battlefield=[1,2,3,4,5]; fixture.state.next_object_id=6;
  fixture.state.waiting_for.data.eligible=[1,3,5];
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**',route=>route.abort());
  await page.route('**/e2e-scenarios/collapsed-choice.json',route=>route.fulfill({json:{...fixture,id:'collapsed-choice'}}));
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=collapsed-choice');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','KeepExactPermanentsChoice',{timeout:30_000});
  const group=page.locator('section.battlefield[data-side="player"] [data-phase-group-mode="collapsed"]');
  await expect(group).toHaveCount(1);
  // The disclosed pile control itself must be reachable with an ordinary
  // pointer click, not only via the visible card or a forced event.
  await group.getByRole('button',{name:'Elegir 1/1 Vanilla'}).click({timeout:10_000});
  const picker=page.locator('[data-phase-collapsed-picker]');
  await expect(picker).toContainText('0 / 2');
  await picker.getByRole('button',{name:'Todos'}).click();
  await expect(picker).toContainText('2 / 2');
  const selected=await page.evaluate(async()=>{const path='/src/lib/game/session.svelte.ts';return (await import(/* @vite-ignore */path)).session.boardChoice.selected;});
  expect(selected).toEqual([1,3]);
  await expect(picker.getByRole('button',{name:'+1',exact:true})).toBeDisabled();
  await picker.getByRole('button',{name:'Cerrar'}).click();
  // The now-enabled global confirmation must not obstruct reopening it.
  await group.getByRole('button',{name:'Elegir 1/1 Vanilla'}).click({timeout:10_000});
  await picker.getByRole('button',{name:'Confirmar'}).click();
  await expect.poll(async()=> (await readEngineWorkerTrace(page)).filter(e=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='ChooseKeptPermanents').length).toBe(1);
  const trace=await readEngineWorkerTrace(page);
  const sent=trace.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='ChooseKeptPermanents')!;
  expect((sent.payload as {action:{data:unknown}}).action.data).toEqual({kept:[1,3]});
  await expect.poll(async()=> (await readEngineWorkerTrace(page)).some(e=>e.kind==='response' && e.id===sent.id && e.workerId===sent.workerId && (e as WorkerTraceResponse).reply?.ok===true)).toBe(true);
  await expect(page.locator('.app')).not.toHaveAttribute('data-waiting','KeepExactPermanentsChoice');
});
