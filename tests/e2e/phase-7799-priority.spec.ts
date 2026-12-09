import { expect, test, type Page } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

async function openScenario(page:Page,id:string) {
  await page.setViewportSize({width:1440,height:900});
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
  await expect(page.locator('section[aria-label="Decisión pendiente"]')).toBeVisible();
}
const panel = (page:Page) => page.locator('section[aria-label="Decisión pendiente"]');
async function openMoreOptions(page:Page) {
  const details=panel(page).locator('details[data-decision-tiers]');
  if (!await details.evaluate((el:HTMLDetailsElement)=>el.open)) await details.locator('summary').click();
}
async function waitForPrioritySync(page:Page, mode:string, stops:number) {
  const controls=panel(page).locator('[data-advanced-surface]');
  await expect(controls).toHaveAttribute('data-engine-priority-mode',mode,{timeout:30_000});
  await expect(controls).toHaveAttribute('data-priority-sync','synced',{timeout:30_000});
  await expect(controls).toHaveAttribute('data-engine-stop-count',String(stops),{timeout:30_000});
  await expect(page.locator('.app')).toHaveAttribute('data-busy','false',{timeout:30_000});
}

test('Intro cancela el pase propio publicado por Phase sin enviar otro pase', async ({ page }) => {
  await installEngineWorkerTrace(page);
  await openScenario(page, 'priority-auto-pass');
  const cancel = page.locator('[data-decision-cancel="cancel-auto-pass"]');
  await expect(cancel).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.app')).toHaveAttribute('data-busy','false');
  const before = (await readEngineWorkerTrace(page)).length;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Enter');
  await expect(cancel).toHaveCount(0, {timeout:30_000});
  const actions = (await readEngineWorkerTrace(page)).slice(before).filter((entry): entry is WorkerTraceRequest =>
    entry.kind === 'request' && entry.op === ENGINE_ACTION_OP);
  expect(actions.filter(entry => (entry.payload as {action?:{type?:string}}).action?.type === 'CancelAutoPass')).toHaveLength(1);
  expect(actions.filter(entry => (entry.payload as {action?:{type?:string}}).action?.type === 'SetAutoPass')).toHaveLength(0);
});

test('7799: negativa sintética al pase de turno bloquea botón e Intro, sin negar el pase manual', async ({ page }) => {
  await installEngineWorkerTrace(page);
  await openScenario(page, 'priority-empty');
  await openMoreOptions(page);
  await waitForPrioritySync(page, 'FullControl', 0);
  await page.evaluate(async () => {
    const moduleUrl = '/src/lib/game/session.svelte.ts';
    const {session} = await import(moduleUrl);
    session.snapshot = {...session.snapshot!, derived:{...session.snapshot!.derived, auto_pass_refusal:'ShortenedShortcut'}};
  });
  const passTurn = panel(page).locator('button[data-auto-pass-until="EndOfCurrentTurn"]');
  await expect(passTurn).toBeDisabled();
  await expect(page.locator('[data-decision-primary]')).toBeEnabled();
  const before = (await readEngineWorkerTrace(page)).length;
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('Enter');
  await page.waitForTimeout(200);
  const actions = (await readEngineWorkerTrace(page)).slice(before).filter((entry): entry is WorkerTraceRequest => entry.kind === 'request' && entry.op === ENGINE_ACTION_OP);
  expect(actions.filter(entry => (entry.payload as {action?:{type?:string}}).action?.type === 'SetAutoPass')).toHaveLength(0);
  await page.evaluate(async () => {
    const moduleUrl = '/src/lib/game/session.svelte.ts';
    const {session} = await import(moduleUrl);
    const derived = {...session.snapshot!.derived};
    delete derived.auto_pass_refusal;
    session.snapshot = {...session.snapshot!, derived};
  });
  await expect(passTurn).toBeEnabled();
});
