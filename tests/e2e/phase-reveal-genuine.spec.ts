import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createBoardDriver } from './support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

for (const viewport of [{width:390,height:844}, {width:1440,height:900}]) {
  test(`Telepathy revela la mano rival sólo tras resolución genuina (${viewport.width})`, async ({page}) => {
    const bytes=await readFile('tests/e2e/fixtures/genuine-reveal-before.json');
    const fixture=JSON.parse(bytes.toString());
    const provenance=JSON.parse(await readFile('tests/e2e/fixtures/genuine-reveal-provenance.json','utf8'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(provenance.hashes.before);
    expect(provenance.pin).toBe('ed241e9a2f79e0483a4bd0963d1d3a247ce59d69');
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**',route=>route.abort());
    await page.route('**/e2e-scenarios/genuine-reveal-before.json',route=>route.fulfill({json:fixture}));
    await installEngineWorkerTrace(page);
    await page.goto('/?e2e-scenario=genuine-reveal-before');
    const driver=createBoardDriver(page);
    await driver.waitForDecision(90_000);
    await expect(driver.app).toHaveAttribute('data-viewer','0');
    const opponent=page.locator('.rival-hand');
    await expect(opponent.locator('.mini-back')).toHaveCount(7);
    await expect(opponent.locator('.mini-back.revealed')).toHaveCount(0);
    await expect(opponent).not.toContainText(/Telepathy|Island|Unsummon/);
    if(viewport.width===390) {
      await page.getByRole('button',{name:/ver toda la mano/}).click();
      await page.getByRole('dialog',{name:/Mano \(/}).locator('[data-card-id="11"]').click();
    } else {
      await page.locator('.bottom-hand-dock [data-card-id="11"]').click();
      await page.getByRole('button',{name:'Lanzar Telepathy'}).click();
    }
    await expect.poll(async()=> (await readEngineWorkerTrace(page)).some(e=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='CastSpell')).toBe(true);
    // Full control: both real seats pass through the UI and privacy handoff.
    for(let i=0;i<5;i++) {
      await driver.waitForDecision(30_000);
      if(await driver.viewer()===0 && await opponent.locator('.mini-back.revealed').count()===7) break;
      const pass=page.locator('[data-decision-primary]').filter({hasText:'Pasar'});
      await expect(pass).toBeVisible();
      await pass.click();
    }
    await driver.waitForDecision(30_000);
    await expect(driver.app).toHaveAttribute('data-viewer','0');
    await expect(opponent.locator('.mini-back.revealed')).toHaveCount(7);
    expect(await opponent.locator('.mini-back').evaluateAll(els=>els.map(el=>el.getAttribute('aria-label')))).toEqual(provenance.shown);
    const visibility=await page.evaluate(async()=>{
      const p='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */p);
      const s=session.snapshot; const opponent=s.state.players.find((p:{id:number})=>p.id!==s.viewer);
      return opponent.hand.map((id:number)=>({name:s.state.objects[String(id)].name,visible:s.state.objects[String(id)].display_visible_to_viewer}));
    });
    expect(visibility).toEqual(provenance.shown.map((name:string)=>({name,visible:true})));
    const trace=await readEngineWorkerTrace(page);
    const actions=trace.filter((e):e is WorkerTraceRequest=>e.kind==='request' && e.op===ENGINE_ACTION_OP && ['CastSpell','PassPriority'].includes((e.payload as {action?:{type?:string}})?.action?.type ?? ''));
    expect(actions.some(e=>(e.payload as {action:{type:string}}).action.type==='CastSpell')).toBe(true);
    for(const request of actions) expect(trace.some(e=>e.kind==='response' && e.workerId===request.workerId && e.id===request.id && (e as WorkerTraceResponse).reply?.ok===true)).toBe(true);
  });
}
