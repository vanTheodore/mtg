import { expect, test } from '@playwright/test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createBoardDriver } from './support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace } from './support/engine-worker-trace';

// GameRunner cast Yuna's Whistle, revealed from the library, and selected a
// reflexive target. The CI-generated fixture keeps the real resolution state;
// no viewer DTO or derived reveal is injected by this test.
for (const viewport of [{width:320,height:844},{width:390,height:844},{width:844,height:390},{width:1440,height:900}]) {
  test(`revelación parcial real persiste durante la reflexiva y no expone la mano rival (${viewport.width}x${viewport.height})`, async ({page}) => {
    const bytes=await readFile('static/e2e-scenarios/stack-reveal-reflexive.json');
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('58b3870591ceb17919799a1697585842ec0885c31aaf6e6df637efc1567a8424');
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**',route=>route.abort());
    await installEngineWorkerTrace(page);
    await page.goto('/?e2e-scenario=stack-reveal-reflexive');
    const driver=createBoardDriver(page);
    await driver.waitForDecision(90_000);
    await expect(driver.app).toHaveAttribute('data-viewer','0');
    const entry=page.locator('section[aria-label="Pila"] button[data-stack-entry-id="9"]');
    await expect(entry).toBeVisible();
    await entry.click();
    const callout = page.locator('[data-stack-callout]');
    await expect(callout).toHaveAttribute('data-placement', 'board');
    await expect.poll(() => callout.evaluate(node => {
      const rect = node.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight && !!hit && (hit === node || node.contains(hit));
    })).toBe(true);
    await expect(callout.locator('.inspection-title')).toContainText(/trigger|disparad/i);
    await expect(callout.locator('.description')).toContainText('Reveal cards');
    await expect(callout.locator('[data-stack-revealed]')).toContainText('Library Beast');
    if (viewport.width === 320) {
      const content = callout.locator('.content');
      await expect(content).toHaveAttribute('tabindex', '0');
      expect(await content.evaluate(node => node.scrollHeight > node.clientHeight)).toBe(true);
      await content.focus();
      await page.keyboard.press('End');
      await expect.poll(() => content.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
    }
    await expect(callout).not.toContainText('Fuente:');
    await expect(page.locator('section[aria-label="Pila"] [data-stack-revealed-chip]')).toHaveCount(0);
    // Ask the real Worker for seat 1's projection while seat 0 is still the
    // UI actor. This does not switch the UI or claim a P1 handoff was tested.
    const filtered=await page.evaluate(async()=>{
      const p='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */p);
      const s=await session.client.view(1);
      return {viewer:s.viewer,secret:s.state.objects['5'].name,visible:s.state.objects['5'].display_visible_to_viewer,revealed:s.derived.stack_revealed_cards,stack:s.state.stack.map((e:{id:number})=>e.id)};
    });
    expect(filtered.viewer).toBe(1);
    expect(filtered.secret).toBe('Hidden Card');
    expect(filtered.visible).not.toBe(true);
    expect(filtered.revealed['9']).toContain('Library Beast');
    expect(filtered.stack).toContain(9);
    await page.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
    await driver.waitForDecision(30_000);
    await expect(page.locator('section[aria-label="Pila"] button[data-stack-entry-id="9"]')).toHaveCount(0);
    await expect(page.locator('[data-stack-revealed]')).toHaveCount(0);
    const resolved=await page.evaluate(async()=>{
      const p='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */p);
      const s=await session.client.view(1);
      return {secret:s.state.objects['5'].name,revealed:s.derived.stack_revealed_cards,stack:s.state.stack.map((e:{id:number})=>e.id),counters:s.state.objects['1'].counters};
    });
    expect(resolved.secret).toBe('Hidden Card');
    expect(resolved.revealed?.['9']).toBeUndefined();
    expect(resolved.stack).not.toContain(9);
    expect(resolved.counters).toMatchObject({P1P1:4});
    const trace=await readEngineWorkerTrace(page);
    const actions=trace.filter(e=>e.kind==='request' && e.op===ENGINE_ACTION_OP && (e.payload as {action?:{type?:string}})?.action?.type==='PassPriority');
    expect(actions.length).toBeGreaterThanOrEqual(1);
    for(const action of actions) expect(trace.some(reply=>reply.kind==='response' && reply.workerId===action.workerId && reply.id===action.id && reply.reply?.ok===true)).toBe(true);
  });
}
