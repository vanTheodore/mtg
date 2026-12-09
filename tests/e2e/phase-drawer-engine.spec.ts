import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// target-cast is an engine fixture, not a naturally reached twin-game state.
// The cast and resulting target selection are sent to the actual Phase WASM.
for (const width of [390, 1440]) {
  test(`${width === 390 ? 'drawer móvil' : 'abanico de escritorio'} despacha un lanzamiento y libera la selección de objetivo a ${width}`, async ({page}) => {
    await page.setViewportSize({width, height: width === 390 ? 844 : 900});
    await page.addInitScript(() => localStorage.setItem('mesa:autoPass','off'));
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-cast');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30000});
    const a11y = await new AxeBuilder({page}).analyze();
    expect(a11y.violations.filter(v => v.impact === 'critical' || v.impact === 'serious').map(v => v.id)).toEqual([]);
    if (width === 390) {
      const badge = page.getByRole('button',{name:/ver toda la mano/});
      await expect(badge).toBeVisible();
      await badge.click();
      const drawer = page.getByRole('dialog',{name:/Mano \(/});
      await expect(drawer).toBeVisible();
      await drawer.locator('[data-card-id]').filter({hasText:'Lightning Bolt'}).click();
      await expect(drawer).not.toBeVisible();
    } else {
      // Phase keeps the full-hand badge inside the portrait action rail; on
      // desktop the same engine action is reached through the fanned card.
      await page.locator('.bottom-hand-dock [data-card-id]').filter({hasText:'Lightning Bolt'}).click();
      await page.getByRole('button',{name:'Lanzar Lightning Bolt'}).click();
    }
    await expect(page.locator('.app')).toHaveAttribute('data-waiting','TargetSelection',{timeout:30000});
    const target = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
    await expect(target).toBeVisible();
    const before = Number(await page.locator('.app').getAttribute('data-actions-applied'));
    await target.click();
    await expect.poll(async () => Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  });
}

// Reach cleanup by playing an actual deterministic game with Phase's offered
// actions. Only setup is automated; the discard itself is performed on the
// rendered mobile drawer and reaches the same live worker.
test('descarte de limpieza real selecciona y confirma cartas en el drawer móvil', async ({page}, testInfo) => {
  test.setTimeout(180_000);
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**', route=>route.abort());
  await page.goto('/?autostart');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting',/MulliganDecision|Priority/,{timeout:90_000});
  const setup = await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts';
    const {session}=await import(/* @vite-ignore */ path);
    const trace:unknown[]=[];
    for (let i=0;i<100;i++) {
      const s=session.snapshot;
      if(!s) throw Error('Game not initialized');
      if(s.state.waiting_for.type==='DiscardToHandSize') return {trace,player:s.viewer,cards:session.discardPrompt?.cards,count:session.discardPrompt?.count};
      if(s.outcome) throw Error('Game ended before cleanup');
      if(session.needsHandoff) session.confirmHandoff();
      const actions=s.legal.actions;
      const pick=actions.find((a:any)=>a.type==='MulliganDecision' && JSON.stringify(a.data?.choice).includes('Keep'))
        ?? actions.find((a:any)=>a.type==='DeclareAttackers' && a.data?.attacks?.length===0)
        ?? actions.find((a:any)=>a.type==='DeclareBlockers' && a.data?.assignments?.length===0)
        ?? actions.find((a:any)=>a.type==='PassPriority');
      if(!pick) throw Error(`No setup action: ${JSON.stringify({waiting:s.state.waiting_for,actions})}`);
      const result=await session.dispatch(pick);
      trace.push({viewer:s.viewer,waiting:s.state.waiting_for.type,action:pick.type,result:result.kind});
      // A preference sync may publish a newer window while this automated
      // setup pass waits in the queue. Never replay that captured action: the
      // next iteration must read Phase's new snapshot and choose again.
      if(result.kind==='stale') continue;
      if(result.kind!=='accepted') throw Error(`Setup rejected: ${JSON.stringify(trace.at(-1))}`);
    }
    throw Error(`No cleanup reached: ${JSON.stringify(trace)}`);
  });
  await testInfo.attach('real-cleanup-setup.json',{body:JSON.stringify(setup,null,2),contentType:'application/json'});
  expect(setup.count).toBeGreaterThan(0);
  expect(setup.cards?.length).toBeGreaterThanOrEqual(setup.count!);
  if(await page.locator('.handoff').isVisible()) await page.locator('.handoff button').click();
  await page.getByRole('button',{name:/ver toda la mano/}).filter({visible:true}).click();
  const drawer=page.getByRole('dialog',{name:/Mano \(/});
  const confirm=drawer.locator('[data-drawer-discard]').getByRole('button',{name:'Confirmar descarte'});
  await expect(confirm).toBeDisabled();
  for(const id of setup.cards!.slice(0,setup.count)) {
    const card=drawer.locator(`[data-card-id="${id}"]`);
    await card.scrollIntoViewIfNeeded();
    await card.click();
    await expect(card).toHaveAttribute('aria-pressed','true');
  }
  await expect(confirm).toBeEnabled();
  const before=Number(await page.locator('.app').getAttribute('data-actions-applied'));
  await confirm.click();
  await expect(drawer).not.toBeVisible();
  await expect.poll(async()=>Number(await page.locator('.app').getAttribute('data-actions-applied'))).toBeGreaterThan(before);
  await expect(page.locator('.app')).not.toHaveAttribute('data-waiting','DiscardToHandSize');
  await expect(page.locator('.floating-alert.error')).toHaveCount(0);
});
