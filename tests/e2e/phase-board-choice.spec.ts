import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

test.describe('elecciones directas sobre el campo', () => {
  for (const viewport of [{ width: 320, height: 844 }, { width: 390, height: 844 }, { width: 1440, height: 900 }]) {
    test(`conserva identidades y confirmación en ${viewport.width}×${viewport.height}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
      await page.route('**/api.scryfall.com/**', r => r.abort());
      await installEngineWorkerTrace(page);
      await page.goto('/?e2e-scenario=obligatory-decision');
      await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'KeepExactPermanentsChoice', { timeout: 30_000 });
      const board = page.locator('section.battlefield[data-side="player"]');
      const card = (id: number) => board.locator(`[data-card-id="${id}"]`);
      const confirm = page.locator('[data-board-choice] button.primary');
      await expect(page.locator('[data-board-choice] details')).not.toHaveAttribute('open', '');
      await expect(confirm).toBeDisabled();
      for (const id of [1, 2, 3]) await expect(card(id)).toHaveAttribute('data-targetable', 'true');
      // Phase staggers matching permanents: earlier members expose their left
      // edge rather than their center. Click that visible strip, not a covered
      // center point, so this exercises the actual individual target.
      await card(1).click({ position: { x: 10, y: 35 } });
      await expect(card(1)).toHaveAttribute('aria-pressed', 'true');
      await card(1).click({ position: { x: 10, y: 35 } });
      await expect(card(1)).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByRole('dialog', { name: 'Carta ampliada' })).toHaveCount(0);
      await card(2).focus(); await page.keyboard.press('Enter');
      await card(1).click({ position: { x: 10, y: 35 } });
      await expect(confirm).toBeEnabled();
      await card(3).click({ position: { x: 10, y: 35 } }); // Cannot exceed the engine's maximum.
      await expect(card(3)).toHaveAttribute('aria-pressed', 'false');
      const before = await readEngineWorkerTrace(page);
      await confirm.click();
      await expect.poll(async () => (await readEngineWorkerTrace(page)).filter(e => e.kind === 'request' && e.op === ENGINE_ACTION_OP && (e.payload as { action?: { type?: string } })?.action?.type === 'ChooseKeptPermanents').length).toBe(1);
      const trace = await readEngineWorkerTrace(page);
      const sent = trace.filter((entry): entry is WorkerTraceRequest => entry.kind === 'request' && entry.op === ENGINE_ACTION_OP && (entry.payload as { action?: { type?: string } })?.action?.type === 'ChooseKeptPermanents');
      expect(sent).toHaveLength(1);
      expect((sent[0].payload as { action: { data: unknown } }).action.data).toEqual({ kept: [2, 1] });
      await expect.poll(async () => (await readEngineWorkerTrace(page)).some(entry => entry.kind === 'response' && entry.workerId === sent[0].workerId && entry.id === sent[0].id && (entry as WorkerTraceResponse).reply?.ok === true)).toBe(true);
      expect(trace.length).toBeGreaterThan(before.length);
      await expect(page.locator('.app')).not.toHaveAttribute('data-waiting', 'KeepExactPermanentsChoice');
      await expect(card(1)).toBeVisible();
      await expect(card(2)).toBeVisible();
      await expect(card(3)).toHaveCount(0);
      await expect(page.locator('.player-bar[data-player-id="0"] [data-zone-pile="graveyard"]')).toHaveAttribute('data-count', '1');
    });
  }
});

test('una elección genuina de sacrificio responde directamente una sola vez', async ({ page }) => {
  const { readFile } = await import('node:fs/promises');
  const fixture = JSON.parse(await readFile('tests/e2e/fixtures/genuine-sacrifice.json', 'utf8'));
  expect(fixture.state.waiting_for.type).toBe('EffectZoneChoice');
  expect(fixture.state.waiting_for.data.cards).toHaveLength(2);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => { localStorage.setItem('mesa:autoPass', 'off'); localStorage.setItem('mesa:handoffMode', 'turn'); });
  await page.route('**/api.scryfall.com/**', r => r.abort());
  await page.route('**/e2e-scenarios/genuine-sacrifice.json', r => r.fulfill({ json: fixture }));
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=genuine-sacrifice');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'EffectZoneChoice', { timeout: 30_000 });
  const [id, other] = fixture.state.waiting_for.data.cards as number[];
  const board = page.locator('section.battlefield[data-side="player"]');
  const card = board.locator(`[data-card-id="${id}"]`);
  // This genuine position has one tapped creature: its whole frame, not just
  // its art, must show Phase's MTGA-style rotation even without card images.
  const tappedId = (fixture.state.waiting_for.data.cards as number[]).find(candidate => fixture.state.objects[String(candidate)].tapped);
  expect(tappedId).toBeDefined();
  await expect.poll(() => board.locator(`[data-card-id="${tappedId}"]`).evaluate(element => {
    const transform = getComputedStyle(element.closest('.host-wrap')!).transform;
    const matrix = new DOMMatrix(transform);
    return Math.round(Math.atan2(matrix.b, matrix.a) * 180 / Math.PI);
  })).toBe(17);
  const positions = await board.evaluate(field => {
    const land = field.querySelector<HTMLElement>('[data-zone="lands"] [data-card-id]')!.getBoundingClientRect();
    const bounds = field.getBoundingClientRect();
    return { landLeft: land.left, fieldLeft: bounds.left, fieldWidth: bounds.width };
  });
  expect(positions.landLeft).toBeLessThan(positions.fieldLeft + positions.fieldWidth / 3);
  await expect(card).toHaveAttribute('data-targetable', 'true');
  const otherCard = board.locator(`[data-card-id="${other}"]`);
  await expect(otherCard).toHaveAttribute('data-targetable', 'true');
  // The tapped slot's margins must be included in the single-row fit. Without
  // them the two choices wrap, placing the second under the HUD on a phone.
  const slots = await board.locator('[data-zone="creatures"] .permanent-slot').evaluateAll(elements => elements.map(element => {
    const rect = element.getBoundingClientRect();
    const face = element.querySelector<HTMLElement>('[data-card-id]')!;
    const box = face.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return { y: rect.y, hit: hit === face || face.contains(hit) };
  }));
  expect(slots).toHaveLength(2);
  expect(Math.abs(slots[0].y - slots[1].y)).toBeLessThan(2);
  expect(slots.every(slot => slot.hit)).toBe(true);
  await expect(page.locator('[data-board-choice] button.primary')).toHaveCount(0);
  await card.click();
  await expect.poll(async () => (await readEngineWorkerTrace(page)).filter(e => e.kind === 'request' && e.op === ENGINE_ACTION_OP && (e.payload as { action?: { type?: string } })?.action?.type === 'SelectCards').length).toBe(1);
  const trace = await readEngineWorkerTrace(page);
  const sent = trace.filter((entry): entry is WorkerTraceRequest => entry.kind === 'request' && entry.op === ENGINE_ACTION_OP && (entry.payload as { action?: { type?: string } })?.action?.type === 'SelectCards');
  expect((sent[0].payload as { actor: number; action: { data: unknown } }).actor).toBe(0);
  expect((sent[0].payload as { action: { data: unknown } }).action.data).toEqual({ cards: [id] });
  await expect.poll(async () => (await readEngineWorkerTrace(page)).some(entry => entry.kind === 'response' && entry.workerId === sent[0].workerId && entry.id === sent[0].id && (entry as WorkerTraceResponse).reply?.ok === true)).toBe(true);
  await expect(page.locator('.app')).not.toHaveAttribute('data-waiting', 'EffectZoneChoice');
  await expect(card).toHaveCount(0);
  await expect(board.locator(`[data-card-id="${other}"]`)).toBeVisible();
  await expect(page.locator('.player-bar[data-player-id="0"] [data-zone-pile="graveyard"]')).toHaveAttribute('data-count', '1');
});


test('lista accesible contextual usa el mismo borrador y no ocupa la mano', async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(() => localStorage.setItem('mesa:autoPass', 'off'));
  // The stock keeper fixture has an empty hand. For this geometry regression
  // only, attach synthetic hand objects to that fixture; it is not evidence of
  // a naturally reached game state.
  const { readFile } = await import('node:fs/promises');
  const fixture = JSON.parse(await readFile('static/e2e-scenarios/obligatory-decision.json', 'utf8'));
  const genuine = JSON.parse(await readFile('tests/e2e/fixtures/genuine-sacrifice.json', 'utf8'));
  fixture.state.players[0].hand = genuine.state.players[0].hand;
  for (const id of fixture.state.players[0].hand) fixture.state.objects[String(id)] = genuine.state.objects[String(id)];
  await page.route('**/e2e-scenarios/obligatory-decision.json', r => r.fulfill({json: fixture}));
  await page.goto('/?e2e-scenario=obligatory-decision');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'KeepExactPermanentsChoice', {timeout: 30000});
  const summary = page.locator('[data-board-choice] details summary');
  // Focus, as a keyboard or assistive-technology user does; it becomes visible.
  await summary.focus();
  await expect(summary).toBeVisible();
  await page.keyboard.press('Enter');
  const candidate = page.locator('[data-board-choice-object="1"]');
  await expect(candidate).toBeVisible();
  await candidate.click();
  await expect(candidate).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('section.battlefield [data-card-id="1"]').first()).toHaveAttribute('aria-pressed', 'true');
  await summary.click();
  await expect(page.locator('[data-board-choice] details')).not.toHaveAttribute('open', '');
  const confirm = page.locator('[data-board-choice] button.primary');
  const hand = page.locator('.bottom-hand-dock [data-card-id]').first();
  const a = await confirm.boundingBox(), b = await hand.boundingBox();
  expect(a && b).toBeTruthy();
  expect(a!.y + a!.height).toBeLessThanOrEqual(b!.y);
});
