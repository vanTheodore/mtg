import { expect, test } from '@playwright/test';

// Synthetic consumer-contract fixture: modifies the worker reply; the real
// engine does not implement this artificial 15-player scenario. We verify the
// UI and outgoing payload, not engine acceptance or rules equivalence.
test('el respaldo conserva todas las acciones globales en Más opciones', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    const target = window as unknown as Window & { sentActions: unknown[] };
    target.sentActions = [];
    const NativeWorker = window.Worker;
    window.Worker = class extends NativeWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener('message', (event: MessageEvent) => {
          const reply = event.data?.reply;
          if (!reply?.ok || !reply.state || !reply.legal) return;
          reply.state.waiting_for = { type: 'ChooseDrawStepOrder', data: { player: reply.viewer, candidates: Array.from({ length: 15 }, (_, i) => i), ordered: [] } };
          reply.legal.actions = Array.from({ length: 15 }, (_, i) => ({ type: 'ChooseDrawStepPlayer', data: { player: i } }));
        });
      }
      postMessage(message: unknown, transfer: Transferable[]): void;
      postMessage(message: unknown, options?: StructuredSerializeOptions): void;
      postMessage(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions): void {
        const request = message as { payload?: { action?: unknown } };
        if (request.payload?.action) target.sentActions.push(request.payload.action);
        if (Array.isArray(transfer)) super.postMessage(message, transfer); else super.postMessage(message, transfer);
      }
    };
  });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto('/?e2e-scenario=target-cast');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'ChooseDrawStepOrder', { timeout: 30_000 });
  const panel = page.locator('[data-decision-tiers]');
  await panel.locator('summary').click();
  const options = panel.locator('[data-decision-action]');
  await expect(options).toHaveCount(15);
  await expect(options.last()).toContainText('Elegir al Jugador 15');
  await options.last().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as Window & { sentActions: unknown[] }).sentActions)).toContainEqual({ type: 'ChooseDrawStepPlayer', data: { player: 14 } });
});
