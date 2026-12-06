import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

test('la criatura girada genuina se sacrifica con un toque real en móvil', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    const fixture = JSON.parse(await readFile('tests/e2e/fixtures/genuine-sacrifice.json', 'utf8'));
    const ids = fixture.state.waiting_for.data.cards as number[];
    const tapped = ids.find(id => fixture.state.objects[String(id)].tapped);
    expect(tapped).toBeDefined();
    await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
    await page.route('**/api.scryfall.com/**', r => r.abort());
    await page.route('**/e2e-scenarios/genuine-sacrifice.json', r => r.fulfill({ json: fixture }));
    await installEngineWorkerTrace(page);
    await page.goto('/?e2e-scenario=genuine-sacrifice');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'EffectZoneChoice', { timeout: 30_000 });
    const card = page.locator(`section.battlefield[data-side="player"] [data-card-id="${tapped}"]`);
    await expect(card).toHaveAttribute('data-targetable', 'true');
    await card.tap();
    await expect.poll(async () => (await readEngineWorkerTrace(page)).filter(e => e.kind === 'request' && e.op === ENGINE_ACTION_OP && (e.payload as {action?: {type?: string}})?.action?.type === 'SelectCards').length).toBe(1);
    const sent = (await readEngineWorkerTrace(page)).find((e): e is WorkerTraceRequest => e.kind === 'request' && e.op === ENGINE_ACTION_OP && (e.payload as {action?: {type?: string}})?.action?.type === 'SelectCards')!;
    expect((sent.payload as {actor: number; action: {data: unknown}}).actor).toBe(0);
    expect((sent.payload as {action: {data: unknown}}).action.data).toEqual({ cards: [tapped] });
    await expect(page.locator('.app')).not.toHaveAttribute('data-waiting', 'EffectZoneChoice');
    await expect(card).toHaveCount(0);
    await expect(page.locator('.player-bar[data-player-id="0"] [data-zone-pile="graveyard"]')).toHaveAttribute('data-count', '1');
  } finally { await context.close(); }
});
