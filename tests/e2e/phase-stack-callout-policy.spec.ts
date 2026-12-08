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
  await expect(page.locator('.app')).toHaveAttribute('data-priority-sync-pending','false');
  return { app:page.locator('.app'), stack:page.locator('section[aria-label="Pila"]'), bubble:page.locator('[data-stack-callout]'), card:page.locator('button[data-stack-entry-id="9"]'), bolt:page.locator('[data-stack-details="9"]') };
}

test('habilidad genuina: apertura automática, cierre persistente y reapertura explícita', async ({page}) => {
  await page.mouse.move(0,0);
  const {app,stack,bubble,card,bolt} = await open(page,1440);
  const actions=await app.getAttribute('data-actions-applied');
  await expect(bubble).toContainText('Library Beast');
  const arc = page.locator('.board-overlay .arc[data-kind="stack"]');
  await expect(arc).toHaveAttribute('data-active', 'true');
  await expect.poll(async () => {
    const start = await arc.locator('.stroke').getAttribute('d');
    const match = start?.match(/^M\s+([\d.]+)\s+([\d.]+)/);
    const box = await card.evaluate(node => node.closest('li')!.getBoundingClientRect().toJSON());
    return !!match && Math.abs(Number(match[1]) - (box.x + box.width / 2)) < 2 && Math.abs(Number(match[2]) - (box.y + box.height / 2)) < 2;
  }).toBe(true);
  await expect(bolt).toHaveAttribute('aria-expanded','true');
  await bolt.click();
  await expect(bubble).toHaveCount(0);
  await page.mouse.move(0,0);
  await page.waitForTimeout(300);
  await expect(bubble).toHaveCount(0);
  // The bolt claims without moving focus and reopens its own dismissal.
  await bolt.click();
  await expect(bubble).toBeVisible();
  await bubble.getByRole('button',{name:'Cerrar detalles'}).focus();
  await page.keyboard.press('Escape');
  await expect(bubble).toHaveCount(0);
  await expect(card).toBeFocused();
  await page.waitForTimeout(300);
  await expect(bubble).toHaveCount(0); // focus returned by Escape is not a fresh arrival
  await stack.getByRole('button',{name:'Contraer pila'}).focus();
  await card.focus();
  await expect(bubble).toBeVisible(); // fresh focus asks again
  await stack.getByRole('button',{name:'Contraer pila'}).click();
  await expect(bubble).toHaveCount(0);
  await expect(arc).toHaveCount(0);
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
