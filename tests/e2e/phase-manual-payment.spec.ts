import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace, type WorkerTraceRequest } from './support/engine-worker-trace';

test('el atajo de pago manual no cambia el ajuste de la partida y envía el lanzamiento ofrecido', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=manual-payment');
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
  const toggle = page.getByRole('button',{name:'Manual',exact:true});
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await page.getByRole('button',{name:/ver toda la mano/}).click();
  const drawer = page.locator('dialog.hand-drawer[open]');
  await drawer.getByRole('button',{name:'Lanzar Lightning Bolt con maná manual'}).first().click();
  await expect(app).toHaveAttribute('data-waiting','TargetSelection');
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  const casts = (await readEngineWorkerTrace(page)).filter((entry): entry is WorkerTraceRequest =>
    entry.kind === 'request' && entry.op === ENGINE_ACTION_OP && (entry.payload as {action?:{type?:string}})?.action?.type === 'CastSpell');
  expect(casts).toHaveLength(1);
  expect((casts[0].payload as {action:{data:{payment_mode:unknown}}}).action.data.payment_mode).toEqual({type:'Manual'});
  await page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]').click();
  await expect(app).toHaveAttribute('data-waiting','ManaPayment');
});

// Genuine engine fixture, followed by actions against the real WASM. This is
// not a naturally reached twin-game state; it exercises the full mobile path.
test('Manual de Phase actúa sobre el lanzamiento desde el drawer y paga en el motor', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.addInitScript(() => {localStorage.setItem('mesa:autoPass','off');localStorage.setItem('mesa:handoffMode','turn');});
  await page.route('**/api.scryfall.com/**', route => route.abort());
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=manual-payment');
  const app = page.locator('.app');
  await expect(app).toHaveAttribute('data-waiting','Priority',{timeout:30_000});
  const toggle = page.getByRole('button',{name:'Manual',exact:true});
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:/ver toda la mano/}).click();
  const drawer = page.locator('dialog.hand-drawer[open]');
  await drawer.locator('[data-card-id]').filter({hasText:'Lightning Bolt'}).click();
  await expect(drawer).not.toBeVisible();
  await expect(app).toHaveAttribute('data-waiting','TargetSelection');
  const casts = (await readEngineWorkerTrace(page)).filter((entry): entry is WorkerTraceRequest =>
    entry.kind === 'request' && entry.op === ENGINE_ACTION_OP && (entry.payload as {action?:{type?:string}})?.action?.type === 'CastSpell');
  expect(casts).toHaveLength(1);
  expect((casts[0].payload as {action:{data:{payment_mode:unknown}}}).action.data.payment_mode).toEqual({type:'Manual'});
  await page.locator('section[aria-label="Jugador 2"] [data-player-target-button="true"]').click();
  await expect(app).toHaveAttribute('data-waiting','ManaPayment');
  const showBoard = page.getByRole('button',{name:/Ver mesa/});
  if (await showBoard.isVisible()) await showBoard.click();
  const land = page.locator('section.battlefield[data-side="player"] [data-card-id]').filter({hasText:'Mountain'}).first();
  await land.click();
  await expect(land).toHaveClass(/tapped/);
  await page.locator('section[aria-label="Decisión pendiente"]').getByRole('button',{name:'Confirmar pago'}).click();
  await expect(app).toHaveAttribute('data-waiting','Priority');
  await expect(page.locator('.floating-alert.error')).toHaveCount(0);
});
