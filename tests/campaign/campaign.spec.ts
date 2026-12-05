import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createBoardDriver } from '../e2e/support/board-driver';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace } from '../e2e/support/engine-worker-trace';

// The browser chooses only visible controls. The worker wire is observed after
// the fact as an oracle and audit log; no engine action is sent by the driver.
const scenarios = [
  { name: 'practice-42', mode: 'Duelo de práctica', seed: 42, block: false },
  { name: 'practice-19', mode: 'Duelo de práctica', seed: 19, block: true },
  { name: 'sparks-7', mode: 'Duelo de chispas', seed: 7, block: false },
];
const selected = process.env.MESA_CAMPAIGN;
for (const scenario of scenarios.filter(s => !selected || selected.split(',').includes(s.name))) {
  test(`campaña ${scenario.name} hasta GameOver`, async ({ page }) => {
    const out = resolve(process.env.MESA_CAMPAIGN_OUTPUT ?? 'test-results/campaign-evidence', scenario.name);
    await mkdir(out, { recursive: true });
    const clicks: unknown[] = [], steps: unknown[] = [], errors: string[] = [];
    const save = async (status: string, error?: string) => {
      const trace = await readEngineWorkerTrace(page).catch(() => []);
      const relevantIds = new Set(trace.filter(e => e.kind === 'request' && e.op === ENGINE_ACTION_OP).map(e => e.id));
      await writeFile(`${out}/campaign.json`, JSON.stringify({ scenario, status, error, steps, clicks, errors,
        workerActions: trace.filter(e => relevantIds.has(e.id)),
        workerReplies: trace.filter(e => e.kind === 'response'),
        terminal: await page.evaluate(() => (window as any).__campaignTerminal ?? null).catch(() => null) }, null, 2));
    };
    page.on('pageerror', e => errors.push(e.message));
    await installEngineWorkerTrace(page);
    await page.addInitScript(() => {
      const Original = window.Worker;
      window.Worker = class extends Original {
        constructor(url: string | URL, options?: WorkerOptions) {
          super(url, options);
          this.addEventListener('message', e => {
            const r = e.data?.reply;
            if (r?.state) (window as any).__campaignTurn = r.state.turn_number;
            if (r?.state?.waiting_for?.type === 'GameOver') (window as any).__campaignTerminal = { waiting: r.state.waiting_for, players: r.state.players, revision: r.revision, actions_applied: r.actions_applied, turn: r.state.turn_number, phase: r.state.phase };
          });
        }
      };
      document.addEventListener('click', event => {
        const el = (event.target as Element | null)?.closest('button, [data-card-id], label');
        if (el) (window as any).__campaignClicks?.push({ text: (el.textContent ?? '').trim().slice(0, 120), aria: el.getAttribute('aria-label'), card: el.getAttribute('data-card-id'), trusted: event.isTrusted, waiting: document.querySelector('.app')?.getAttribute('data-waiting'), revision: document.querySelector('.app')?.getAttribute('data-revision') });
      }, true);
      (window as any).__campaignClicks = [];
    });
    await page.route('**/api.scryfall.com/**', route => route.abort());
    await page.setViewportSize({ width: 1440, height: 900 });
    const driver = createBoardDriver(page);
    try {
      await page.goto('/');
      await page.getByRole('radio', { name: new RegExp(scenario.mode) }).check();
      await page.getByLabel('Semilla determinista').fill(String(scenario.seed));
      await page.getByRole('button', { name: 'Iniciar partida' }).click();
      await driver.waitForDecision(120_000);
      await page.screenshot({ path: `${out}/initial.jpg`, type: 'jpeg', quality: 82 });
      let stalled = 0, lastTurn = -1;
      for (let step = 0; step < 1200; step++) {
        if (await driver.settleSeat() === 'game-over') break;
        const before = await driver.revision();
        const waiting = await driver.waiting();
        const viewer = await driver.viewer();
        const revision = Number(await driver.app.getAttribute('data-revision'));
        const turn = await page.evaluate(() => (window as any).__campaignTurn ?? null);
        const turnText = turn === null ? null : String(turn);
        if (turn > 0 && turn % 5 === 0 && turn !== lastTurn) {
          lastTurn = turn;
          await page.screenshot({ path: `${out}/turn-${turn}.jpg`, type: 'jpeg', quality: 82 });
        }
        let action = 'none', success = false;
        if (waiting === 'DeclareAttackers') { action = 'attack-all'; success = await driver.declareAttackers(); }
        else if (waiting === 'DeclareBlockers' && scenario.block) { action = 'block-one'; success = await driver.declareBlocker(); }
        else if (waiting === 'Priority') { action = 'play-first-legal-card'; success = await driver.playPlayableCard(); }
        else if (waiting === 'TargetSelection' || waiting === 'TriggerTargetSelection') {
          action = 'target-opponent';
          success = await driver.press(page.locator(`section[aria-label="Jugador ${viewer === 0 ? 2 : 1}"] [data-player-target-button="true"]`).first());
        }
        if (!success) { action += ' / answer-prompt'; success = await driver.answerAnyPrompt(); }
        const after = await driver.revision();
        steps.push({ step, waiting, viewer, revision, turn: turnText, before, after, action, success });
        if (step % 20 === 0) console.log(`${scenario.name} step=${step} turn=${turnText} waiting=${waiting} viewer=${viewer} actions=${after} ${action} ${success}`);
        if (after > before || success) stalled = 0; else stalled++;
        if (stalled >= 8) throw new Error(`Controlador sin progreso: ${JSON.stringify(steps.slice(-3))}; botones=${JSON.stringify(await driver.decision.locator('button:visible').allInnerTexts())}`);
      }
      await expect(page.locator('.game-over'), 'no se alcanzó un resultado terminal').toBeVisible({ timeout: 15_000 });
      await expect(page.locator('.game-over').getByRole('button', { name: 'Revancha' })).toBeVisible();
      await expect(driver.decision, 'GameOver no es una decisión pendiente').toHaveCount(0);
      await page.screenshot({ path: `${out}/terminal.jpg`, type: 'jpeg', quality: 82 });
      clicks.push(...await page.evaluate(() => (window as any).__campaignClicks));
      await save('terminal');
      const terminal = await page.evaluate(() => (window as any).__campaignTerminal ?? null);
      expect(terminal?.waiting?.type, 'el motor confirma GameOver').toBe('GameOver');
      const winner = terminal?.waiting?.data?.winner;
      if (typeof winner === 'number') await expect(page.locator('.game-over')).toContainText(`Jugador ${winner + 1} gana`);
      const trace = await readEngineWorkerTrace(page);
      const actions = trace.filter(e => e.kind === 'request' && e.op === ENGINE_ACTION_OP)
        .map(e => (e as { payload?: { action?: { type?: string; data?: { assignments?: unknown[] } } } }).payload?.action)
        .filter(a => a !== undefined);
      expect(actions.some(a => a.type === 'PlayLand')).toBe(true);
      expect(actions.some(a => a.type === 'CastSpell')).toBe(true);
      if (scenario.mode === 'Duelo de práctica') expect(actions.some(a => a.type === 'DeclareAttackers')).toBe(true);
      if (scenario.block) expect(actions.some(a => a.type === 'DeclareBlockers' && (a.data?.assignments?.length ?? 0) > 0)).toBe(true);
      if (scenario.mode === 'Duelo de chispas') expect(actions.some(a => a.type === 'ChooseTarget')).toBe(true);
      expect(errors).toEqual([]);
    } catch (e) {
      await page.screenshot({ path: `${out}/failure.jpg`, type: 'jpeg', quality: 82 }).catch(() => {});
      clicks.push(...await page.evaluate(() => (window as any).__campaignClicks ?? []).catch(() => []));
      await save('failed', String(e));
      throw e;
    }
  });
}
