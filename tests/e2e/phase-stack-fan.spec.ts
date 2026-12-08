import { expect, test } from '@playwright/test';

// Phase's eleven accepted casts are genuine. The mutations below deliberately
// replace viewer DTO fields and are presentation/identity tests, not gameplay.
test('abanico preserva nodos por ID y retira foco y revelación al salir la entrada', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=priority-long-stack');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 90_000 });
  const stack = page.locator('section[aria-label="Pila"]');
  await expect(stack.locator('ol li')).toHaveCount(4);
  const top = stack.locator('button[data-stack-entry-id]').first();
  const id = await top.getAttribute('data-stack-entry-id');
  expect(id).toMatch(/^\d+$/);
  await top.evaluate(node => { (window as any).__stackNode = node; });
  await top.click();
  await page.getByRole('button', { name: 'Cerrar detalles' }).focus();
  await page.evaluate(async id => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const snapshot = session.snapshot!;
    session.snapshot = { ...snapshot, derived: { ...snapshot.derived, stack_revealed_cards: { [id!]: ['Test revealed'] } } };
  }, id);
  await expect(page.locator('[data-stack-revealed]')).toHaveText('Reveladas: Test revealed');
  expect(await top.evaluate(node => node === (window as any).__stackNode)).toBe(true);
  await page.evaluate(async id => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const snapshot = session.snapshot!;
    session.snapshot = { ...snapshot, state: { ...snapshot.state, stack: snapshot.state.stack.filter((entry: { id: number }) => String(entry.id) !== id) }, derived: { ...snapshot.derived, stack_display_groups: [], stack_revealed_cards: {} } };
  }, id);
  await expect(page.locator('[data-stack-revealed]')).toHaveCount(0);
  await expect(page.locator('[data-stack-callout]')).toHaveCount(0);
  await expect(stack.locator(`button[data-stack-entry-id="${id}"]`)).toHaveCount(0);
  await expect(stack).toBeFocused();
});

test('la pila se puede contraer y cambiar de lado sin despachar acciones', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=priority-long-stack');
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-waiting', 'Priority', { timeout: 90_000 });
  await expect(app).toHaveAttribute('data-priority-sync-pending', 'false', { timeout: 30_000 });
  await expect(app).toHaveAttribute('data-busy', 'false', { timeout: 30_000 });
  const actions = await app.getAttribute('data-actions-applied');
  const stack = page.locator('section[aria-label="Pila"]');
  await stack.getByRole('button', { name: 'Mover pila a la izquierda' }).click();
  expect((await stack.boundingBox())!.x).toBeLessThan(200);
  await stack.getByRole('button', { name: 'Contraer pila' }).click();
  await expect(stack.getByRole('button', { name: /Expandir pila: 11 objetos/ })).toBeFocused();
  await stack.getByRole('button', { name: /Expandir pila/ }).click();
  await expect(stack.getByRole('button', { name: 'Contraer pila' })).toBeFocused();
  await expect(stack.locator('ol li')).toHaveCount(4);
  expect(await app.getAttribute('data-actions-applied')).toBe(actions);
});
