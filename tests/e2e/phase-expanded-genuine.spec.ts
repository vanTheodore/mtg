import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Developed by accepted Phase actions; selection and confirmation use the
// restored E2E engine, not a fabricated offer or patched game state.
test.describe('selección individual en una pila genuina', () => {
  test.use({hasTouch:true});
  for (const viewport of [{width:390,height:844}, {width:844,height:390}, {width:1440,height:900}]) {
    test(`ratón, teclado y touch conservan identidades en ${viewport.width}×${viewport.height}`, async ({page}) => {
      const fixture=JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'));
      await page.setViewportSize(viewport);
      await page.addInitScript(()=>{ localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
      await page.route('**/api.scryfall.com/**', route=>route.abort());
      await page.route('**/e2e-scenarios/mirror-developed.json',route=>route.fulfill({json:{...fixture,id:'mirror-developed'}}));
      await installEngineWorkerTrace(page);
      await page.goto('/?e2e-scenario=mirror-developed');
      await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
      const field=page.locator('section.battlefield[data-side="player"]');
      const group=field.locator('[data-zone="creatures"] [data-phase-group-mode]');
      await expect(group).toHaveCount(1);
      await expect(group).toHaveAttribute('data-phase-group-mode','collapsed');
      const ids=(await group.getAttribute('data-group-ids'))!.split(' ').map(Number);
      expect(ids).toHaveLength(5);
      expect(ids.every(id=>fixture.state.waiting_for.data.valid_attacker_ids.includes(id))).toBe(true);
      await group.getByRole('button',{name:/^Expandir grupo/}).click();
      await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
      const card=(id:number)=>field.locator(`[data-card-id="${id}"]`);
      for (const id of ids) await expect(card(id)).toHaveCount(1);
      await card(ids[0]).scrollIntoViewIfNeeded(); await card(ids[0]).click();
      await card(ids[2]).scrollIntoViewIfNeeded(); await card(ids[2]).focus(); await page.keyboard.press('Enter');
      await card(ids[4]).scrollIntoViewIfNeeded(); await card(ids[4]).tap();
      const chosen=[ids[0],ids[2],ids[4]].sort((a,b)=>a-b);
      await expect.poll(()=>page.evaluate(async()=>{const p='/src/lib/game/session.svelte.ts';return Object.keys((await import(/* @vite-ignore */p)).session.attacks).map(Number).sort((a,b)=>a-b);})).toEqual(chosen);
      await expect(group).toHaveAttribute('data-phase-group-mode','expanded');
      await page.getByRole('button',{name:/Confirmar ataque \(3\)/}).click();
      await expect.poll(async()=> (await readEngineWorkerTrace(page)).filter(e=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='DeclareAttackers').length).toBe(1);
      const trace=await readEngineWorkerTrace(page);
      const request=trace.find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='DeclareAttackers')!;
      expect((request.payload as {action:{data:{attacks:Array<[number,unknown]>}}}).action.data.attacks.map(([id])=>id).sort((a,b)=>a-b)).toEqual(chosen);
      await expect.poll(()=>readEngineWorkerTrace(page).then(t=>t.some(e=>e.kind==='response' && e.workerId===request.workerId && e.id===request.id && (e as WorkerTraceResponse).reply?.ok===true))).toBe(true);
    });
  }
});
