import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Real candidate WASM and an engine-generated response window. Normal 7799 CI
// does not register these tests; the disposable candidate job opts in.
if (process.env.MESA_EXPECTED_PHASE === '001873be20c735bc84321999b35ae14bf25cf18e') {
  for (const input of ['button', 'keyboard'] as const) test(`001873: Fewer stops ${input} retiene respuesta y permite cancelar`, async ({page}) => {
    await installEngineWorkerTrace(page);
    await page.addInitScript(() => {
      localStorage.setItem('mesa:priorityPreferences', JSON.stringify({0:{mode:'SkipLowUseWindows',stops:{}}}));
      localStorage.setItem('mesa:handoffMode', 'turn');
    });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-counter-spell');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', {timeout:90000});
    await expect(page.locator('.app')).toHaveAttribute('data-priority-sync-pending', 'false', {timeout:90000});
    const details = page.locator('details[data-decision-tiers]');
    await details.locator('summary').click();
    const controls = page.locator('[data-advanced-surface]');
    await expect(controls).toHaveAttribute('data-engine-priority-mode', 'SkipLowUseWindows');
    await expect(controls).toHaveAttribute('data-priority-sync', 'synced');
    const oldTrace = await readEngineWorkerTrace(page);
    const offered = [...oldTrace].reverse().find((entry): entry is WorkerTraceResponse =>
      entry.kind === 'response' && !!entry.reply?.pass_turn_submission);
    expect(offered?.reply?.pass_turn_submission).toBeTruthy();
    if (input === 'button') await page.locator('[data-auto-pass-until="EndOfCurrentTurn"]').click();
    else {
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
      await page.keyboard.press('Enter');
    }
    const cancel = page.locator('[data-decision-cancel="cancel-auto-pass"]');
    await expect(cancel).toBeVisible({timeout:30000});
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
    const trace = (await readEngineWorkerTrace(page)).slice(oldTrace.length);
    const sends = trace.filter((entry): entry is WorkerTraceRequest => entry.kind === 'request'
      && entry.op === ENGINE_ACTION_OP && (entry.payload as any)?.action?.type === 'SetAutoPass');
    expect(sends).toHaveLength(1);
    const payload = sends[0].payload as any;
    expect(payload.pass_turn_submission).toEqual(offered?.reply?.pass_turn_submission);
    expect(payload.pass_submission).toBeUndefined();
    const result = trace.find((entry): entry is WorkerTraceResponse => entry.kind === 'response'
      && entry.id === sends[0].id && entry.workerId === sends[0].workerId);
    expect(result?.reply?.ok).toBe(true);
    expect(result?.reply?.pass_turn_response_to).toBe(3);
    expect(result?.reply?.pass_turn_cancel_seats).toEqual([0]);
    await cancel.click();
    await expect(cancel).toHaveCount(0);
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority');
    const card = page.locator('section[aria-label="Tu mano · Jugador 1"] [data-card-id="1"]').first();
    await expect(card).toBeVisible();
    // Actually launch the response after cancellation, not merely inspect it.
    await expect(page.locator('.app')).toHaveAttribute('data-viewer', '0');
    await card.click();
    const cast = page.locator('section[aria-label="Decisión pendiente"] button').filter({hasText:'Lanzar Counterspell'}).first();
    await expect(cast).toBeVisible();
    await cast.click();
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'TargetSelection', {timeout:30000});
    await expect(page.locator('[data-target-choice]').filter({hasText:'Lightning Bolt'}).first()).toBeVisible();
  });
}

if (process.env.MESA_EXPECTED_PHASE === '001873be20c735bc84321999b35ae14bf25cf18e') {
  for (const mode of ['Standard', 'FullControl'] as const) test(`001873: ${mode} envía solicitud directa sin oferta ligada`, async ({page}) => {
    await installEngineWorkerTrace(page);
    await page.addInitScript(() => {
      localStorage.setItem('mesa:priorityPreferences', JSON.stringify({0:{mode:'Standard',stops:{}}}));
      localStorage.setItem('mesa:handoffMode', 'turn');
    });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.goto('/?e2e-scenario=target-counter-spell');
    await expect(page.locator('.app')).toHaveAttribute('data-waiting', 'Priority', {timeout:90000});
    await page.locator('details[data-decision-tiers] summary').click();
    const controls = page.locator('[data-advanced-surface]');
    await expect(controls).toHaveAttribute('data-priority-sync', 'synced', {timeout:90000});
    if (mode === 'FullControl') {
      await controls.locator('button[data-priority-mode="FullControl"]').click();
      await expect(controls).toHaveAttribute('data-engine-priority-mode', 'FullControl');
      await expect(controls).toHaveAttribute('data-priority-sync', 'synced');
    }
    const before = await readEngineWorkerTrace(page);
    await controls.locator('[data-auto-pass-until="EndOfCurrentTurn"]').click();
    await expect.poll(async () => {
      const entries = (await readEngineWorkerTrace(page)).slice(before.length);
      const request = entries.find((entry): entry is WorkerTraceRequest => entry.kind === 'request'
        && entry.op === ENGINE_ACTION_OP && (entry.payload as any)?.action?.type === 'SetAutoPass');
      return entries.some(entry => entry.kind === 'response' && entry.workerId === request?.workerId && entry.id === request?.id);
    }, {timeout:30000}).toBe(true);
    const trace = (await readEngineWorkerTrace(page)).slice(before.length);
    const sends = trace.filter((entry): entry is WorkerTraceRequest => entry.kind === 'request'
      && entry.op === ENGINE_ACTION_OP && (entry.payload as any)?.action?.type === 'SetAutoPass');
    expect(sends).toHaveLength(1);
    expect((sends[0].payload as any).pass_turn_submission).toBeUndefined();
    expect((sends[0].payload as any).action.data.mode).toEqual({type:'UntilTurnBoundary',until:'EndOfCurrentTurn'});
    const result = trace.find((entry): entry is WorkerTraceResponse => entry.kind === 'response'
      && entry.id === sends[0].id && entry.workerId === sends[0].workerId);
    expect(result?.reply?.ok).toBe(true);
  });
}
