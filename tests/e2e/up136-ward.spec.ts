import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace } from './support/engine-worker-trace';

// Each branch starts at the same original Ward trigger in the isolated WASM.
for (const pay of [true, false]) {
  test(`UP-136: Ward—Blight permite ${pay ? 'elegir la criatura publicada' : 'rechazar después de abrir el pago'}`, async ({ page }) => {
    await installEngineWorkerTrace(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.route('**/api.scryfall.com/**', (route) => route.abort());
    await page.goto('/?e2e-scenario=ward-blight');
    const first = page.locator('[data-unless-prompt]');
    await expect(first).toContainText('2 contadores −1/−1');
    await first.getByRole('button', { name: /^Pagar/ }).click();
    const prompt = page.locator('[data-pick-exactly-one-kind="unless-blight"]');
    await expect(prompt).toHaveAttribute('data-pick-exactly-one-player', '0');
    const recipient = prompt.locator('button[data-pick-exactly-one-option]');
    await expect(recipient).toHaveCount(1);
    const id = Number(await recipient.getAttribute('data-pick-exactly-one-option'));
    await (pay ? recipient : prompt.getByRole('button', { name: 'No pagar' })).click();
    await expect(prompt).toHaveCount(0);
    const trace = await readEngineWorkerTrace(page);
    const answers = trace.filter((entry) => {
      if (entry.kind !== 'request' || entry.op !== ENGINE_ACTION_OP) return false;
      const { actor, action } = entry.payload as { actor: number; action?: { type: string; data?: { cards?: number[]; pay?: boolean } } };
      return actor === 0 && (pay
        ? action?.type === 'SelectCards' && action.data?.cards?.length === 1 && action.data.cards[0] === id
        : action?.type === 'PayUnlessCost' && action.data?.pay === false);
    });
    expect(answers).toHaveLength(1);
    expect(trace.find((e) => e.kind === 'response' && e.workerId === answers[0].workerId && e.id === answers[0].id))
      .toMatchObject({ reply: { ok: true } });
  });
}
