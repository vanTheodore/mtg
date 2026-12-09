import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest, type WorkerTraceResponse } from './support/engine-worker-trace';

// Synthetic turn-control setup on a real Phase-generated target fixture. The
// decisions and cancellation below are real engine actions, but the control
// effect itself was not played; this is not a genuine control-effect campaign.
if (process.env.MESA_EXPECTED_PHASE === '001873be20c735bc84321999b35ae14bf25cf18e') test('001873: el controlador puede cancelar su pase delegado sin exponer el registro privado', async ({page}) => {
  await installEngineWorkerTrace(page);
  await page.addInitScript(() => {
    localStorage.setItem('mesa:priorityPreferences', JSON.stringify({0:{mode:'SkipLowUseWindows',stops:{}}}));
  });
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.route('**/e2e-scenarios/target-counter-spell.json', async route => {
    const fixture = await (await route.fetch()).json();
    const state = fixture.state;
    state.active_player = 1;
    state.priority_player = 0;
    state.waiting_for.data.player = 1;
    state.turn_decision_controller = 0;
    state.players[1].hand = state.players[0].hand;
    state.players[0].hand = [];
    state.players[1].mana_pool = state.players[0].mana_pool;
    state.players[0].mana_pool = {mana:[]};
    state.objects['1'].owner = 1;
    state.objects['1'].controller = 1;
    // The opponent's two spells offer a response window after the shortcut.
    for (const entry of state.stack) {
      entry.controller = 0;
      entry.kind.data.ability.controller = 0;
      entry.kind.data.ability.context.cast_controller = 0;
      entry.kind.data.ability.cast_occurrence.caster = 0;
      state.objects[String(entry.id)].owner = 0;
      state.objects[String(entry.id)].controller = 0;
    }
    await route.fulfill({json:fixture});
  });
  await page.goto('/?e2e-scenario=target-counter-spell');
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-waiting', 'Priority', {timeout:90000});
  await expect(app).toHaveAttribute('data-viewer', '0');
  await expect(app).toHaveAttribute('data-priority-sync-pending', 'false', {timeout:90000});
  const before = await readEngineWorkerTrace(page);
  const offered = [...before].reverse().find((entry): entry is WorkerTraceResponse =>
    entry.kind === 'response' && !!entry.reply?.pass_turn_submission);
  expect(offered?.reply?.pass_turn_submission).toBeTruthy();
  await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur(); });
  await page.keyboard.press('Enter');
  const cancel = page.locator('[data-decision-cancel="cancel-auto-pass"]');
  await expect(cancel).toBeVisible({timeout:30000});
  const trace = (await readEngineWorkerTrace(page)).slice(before.length);
  const request = trace.find((entry): entry is WorkerTraceRequest => entry.kind === 'request'
    && entry.op === ENGINE_ACTION_OP && (entry.payload as any)?.action?.type === 'SetAutoPass');
  expect((request?.payload as any)?.pass_turn_submission).toEqual(offered?.reply?.pass_turn_submission);
  const result = trace.find((entry): entry is WorkerTraceResponse => entry.kind === 'response'
    && entry.id === request?.id && entry.workerId === request?.workerId);
  expect(result?.reply?.ok).toBe(true);
  expect(result?.reply?.pass_turn_cancel_seats).toEqual([1]);
  expect(result?.reply?.private_pass_turn_shortcuts_present).toBe(false);
  expect(result?.reply?.visible_auto_pass_seats ?? []).not.toContain('1');
  await cancel.click();
  await expect(cancel).toHaveCount(0);
  const all = await readEngineWorkerTrace(page);
  const cancellation = all.find((entry): entry is WorkerTraceRequest => entry.kind === 'request'
    && entry.op === ENGINE_ACTION_OP && (entry.payload as any)?.action?.type === 'CancelAutoPass');
  expect((cancellation?.payload as any)?.actor).toBe(0);
  const cancelled = all.find((entry): entry is WorkerTraceResponse => entry.kind === 'response'
    && entry.id === cancellation?.id && entry.workerId === cancellation?.workerId);
  expect(cancelled?.reply?.ok).toBe(true);
  expect(cancelled?.reply?.pass_turn_cancel_seats ?? []).toEqual([]);
});
