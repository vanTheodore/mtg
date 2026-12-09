import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Scripted presentation fixture: these assertions do not prove engine parity.
async function setup(page: Page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/stress?hand=6&tokens=0&actions=1');
  await expect.poll(() => page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    return session.snapshot !== null;
  })).toBe(true);
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const client = session.client;
    const dispatch = client.action.bind(client);
    (window as unknown as {handActions: unknown[]}).handActions = [];
    client.action = async (...args: Parameters<typeof client.action>) => {
      const request = args[1] as {type?: string};
      if (request.type !== 'SetPriorityPassingMode' && request.type !== 'SetPhaseStops')
        (window as unknown as {handActions: unknown[]}).handActions.push(request);
      return dispatch(...args);
    };
  });
  await page.getByRole('button', {name: 'Mano 6, ver toda la mano'}).click();
  await expect(page.getByRole('dialog', {name: 'Mano (6)'})).toBeVisible();
}

test.describe('drawer de mano de Phase', () => {
  test.use({hasTouch: true, isMobile: true});
  test('el diálogo no introduce infracciones automáticas graves', async ({page}) => {
    await setup(page);
    const result = await new AxeBuilder({page}).include('dialog.hand-drawer').analyze();
    expect(result.violations.filter(v => v.impact === 'critical' || v.impact === 'serious')).toEqual([]);
  });
  test('organización, foco, Escape y retorno al disparador', async ({page}) => {
    await setup(page);
    const dialog = page.getByRole('dialog', {name:'Mano (6)'});
    await expect(dialog.getByRole('button', {name:'Cerrar'})).toBeFocused();
    await expect(dialog.locator('.drawer-card')).toHaveCount(6);
    await dialog.getByLabel('Solo jugables').check();
    await expect(dialog.locator('.drawer-card')).toHaveCount(5);
    await dialog.getByLabel('Orden').selectOption('name');
    const names = await dialog.locator('.drawer-card [data-card-id]').evaluateAll(cards => cards.map(c => c.getAttribute('data-card-id')));
    expect(names).toEqual(['1000','1001','1002','1004','1003']);
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('button',{name:'Mano 6, ver toda la mano'})).toBeFocused();
  });
  test('foco inicial no desplaza la mano densa y el foco posterior permite desplazarse', async ({page}) => {
    // Presentation fixture: checks native dialog and scrolling, not gameplay.
    await page.setViewportSize({width:320, height:480});
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/stress?hand=30&tokens=0&actions=1');
    const trigger = page.getByRole('button', {name:'Mano 30, ver toda la mano'});
    await expect(trigger).toBeVisible();
    await trigger.click();
    const dialog = page.getByRole('dialog', {name:'Mano (30)'});
    const grid = dialog.locator('.grid');
    await expect(dialog.getByRole('button', {name:'Cerrar'})).toBeFocused();
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBe(0);
    expect(await grid.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
    // A subsequent focus on an off-screen card still scrolls normally: the
    // prevention applies only to initial focus, not later focus navigation.
    const last = dialog.locator('[data-card-id]').last();
    await last.focus();
    await expect(last).toBeFocused();
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByRole('button', {name:'Cerrar'})).toBeFocused();
    await expect.poll(() => grid.evaluate(el => el.scrollTop)).toBe(0);
  });
  test('acción única se despacha una vez; una que consume la fuente exige elección', async ({page}) => {
    await setup(page);
    const dialog = page.getByRole('dialog', {name:'Mano (6)'});
    await dialog.locator('[data-card-id="1004"]').click();
    const chooser = dialog.getByRole('region',{name:'Acciones de Insectile Aberration'});
    await expect(chooser).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as {handActions: unknown[]}).handActions)).toEqual([]);
    await chooser.getByRole('button',{name:'Cancelar'}).click();
    await expect(chooser).not.toBeVisible();
    await dialog.locator('[data-card-id="1000"]').click();
    await expect(dialog).not.toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as {handActions: unknown[]}).handActions)).toEqual([
      {type:'PlayLand',data:{object_id:1000,card_id:1000}}
    ]);
  });
  test('múltiples ofertas permanecen explícitas e inspección sin oferta es accesible', async ({page}) => {
    await setup(page);
    const dialog = page.getByRole('dialog', {name:'Mano (6)'});
    await dialog.locator('[data-card-id="1002"]').click();
    const chooser = dialog.getByRole('region',{name:'Acciones de Insectile Aberration'});
    await expect(chooser.locator('button')).toHaveCount(4);
    await chooser.getByRole('button',{name:'Cancelar'}).click();
    await dialog.locator('[data-card-id="1005"]').click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('dialog',{name:'Carta ampliada'})).toBeVisible();
  });
  test('una oferta desaparecida o un cambio de prioridad invalida el selector', async ({page}) => {
    await setup(page);
    const dialog = page.getByRole('dialog',{name:'Mano (6)'});
    await dialog.locator('[data-card-id="1004"]').click();
    await expect(dialog.getByRole('region',{name:'Acciones de Insectile Aberration'})).toBeVisible();
    await page.evaluate(async () => {
      const path = '/src/lib/game/session.svelte.ts';
      const { session } = await import(/* @vite-ignore */ path);
      if (session.snapshot) session.snapshot = {...session.snapshot, state:{...session.snapshot.state, priority_player:1}};
    });
    await expect(dialog.getByRole('region',{name:'Acciones de Insectile Aberration'})).toHaveCount(0);
    expect(await page.evaluate(() => (window as unknown as {handActions: unknown[]}).handActions)).toEqual([]);
  });
  test('el descarte múltiple conserva candidatos, selección y confirmación en móvil', async ({page}) => {
    // Presentation-only fixture; a separate real-engine test is needed to
    // certify the reducer path. The eligibility and actor are explicit DTOs.
    await setup(page);
    const dialog = page.getByRole('dialog',{name:'Mano (6)'});
    await dialog.getByLabel('Solo jugables').check();
    await page.evaluate(async () => {
      const path='/src/lib/game/session.svelte.ts';
      const {session}=await import(/* @vite-ignore */ path);
      if (!session.snapshot) throw Error('Missing scripted snapshot');
      session.snapshot={...session.snapshot,state:{...session.snapshot.state,
        waiting_for:{type:'DiscardChoice',data:{player:0,count:2,cards:[1000,1002],up_to:false}}}} as typeof session.snapshot;
    });
    await expect(dialog.getByLabel('Solo jugables')).not.toBeChecked();
    const prompt=dialog.locator('[data-drawer-discard]');
    const confirm=prompt.getByRole('button',{name:'Confirmar descarte'});
    await expect(confirm).toBeDisabled();
    const first=dialog.locator('[data-card-id="1000"]');
    const other=dialog.locator('[data-card-id="1001"]');
    const second=dialog.locator('[data-card-id="1002"]');
    await other.click();
    await expect(other).toHaveAttribute('aria-pressed','false');
    await first.click();
    await expect(first).toHaveAttribute('aria-pressed','true');
    await expect(confirm).toBeDisabled();
    await second.click();
    await expect(second).toHaveAttribute('aria-pressed','true');
    await expect(confirm).toBeEnabled();
    await confirm.click();
    await expect(dialog).not.toBeVisible();
    await expect.poll(() => page.evaluate(() => (window as unknown as {handActions: unknown[]}).handActions)).toEqual([
      {type:'SelectCards',data:{cards:[1000,1002]}}
    ]);
  });
  test('el descarte de otro asiento no se selecciona ni se despacha', async ({page}) => {
    await setup(page);
    await page.evaluate(async () => {
      const path='/src/lib/game/session.svelte.ts';
      const {session}=await import(/* @vite-ignore */ path);
      if (!session.snapshot) throw Error('Missing scripted snapshot');
      session.snapshot={...session.snapshot,state:{...session.snapshot.state,
        waiting_for:{type:'DiscardChoice',data:{player:1,count:1,cards:[1000],up_to:false}}}} as typeof session.snapshot;
    });
    const dialog=page.getByRole('dialog',{name:'Mano (6)'});
    await expect(dialog.locator('[data-drawer-discard]')).toHaveCount(0);
    await dialog.locator('[data-card-id="1000"]').click();
    expect(await page.evaluate(() => (window as unknown as {handActions: unknown[]}).handActions)).toEqual([]);
  });
  test('un cambio a objetivos cierra el drawer antes de actuar en la mesa', async ({page}) => {
    await setup(page);
    await page.evaluate(async () => {
      const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
      if (session.snapshot) session.snapshot = {...session.snapshot, state:{...session.snapshot.state, waiting_for:{type:'TargetSelection',data:{player:0}}}} as typeof session.snapshot;
    });
    await expect(page.getByRole('dialog',{name:'Mano (6)'})).not.toBeVisible();
  });
});
