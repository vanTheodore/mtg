import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

const fixturePath=process.env.PHASE_COLLAPSED_FIXTURE ?? 'tests/e2e/fixtures/mirror-developed.json';
for (const width of [390,1440]) {
  test(`pila genuina de cinco atacantes: cantidad y respuesta del motor en ${width}`, async ({page}) => {
    const fixture=JSON.parse(await readFile(fixturePath,'utf8'));
    await page.setViewportSize({width,height:width===1440?900:844});
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**',route=>route.abort());
    await page.route('**/e2e-scenarios/collapsed-genuine.json',route=>route.fulfill({json:{...fixture,id:'collapsed-genuine'}}));
    await installEngineWorkerTrace(page);
    await page.goto('/?e2e-scenario=collapsed-genuine');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','DeclareAttackers',{timeout:90_000});
    const group=page.locator('section.battlefield[data-side="player"] [data-zone="creatures"] [data-phase-group-mode="collapsed"]');
    await expect(group).toHaveCount(1);
    const ids=(await group.getAttribute('data-group-ids'))!.split(' ').map(Number);
    expect(ids).toHaveLength(5);
    expect(ids.every(id=>fixture.state.waiting_for.data.valid_attacker_ids.includes(id))).toBe(true);
    await group.getByRole('button',{name:'Elegir Raging Goblin'}).click();
    const picker=page.locator('[data-phase-collapsed-picker]');
    await expect(picker).toBeVisible();
    await picker.getByRole('button',{name:'+1',exact:true}).click();
    await picker.getByRole('button',{name:'+1',exact:true}).click();
    await expect(picker).toContainText('2 / 5');
    await expect(page.getByRole('button',{name:/Confirmar ataque \(2\)/})).toBeVisible();
    await picker.getByRole('button',{name:'Cerrar'}).click();
    await page.getByRole('button',{name:/Confirmar ataque \(2\)/}).click();
    await expect.poll(async()=> (await readEngineWorkerTrace(page)).filter(e=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='DeclareAttackers').length).toBe(1);
    const request=(await readEngineWorkerTrace(page)).find((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='DeclareAttackers')!;
    const sent=(request.payload as {action:{data:{attacks:Array<[number,unknown]>}}}).action.data.attacks;
    expect(sent.map(([id])=>id).sort((a,b)=>a-b)).toEqual(ids.slice(0,2).sort((a,b)=>a-b));
    await expect(page.locator('.app')).not.toHaveAttribute('data-waiting','DeclareAttackers');
    await expect(page.locator('.floating-alert.error')).toHaveCount(0);
  });
}
