import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createBoardDriver } from './support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

// Same live combat snapshot as the visual comparison; no fabricated response.
for (const viewport of [{width:390,height:844}, {width:844,height:390}, {width:1440,height:900}]) {
  test(`rail persistente: estado y modos no declaran combate (${viewport.width}×${viewport.height})`, async ({page}) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
    await page.route('**/api.scryfall.com/**', r => r.abort());
    await page.route('**/e2e-scenarios/mirror-developed.json', async r => r.fulfill({json:JSON.parse(await readFile('tests/e2e/fixtures/mirror-developed.json','utf8'))}));
    await installEngineWorkerTrace(page);
    await page.goto('/?e2e-scenario=mirror-developed');
    const driver = createBoardDriver(page);
    await driver.waitForDecision(90_000);
    await expect(driver.app).toHaveAttribute('data-waiting','DeclareAttackers');
    await expect(page.locator('[data-turn-status-seat="0"]')).toContainText('Tu prioridad');
    const control = page.getByTestId('priority-control');
    const normal = control.getByRole('button',{name:'Normal',exact:true});
    const full = control.getByRole('button',{name:'Control total',exact:true});
    const fieldCard = page.locator('section.battlefield[data-side="player"] [data-zone="creatures"] [data-card-id]').first();
    const fieldBefore = await fieldCard.boundingBox();
    expect(fieldBefore).not.toBeNull();
    await control.evaluate(el => { (window as unknown as {__priorityControl: Element}).__priorityControl = el; });
    const attackersBefore = await page.evaluate(async () => {
      const path='/src/lib/game/session.svelte.ts';
      return (await import(/* @vite-ignore */ path)).session.snapshot?.state.waiting_for.data?.valid_attacker_ids;
    });
    for (const button of [normal, full]) {
      await expect(button).toBeVisible();
      expect(await button.evaluate(el => {
        const r=el.getBoundingClientRect(), hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        return !!hit && (el===hit || el.contains(hit));
      })).toBe(true);
    }
    await normal.click();
    await expect(normal).toHaveAttribute('aria-pressed','true');
    await full.focus(); await page.keyboard.press('Enter');
    await expect(full).toHaveAttribute('aria-pressed','true');
    await expect(driver.app).toHaveAttribute('data-waiting','DeclareAttackers');
    // Mode changes themselves synchronize preferences through Phase and can
    // increment the action counter. Assert the actual combat prompt and wire
    // actions, not the unrelated revision count.
    await expect(driver.app).toHaveAttribute('data-priority-sync-pending','false');
    expect(await control.evaluate(el => el === (window as unknown as {__priorityControl: Element}).__priorityControl)).toBe(true);
    await expect(full).toBeFocused();
    const fieldAfter = await fieldCard.boundingBox();
    expect(fieldAfter).not.toBeNull();
    for (const axis of ['x','y','width','height'] as const) {
      expect(Math.abs(fieldAfter![axis]-fieldBefore![axis]), `priority modes moved field ${axis}`).toBeLessThanOrEqual(1);
    }
    const attackersAfter = await page.evaluate(async () => {
      const path='/src/lib/game/session.svelte.ts';
      return (await import(/* @vite-ignore */ path)).session.snapshot?.state.waiting_for.data?.valid_attacker_ids;
    });
    expect(attackersAfter).toEqual(attackersBefore);
    const info=control.getByRole('button',{name:'Información sobre modos de prioridad'});
    await info.click(); await expect(info).toHaveAttribute('aria-expanded','true');
    await page.keyboard.press('Escape'); await expect(info).toHaveAttribute('aria-expanded','false');
    const trace=await readEngineWorkerTrace(page);
    const gameActions=trace.filter((e): e is WorkerTraceRequest => e.kind==='request' && e.op===ENGINE_ACTION_OP)
      .map(e=>(e.payload as {action?:{type?:string}})?.action?.type);
    expect(gameActions.filter(type=>type==='DeclareAttackers' || type==='PassPriority')).toEqual([]);

    // Challenge these particular observations against independent, reversible
    // DOM mutations. This does not test engine authority or decision ordering.
    const shift = await page.addStyleTag({content:'section.battlefield.player-side .front-row { transform: translateX(20px) !important; }'});
    const shifted = await fieldCard.boundingBox();
    expect(Math.abs(shifted!.x - fieldAfter!.x)).toBeGreaterThan(1);
    await shift.evaluate(el => el.parentNode?.removeChild(el));
    expect(Math.abs((await fieldCard.boundingBox())!.x - fieldAfter!.x)).toBeLessThanOrEqual(1);
    await control.evaluate(el => { (el as HTMLElement).style.visibility = 'hidden'; });
    await expect(control).not.toBeVisible();
    await control.evaluate(el => { (el as HTMLElement).style.removeProperty('visibility'); });
    await expect(control).toBeVisible();
    // A visually identical replacement must not count as the original control.
    await control.evaluate(el => el.replaceWith(el.cloneNode(true)));
    expect(await control.evaluate(el => el === (window as unknown as {__priorityControl: Element}).__priorityControl)).toBe(false);
  });
}
