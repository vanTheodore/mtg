import { expect, test } from '@playwright/test';

// Synthetic viewer-filtered DTO: this tests presentation and withdrawal, not a
// claim that a particular card was revealed by a genuine Phase action.
test('la pila muestra solo nombres revelados por Phase y los retira al ocultarlos', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=priority-long-stack');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 90_000 });
  const id = await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const snapshot = session.snapshot!;
    const id = snapshot.state.stack.at(-1)!.id;
    session.snapshot = { ...snapshot, derived: { ...snapshot.derived, stack_display_groups: [], stack_revealed_cards: { [id]: ['Forest', 'Mountain'] } } };
    return id;
  });
  const stack = page.locator('section[aria-label="Pila"]');
  await stack.locator(`button[data-stack-entry-id="${id}"]`).click();
  await expect(page.locator('[data-stack-revealed]')).toHaveText('Reveladas: Forest, Mountain');
  await expect(page.locator('[data-stack-callout]')).toHaveAttribute('data-placement', 'board');
  // Narrow screens keep the callout in the scroll rail; rotating back restores
  // the board layer without changing its viewer-filtered content.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('[data-stack-callout]')).toHaveAttribute('data-placement', 'rail');
  await expect(page.locator('[data-stack-revealed]')).toHaveText('Reveladas: Forest, Mountain');
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator('[data-stack-callout]')).toHaveAttribute('data-placement', 'board');
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const { session } = await import(/* @vite-ignore */ path);
    const snapshot = session.snapshot!;
    session.snapshot = { ...snapshot, derived: { ...snapshot.derived, stack_revealed_cards: {} } };
  });
  await expect(page.locator('[data-stack-revealed]')).toHaveCount(0);
  await expect(page.locator('[data-stack-callout]')).not.toContainText('Reveladas:');
});
