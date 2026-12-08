import { expect, test } from '@playwright/test';
import { createBoardDriver } from './support/board-driver';

// The first case mutates the DTO deliberately. It exercises presentation races,
// not an engine resolution. Names are synthetic and must be scrubbed at once.
test('una salida pierde autoridad, revocaciones y reentrada interrumpen la animación', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(()=>localStorage.setItem('mesa:autoPass','off'));
  await page.goto('/?e2e-scenario=priority-long-stack');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  const result=await page.evaluate(async()=>{
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const tick=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
    const original=session.snapshot;
    const top=original.state.stack.at(-1); const id=top.id, source=String(top.source_id);
    // Add a disclosure and select it as a real callout would be selected.
    session.snapshot={...original,derived:{...original.derived,stack_display_groups:[],stack_revealed_cards:{[id]:['Temporal Secret']}}};
    session.selectedStackEntryId=id; await tick();
    const hadReveal=document.body.textContent?.includes('Temporal Secret');
    const current=session.snapshot;
    // Remove the entry but keep the current source visible: the outgoing face
    // must still use the same artwork component, not a decorative placeholder.
    session.snapshot={...current,state:{...current.state,stack:current.state.stack.filter((e:{id:number})=>e.id!==id)},derived:{...current.derived,stack_display_groups:[],stack_revealed_cards:{}}};
    await tick();
    const visibleDeparture=document.querySelector(`[data-stack-departure="${id}"]`)?.textContent;
    // Revoke the source while it is already departing; no old face can linger.
    const hidden={...current.state.objects[source],name:'Hidden Card',display_visible_to_viewer:false};
    session.snapshot={...session.snapshot,state:{...session.snapshot.state,objects:{...session.snapshot.state.objects,[source]:hidden}}};
    await tick();
    const departing=document.querySelector(`[data-stack-departure="${id}"]`);
    const after={exists:!!departing,inert:departing?.hasAttribute('inert'),hidden:departing?.getAttribute('aria-hidden'),buttons:departing?.querySelectorAll('button').length,secret:document.documentElement.outerHTML.includes('Temporal Secret'),selected:session.selectedStackEntryId,face:departing?.textContent};
    // Reappearance cancels the stale exit rather than duplicating an ID.
    session.snapshot=original; await tick();
    const reentry={departures:document.querySelectorAll(`[data-stack-departure="${id}"]`).length,live:document.querySelectorAll(`button[data-stack-entry-id="${id}"]`).length};
    return {hadReveal,visibleDeparture,after,reentry};
  });
  expect(result.hadReveal).toBe(true);
  expect(result.visibleDeparture).toContain('Go for the Throat');
  expect(result.after).toMatchObject({exists:true,inert:true,hidden:'true',buttons:0,secret:false,selected:null});
  expect(result.after.face).toContain('Objeto en la pila');
  expect(result.after.face).not.toContain('Go for the Throat');
  expect(result.reentry).toEqual({departures:0,live:1});
});

// Same GameScenario is independently restored in each browser. P1's position
// is reached by a real P0 pass, not a patched state. To hold the otherwise
// automatically skipped P1 window, the test calls the existing temporary
// Full Control preference setter during the real privacy handoff.
test('dos contextos: revelación parcial y privacidad visual para ambos asientos', async ({browser,baseURL}) => {
  const contexts=await Promise.all([browser.newContext({baseURL}),browser.newContext({baseURL})]);
  try {
    const pages=await Promise.all(contexts.map(context=>context.newPage()));
    for(const page of pages) {
      await page.addInitScript(()=>{localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','every');});
      // Deterministic image-service response for the owner's private card;
      // this makes the real presentation cache exercise the handoff boundary.
      await page.route('**/api.scryfall.com/**',route=>{
        const url=new URL(route.request().url());
        return url.searchParams.get('exact') === 'Private Untold'
          ? route.fulfill({json:{name:'Private Untold',image_uris:{normal:'https://cards.scryfall.io/normal/private-untold.jpg'}}})
          : route.abort();
      });
      await page.goto('/?e2e-scenario=stack-reveal-reflexive');
      await createBoardDriver(page).waitForDecision(90_000);
      await expect(page.locator('.app')).toHaveAttribute('data-viewer','0');
    }
    const [p0,p1]=pages;
    await expect(p0!.locator('.bottom-hand-dock')).toContainText('Private Untold');
    await p0!.locator('button[data-stack-entry-id="9"]').click();
    await expect(p0!.locator('[data-stack-revealed]')).toContainText('Library Beast');
    await p1!.locator('button[data-stack-entry-id="9"]').click();
    await expect.poll(()=>p1!.evaluate(()=>localStorage.getItem('mesa:scryfall:v3')?.includes('private untold') ?? false),{timeout:20_000}).toBe(true);
    await p1!.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
    const handoff=p1!.locator('.handoff');
    await expect(handoff).toBeVisible({timeout:30_000});
    await expect(p1!.locator('.app')).toHaveAttribute('data-viewer','1');
    // Hidden DOM and detached callout are checked while the barrier is up.
    await expect(p1!.locator('[data-stack-entry-id]')).toHaveCount(0);
    await expect(p1!.locator('[data-stack-callout]')).toHaveCount(0);
    await expect(p1!.locator('body')).not.toContainText('Private Untold');
    expect(await p1!.evaluate(()=>document.documentElement.outerHTML.includes('Private Untold'))).toBe(false);
    expect(await p1!.evaluate(()=>localStorage.getItem('mesa:scryfall:v3')?.toLowerCase().includes('private untold') ?? false)).toBe(false);
    const filtered=await p1!.evaluate(async()=>{
      const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
      const reply=await session.client.view(1);
      session.setFullControl(true);
      return {viewer:reply.viewer,secret:JSON.stringify(reply).includes('Private Untold'),revealed:reply.derived.stack_revealed_cards['9']};
    });
    expect(filtered).toMatchObject({viewer:1,secret:false,revealed:['Library Beast']});
    await handoff.locator('button').click();
    await expect(p1!.locator('.app')).toHaveAttribute('data-viewer','1');
    await p1!.locator('button[data-stack-entry-id="9"]').click();
    await expect(p1!.locator('[data-stack-revealed]')).toContainText('Library Beast');
    expect(await p1!.evaluate(()=>document.documentElement.outerHTML.includes('Private Untold'))).toBe(false);
    await p1!.locator('[data-decision-primary]').filter({hasText:'Pasar'}).click();
    await createBoardDriver(p1!).waitForDecision(30_000);
    await expect(p1!.locator('[data-stack-revealed]')).toHaveCount(0);
    await expect(p1!.locator('button[data-stack-entry-id="9"]')).toHaveCount(0);
  } finally { await Promise.all(contexts.map(context=>context.close())); }
});
