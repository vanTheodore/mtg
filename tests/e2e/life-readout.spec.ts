import { expect, test } from '@playwright/test';

// A presentation-contract test: the game and targeting are real Phase E2E
// scenarios; only the two derived life views are injected to exercise a team
// readout that the 1v1 scenario generator does not produce. Not an engine
// integration or shared-life rules test.
test('vida compartida e infinita se anuncian también al elegir un objetivo', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (event: MessageEvent) => {
          const reply = event.data?.reply;
          if (!reply?.ok || !reply.derived) return;
          reply.derived.shared_life = [{ current: 7, starting: 30, members: [0, 1] }];
          reply.derived.life_magnitude = { '1': 'Unbounded' };
        });
      }
    };
  });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=target-cast');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', { timeout: 30_000 });
  await expect(page.getByRole('group', { name: 'Jugador 1, 7 vidas compartidas' })).toBeVisible();
  await expect(page.getByRole('group', { name: 'Jugador 2, ∞ vidas compartidas' })).toBeVisible();
  const card = page.locator('section[aria-label^="Tu mano"] [data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
  await card.click();
  await page.getByRole('group', { name: 'Acciones rápidas de Lightning Bolt' }).getByRole('button', { name: 'Lanzar', exact: true }).click();
  const target = page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]');
  await expect(target).toBeVisible({ timeout: 30_000 });
  await expect(target).toHaveAccessibleName('Elegir Jugador 2 como objetivo ∞ vidas compartidas');
  await target.click();
  await expect(page.locator('[data-target-prompt]')).toHaveCount(0, { timeout: 30_000 });
});
