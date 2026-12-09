import { expect, test } from '@playwright/test';

// The Yuna ability and its filtered revelation are from the 7799 GameScenario;
// the interactions below do not alter the engine snapshot or dispatch actions.
async function open(page: import('@playwright/test').Page, width: number) {
  await page.setViewportSize({width,height:844});
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass','off'); localStorage.setItem('mesa:handoffMode','turn'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=stack-reveal-reflexive');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:90_000});
  // A false pending flag during startup alone is not proof that the initial
  // seat preferences have reached the engine. Measure interactions only once
  // the existing published engine mode and sync status agree.
  await expect(page.locator('[data-advanced-surface]')).toHaveAttribute('data-engine-priority-mode','FullControl',{timeout:30_000});
  await expect(page.locator('[data-advanced-surface]')).toHaveAttribute('data-priority-sync','synced',{timeout:30_000});
  await expect(page.locator('.app')).toHaveAttribute('data-busy','false',{timeout:30_000});
  return { app:page.locator('.app'), stack:page.locator('section[aria-label="Pila"]'), bubble:page.locator('[data-stack-callout]'), card:page.locator('button[data-stack-entry-id="9"]'), bolt:page.locator('[data-stack-details="9"]') };
}

test('habilidad genuina: apertura automática, cierre persistente y reapertura explícita', async ({page}, testInfo) => {
  const checkpoint = (description: string) => testInfo.annotations.push({type:'e2e-checkpoint',description});
  await page.mouse.move(0,0);
  const {app,stack,bubble,card,bolt} = await open(page,1440);
  const actions=await app.getAttribute('data-actions-applied');
  checkpoint('apertura inicial');
  await expect(bubble).toContainText('Library Beast');
  checkpoint('arco activo');
  const arc = page.locator('.board-overlay .arc[data-kind="stack"]');
  await expect(arc).toHaveAttribute('data-active', 'true');
  checkpoint('origen del arco en tarjeta visible');
  type Rect = {x:number;y:number;width:number;height:number};
  const diagnostic: {last: {actual: {x:number;y:number} | null; expected: {x:number;y:number}; row: Rect; band: Rect} | null} = {last:null};
  try {
    await expect.poll(async () => {
      // Read both sides in the same browser task: separate protocol round trips
      // may straddle a layout or animation frame on a loaded CI worker.
      diagnostic.last = await card.evaluate(node => {
        const row = node.closest('li')!.getBoundingClientRect();
        const scroller = node.closest('.stack-list')!.getBoundingClientRect();
        const start = document.querySelector('.board-overlay .arc[data-kind="stack"] .stroke')?.getAttribute('d');
        const match = start?.match(/^M\s+(-?[\d.]+)\s+(-?[\d.]+)/);
        const top = Math.min(Math.max(row.top, scroller.top), scroller.bottom);
        const bottom = Math.max(Math.min(row.bottom, scroller.bottom), scroller.top);
        return {actual: match ? {x:Number(match[1]),y:Number(match[2])} : null,
          expected:{x:row.left + row.width / 2,y:(top + bottom) / 2}, row:row.toJSON(), band:scroller.toJSON()};
      });
      const {actual,expected} = diagnostic.last;
      return !!actual && Math.abs(actual.x - expected.x) < 2 && Math.abs(actual.y - expected.y) < 2;
    }).toBe(true);
  } catch (error) {
    // Use the existing bounded geometry diagnostic; never emit names or hands.
    const point = (p: {x:number;y:number} | null | undefined) => p ? {tag:'point',rect:{...p,width:0,height:0}} : null;
    const rect = (r: Rect | undefined) => r ? {tag:'rect',rect:r} : null;
    console.log(`MESA_E2E_POINTER_DIAGNOSTIC ${JSON.stringify({label:'stack-arc',target:point(diagnostic.last?.actual),firstHit:point(diagnostic.last?.expected),ancestors:[rect(diagnostic.last?.row),rect(diagnostic.last?.band)]})}`);
    throw error;
  }
  checkpoint('cierre y persistencia');
  await expect(bolt).toHaveAttribute('aria-expanded','true');
  await bolt.click();
  await expect(bubble).toHaveCount(0);
  await page.mouse.move(0,0);
  await page.waitForTimeout(300);
  await expect(bubble).toHaveCount(0);
  checkpoint('reapertura y Escape');
  // The bolt claims without moving focus and reopens its own dismissal.
  await bolt.click();
  await expect(bubble).toBeVisible();
  await bubble.getByRole('button',{name:'Cerrar detalles'}).focus();
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.waitForTimeout(300);
  await expect(bubble).toHaveCount(0); // focus returned by Escape is not a fresh arrival
  checkpoint('foco fresco y contracción');
  await stack.getByRole('button',{name:'Contraer pila'}).focus();
  await card.focus();
  await expect(bubble).toBeVisible(); // fresh focus asks again
  await stack.getByRole('button',{name:'Contraer pila'}).click();
  await expect(bubble).toHaveCount(0);
  await expect(arc).toHaveCount(0);
  checkpoint('expansión y acciones intactas');
  await stack.getByRole('button',{name:/Expandir pila/}).click();
  await expect(bubble).toBeVisible();
  await expect(arc).toHaveCount(1);
  expect(await app.getAttribute('data-actions-applied')).toBe(actions);
});

test('sin espacio lateral la habilidad espera una solicitud explícita y vuelve a cerrarse al soltarla', async ({page}) => {
  await page.mouse.move(0,0);
  const {bubble,bolt} = await open(page,320);
  await expect(bolt).toHaveAttribute('aria-expanded','false');
  await expect(bubble).toHaveCount(0);
  await bolt.click();
  await expect(bubble).toContainText('Library Beast');
  await page.locator('.phase-game-board').click({position:{x:5,y:5}});
  await expect(bubble).toHaveCount(0);
});

// Synthetic projection: duplicate the real ability only to exercise the fan's
// competing hover/bolt/focus transitions. It is not a second engine trigger.
test('el bolt de una entrada cubierta reclama la burbuja sin reabrir la que se cerró', async ({page}) => {
  await page.mouse.move(0,0);
  const {bubble,stack} = await open(page,1440);
  await page.evaluate(async () => {
    const path='/src/lib/game/session.svelte.ts'; const {session}=await import(/* @vite-ignore */path);
    const s=session.snapshot!, entry=s.state.stack.at(-1)!;
    session.snapshot={...s,state:{...s.state,stack:[{...entry,id:99},entry]},derived:{...s.derived,stack_display_groups:[],
      stack_entry_details:{...s.derived.stack_entry_details,'99':s.derived.stack_entry_details['9']},
      stack_revealed_cards:{...s.derived.stack_revealed_cards,'99':['Synthetic second']}}};
  });
  await expect(stack.locator('button[data-stack-entry-id]')).toHaveCount(2);
  await expect(bubble).toHaveAttribute('data-stack-entry-id','9');
  const covered=stack.locator('[data-stack-details="99"]');
  await covered.click();
  await expect(bubble).toHaveAttribute('data-stack-entry-id','99');
  await expect(bubble).toContainText('Synthetic second');
  await covered.click();
  // The closed covered entry releases its claim; the default top resumes.
  await expect(bubble).toHaveAttribute('data-stack-entry-id','9');
  await page.mouse.move(0,0);
  await expect(bubble).toHaveAttribute('data-stack-entry-id','9');
  await covered.click();
  await expect(bubble).toHaveAttribute('data-stack-entry-id','99');
});

// A rail can change placement without resizing the viewport or changing the
// engine revision. The arc must follow the rendered (possibly clipped) card,
// not the earlier centered position. No synthetic geometry or offsets.
test('el arco sigue la tarjeta al mover el rail sin cambiar la ventana', async ({page}) => {
  const {card,app} = await open(page,1440);
  const initial=await app.getAttribute('data-actions-applied');
  const stack=page.locator('.stack-host .stack');
  const arc=page.locator('.board-overlay .arc[data-kind="stack"] .stroke');
  const matched=async()=>card.evaluate(node=>{
    const row=node.closest('li')!.getBoundingClientRect();
    const band=node.closest('.stack-list')!.getBoundingClientRect();
    const path=document.querySelector('.board-overlay .arc[data-kind="stack"] .stroke')?.getAttribute('d');
    const m=path?.match(/^M\s+(-?[\d.]+)\s+(-?[\d.]+)/);
    const top=Math.min(Math.max(row.top,band.top),band.bottom), bottom=Math.max(Math.min(row.bottom,band.bottom),band.top);
    return !!m && Math.abs(Number(m[1])-(row.left+row.width/2))<2 && Math.abs(Number(m[2])-(top+bottom)/2)<2;
  });
  await expect(arc).toBeAttached();
  for (const above of [true,false,true]) {
    await stack.evaluate((node,value)=>node.classList.toggle('above-rail',value),above);
    await expect.poll(matched).toBe(true);
  }
  expect(await app.getAttribute('data-actions-applied')).toBe(initial);
});

test('el arco sigue una transición de geometría del panel ancestro', async ({page}) => {
  const {card}=await open(page,1440);
  await page.emulateMedia({reducedMotion:'no-preference'});
  const stack=page.locator('.stack-host .stack');
  const arc=page.locator('.board-overlay .arc[data-kind="stack"] .stroke');
  await expect(arc).toBeAttached();
  // Let the card's own entrance finish: only the ancestor moves afterward.
  await page.waitForTimeout(400);
  const before=await card.evaluate(node=>node.closest('li')!.getBoundingClientRect().top);
  await stack.evaluate(node=>{
    const panel=node as HTMLElement;
    panel.style.transition='top 800ms linear, transform 800ms linear';
    void panel.getBoundingClientRect();
    const atTop=getComputedStyle(panel).transform==='none';
    panel.style.top=atTop ? '50%' : '12px';
    panel.style.transform=atTop ? 'translateY(-50%)' : 'none';
  });
  // Require actual motion, then the visible card and SVG to converge at its
  // new location without dispatching an engine action or any extra event.
  await expect.poll(async()=>Math.abs((await card.evaluate(node=>node.closest('li')!.getBoundingClientRect().top))-before)).toBeGreaterThan(10);
  await stack.evaluate(async node=>{
    const moves=node.getAnimations().filter(animation=>animation instanceof CSSTransition && ['top','transform'].includes(animation.transitionProperty));
    if (!moves.length) throw Error('No ancestor geometry transition');
    await Promise.all(moves.map(animation=>animation.finished.catch(()=>undefined)));
  });
  await expect.poll(async()=>card.evaluate(node=>{
    const row=node.closest('li')!.getBoundingClientRect();
    const band=node.closest('.stack-list')!.getBoundingClientRect();
    const path=document.querySelector('.board-overlay .arc[data-kind="stack"] .stroke')?.getAttribute('d');
    const m=path?.match(/^M\s+(-?[\d.]+)\s+(-?[\d.]+)/);
    const top=Math.min(Math.max(row.top,band.top),band.bottom),bottom=Math.max(Math.min(row.bottom,band.bottom),band.top);
    return !!m && Math.abs(Number(m[1])-(row.left+row.width/2))<2 && Math.abs(Number(m[2])-(top+bottom)/2)<2;
  }),{timeout:4000}).toBe(true);
});
