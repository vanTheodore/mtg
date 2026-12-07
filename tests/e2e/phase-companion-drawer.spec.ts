import { expect, test, type Page } from '@playwright/test';
import type { EngineSnapshot } from '../../src/lib/engine/types';

// Presentation fixture, not a genuine companion game. The action is recorded at
// the session boundary so it cannot mutate a fabricated engine position.
async function setup(page: Page, width: number, legal: boolean, used = false) {
  await page.setViewportSize({ width, height: 844 });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/stress?hand=4&tokens=0&actions=1');
  await expect.poll(() => page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    return Boolean((await import(/* @vite-ignore */ path)).session.snapshot);
  })).toBe(true);
  await page.evaluate(async ({ legal, used }) => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const s = session.snapshot as EngineSnapshot;
    // The stress page supplies a partial mock snapshot; this presentation-only
    // fixture deliberately replaces its player list without claiming engine provenance.
    const players = [{ id: 0, hand: [], graveyard: [], companion: {
      card: { card: { name: 'Lurrus of the Dream-Den' }, count: 1 }, used
    }}] as unknown as EngineSnapshot['state']['players'];
    session.snapshot = { ...s, state: { ...s.state, players }, legal: { ...s.legal,
      actions: legal ? [...s.legal.actions, { type: 'CompanionToHand' }] : s.legal.actions.filter(a => a.type !== 'CompanionToHand') } };
    (window as unknown as { companionActions: unknown[] }).companionActions = [];
    session.dispatch = async (action: unknown) => { (window as unknown as { companionActions: unknown[] }).companionActions.push(action); return { kind: 'applied' }; };
  }, { legal, used });
}

for (const width of [390, 1440]) {
  test(`companion es la última carta y solo despacha la acción global publicada (${width})`, async ({ page }) => {
    await setup(page, width, true);
    const fan = page.locator('.hand-zone .hand-scroll');
    await expect(fan.locator('[data-fan-zone="companion"]')).toHaveCount(1);
    expect(await fan.locator('.hand-card').last().getAttribute('data-fan-zone')).toBe('companion');
    const companion = fan.getByRole('button', { name: 'Compañero Lurrus of the Dream-Den, poner en la mano' });
    await companion.scrollIntoViewIfNeeded();
    await companion.click();
    expect(await page.evaluate(() => (window as unknown as { companionActions: unknown[] }).companionActions)).toEqual([{ type: 'CompanionToHand' }]);
    await page.evaluate(async () => {
      const path = '/src/lib/game/session.svelte.ts';
      const { session } = await import(/* @vite-ignore */ path);
      const s = session.snapshot as EngineSnapshot;
      session.snapshot = { ...s, legal: { ...s.legal, actions: s.legal.actions.filter(a => a.type !== 'CompanionToHand') } };
    });
    await expect(companion).toHaveCount(0);
    const unavailable = fan.getByRole('button', { name: 'Compañero Lurrus of the Dream-Den', exact: true });
    await expect(unavailable).toHaveAttribute('aria-disabled', 'true');
    // A synthetic click also cannot bypass the current legal offer.
    await unavailable.dispatchEvent('click');
    expect(await page.evaluate(() => (window as unknown as { companionActions: unknown[] }).companionActions)).toEqual([{ type: 'CompanionToHand' }]);
  });
}

test('un companion usado no duplica la carta puesta en mano', async ({ page }) => {
  await setup(page, 390, true, true);
  await expect(page.locator('[data-fan-zone="companion"]')).toHaveCount(0);
});

test('el toque móvil de una carta de mano abre el drawer sin despachar', async ({ page }) => {
  await setup(page, 390, true);
  const card = page.locator('.hand-zone [data-fan-zone="hand"] [data-card-id]').first();
  await card.scrollIntoViewIfNeeded();
  await card.click();
  await expect(page.getByRole('dialog', { name: 'Mano (4)' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { companionActions: unknown[] }).companionActions)).toEqual([]);
});

test('pulsación larga en el drawer inspecciona sin ejecutar la oferta', async ({ page }) => {
  await setup(page, 390, true);
  await page.getByRole('button', { name: 'Mano 4, ver toda la mano' }).click();
  const card = page.getByRole('dialog', { name: 'Mano (4)' }).locator('[data-card-id]').first();
  const box = await card.boundingBox();
  if (!box) throw new Error('drawer card missing');
  // Real touch pointer sequence, including time held down.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }] });
  await page.waitForTimeout(600);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { companionActions: unknown[] }).companionActions)).toEqual([]);
});
