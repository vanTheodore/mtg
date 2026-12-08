import { expect, test } from '@playwright/test';

// The eleven entries come from Phase's scenario generator. Only the display
// grouping below is synthetic: it tests that separate rows never each claim to
// represent the entire group. It is not a test of Phase's grouping algorithm.
for (const viewport of [{width:390,height:844},{width:1440,height:900}]) {
  test(`la pila no multiplica un grupo mientras muestra sus miembros (${viewport.width})`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
    await page.route('**/api.scryfall.com/**', route=>route.abort());
    await page.goto('/?e2e-scenario=priority-long-stack');
    const app=page.locator('.app');
    await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
    await expect(app).toHaveAttribute('data-busy','false');
    const ids = await page.evaluate(async()=>{
      const path='/src/lib/game/session.svelte.ts';
      const {session}=await import(/* @vite-ignore */ path);
      const snapshot=session.snapshot!;
      const ids=(snapshot.state.stack as {id:number}[]).map(entry=>entry.id);
      session.snapshot={...snapshot,derived:{...snapshot.derived,stack_display_groups:[{representative:ids.at(-1),count:ids.length,member_ids:ids}]}};
      return ids;
    });
    expect(ids).toHaveLength(11);
    const stack=page.locator('section[aria-label="Pila"]');
    await expect(stack).toHaveAttribute('data-count','11');
    await stack.getByRole('button',{name:'Ver los 11 objetos'}).click();
    const rows=stack.locator('ol li > button[data-stack-entry-id]');
    await expect(rows).toHaveCount(11);
    expect(await rows.evaluateAll(elements=>elements.map(el=>Number(el.getAttribute('data-stack-entry-id'))))).toEqual([...ids].reverse());
    await expect(stack.locator('ol')).not.toContainText('×11');
    const actionsBefore=await app.getAttribute('data-actions-applied');
    await rows.first().click();
    await expect(rows.first()).toHaveAttribute('aria-pressed','true');
    expect(await app.getAttribute('data-actions-applied')).toBe(actionsBefore);
  });
}
