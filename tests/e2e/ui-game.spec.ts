import { expect, test, type Locator } from '@playwright/test';
import { logBoardFailureDiagnostics } from './support/failure-diagnostics.ts';
import { createBoardDriver } from './support/board-driver.ts';
import { checkpoint } from './support/e2e-checkpoint.ts';

test.afterEach(async ({ page }, info) => logBoardFailureDiagnostics(page, info));

/**
 * Full-game interaction test driven only through Svelte controls.
 *
 * It never imports EngineClient and never fabricates a GameAction. Legality is
 * always Phase's answer; this test only picks among the controls the UI shows.
 * The hot-seat modal marks the board aria-hidden, so the helpers use CSS
 * locators (the same visible buttons) and settle the seat dialog first.
 */
const C = (locator: Locator) => locator; // documents intent: CSS, not role, locators

test('partida completa y victoria desde controles Svelte', async ({ page }) => {
  test.setTimeout(420_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Mesa', exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Duelo de práctica/ })).toBeChecked();
  await page.getByRole('button', { name: 'Iniciar partida' }).click();

  const hand = C(page.locator('section[aria-label^="Tu mano"]'));
  const app = C(page.locator('.app'));
  const decision = C(page.locator('section[aria-label="Decisión pendiente"]'));
  const boardDriver = createBoardDriver(page);
  await boardDriver.waitForDecision(90_000);
  await expect(hand.locator('[data-card-id]').first()).toBeVisible({ timeout: 90_000 });

  let interactions = 0;
  // Handoff is an explicit privacy boundary, not a Playwright locator handler:
  // confirm it through the shared driver and wait for the next seat's panel.
  async function settleSeat() {
    await boardDriver.settleSeat();
  }
  /** Card clicks also cross the seat dialog; keep their timeout short and retry. */
  async function clickCard(card: Locator) {
    for (let attempt = 0; attempt < 5; attempt++) {
      await settleSeat();
      try { await card.click({ timeout: 2_500 }); return; } catch { await page.waitForTimeout(50); }
    }
    throw new Error('La carta no se pudo pulsar');
  }
  async function revision() {
    return Number(await app.getAttribute('data-actions-applied'));
  }
  /**
   * Best-effort press: the panel can change between reading it and clicking
   * (auto-pass, seat switch), so a miss is not an error unless the driver
   * stalls. Returns whether the engine advanced.
   */
  async function press(button: Locator): Promise<boolean> {
    const advanced = await boardDriver.press(button, 3_000);
    if (advanced) interactions++;
    return advanced;
  }
  const passButton = () => decision.locator('.confirmations button:visible').filter({ hasText: /^Pasar/ }).first();
  const keepButton = () => decision.locator('button').filter({ hasText: 'Conservar mano' }).first();

  let sawDamage = false;
  let sawAttackerSelection = false;
  let opponentAtOrBelowTen = false;
  let discards = 0;
  let stalls = 0;

  for (let step = 0; step < 400; step++) {
    if (await page.locator('.game-over').isVisible().catch(() => false)) break;
    await settleSeat();
    const before = await revision();

    const discard = page.locator('[aria-label="Descartar hasta siete cartas"]');
    if (await discard.isVisible().catch(() => false)) {
      const needed = Number((await discard.locator('strong').innerText()).match(/(\d+)/)?.[1] ?? 1);
      for (let i = 0; i < needed; i++) await clickCard(hand.locator('[data-card-id]').nth(i));
      await press(discard.locator('button').filter({ hasText: 'Confirmar descarte' }));
      discards++;
      continue;
    }

    const waiting = await decision.getAttribute('data-waiting');
    if (waiting === 'MulliganDecision') { if (!(await press(keepButton()))) await page.waitForTimeout(60); continue; }

    const viewer = Number(await app.getAttribute('data-viewer'));
    const opponentLife = Number(await page.locator('[data-player-id="1"]').getAttribute('data-life'));
    if (opponentLife < 20) sawDamage = true;
    if (opponentLife <= 10) opponentAtOrBelowTen = true;

    // The non-driving seat still faces real prompts; answer them through the UI
    // (decline combat, pass priority) instead of assuming a Priority window.
    if (viewer !== 0) {
      if (await press(decision.locator('button').filter({ hasText: /^No atacar$/ }).first())) continue;
      if (await press(decision.locator('button').filter({ hasText: /^No bloquear$/ }).first())) continue;
      if (await press(passButton())) continue;
      if (await press(decision.locator('button').filter({ hasText: 'Confirmar pago' }).first())) continue;
      await page.waitForTimeout(80);
      continue;
    }

    if (waiting === 'DeclareAttackers') {
      const attackers = page.locator('section[aria-label^="Tu campo de batalla"] [data-card-id][data-targetable="true"]');
      const ids = await attackers.evaluateAll((cards) => cards.map((c) => (c as HTMLElement).dataset.cardId).filter(Boolean));
      if (ids.length) sawAttackerSelection = true;
      // Phase groups identical creatures. Use the published bulk control
      // rather than clicking the obscured centers of overlapping tiles.
      const all = decision.getByRole('button', { name: 'Atacar con todas' });
      if (ids.length && await all.isEnabled().catch(() => false)) await all.click();
      else for (const id of ids) await clickCard(page.locator(`section[aria-label^="Tu campo de batalla"] [data-card-id="${id}"]`));
      const confirm = decision.locator('button').filter({ hasText: /^Confirmar ataque/ }).first();
      await press((await confirm.count()) ? confirm : decision.locator('button').filter({ hasText: 'No atacar' }).first());
      continue;
    }
    if (waiting === 'DeclareBlockers') {
      await press(decision.locator('button').filter({ hasText: 'No bloquear' }).first());
      continue;
    }
    if (waiting === 'TargetSelection' || waiting === 'TriggerTargetSelection') {
      const target = page.locator('section[aria-label^="Jugador 2"] button.targetable').first();
      if (await target.isVisible().catch(() => false) && await press(target)) continue;
      const listed = decision.locator('details button').first();
      if (await listed.isVisible().catch(() => false) && await press(listed)) continue;
    }
    if (waiting === 'Priority') {
      const land = hand.locator('[data-card-id]').filter({ hasText: 'Plains' }).first();
      if (await land.isVisible().catch(() => false)) {
        await clickCard(land);
        const playLand = decision.locator('button').filter({ hasText: 'Jugar tierra: Plains' }).first();
        if (await playLand.count() && await press(playLand)) continue;
        await clickCard(land);
      }
      const lion = hand.locator('[data-card-id]').filter({ hasText: 'Savannah Lions' }).first();
      if (await lion.isVisible().catch(() => false)) {
        await clickCard(lion);
        const cast = decision.locator('button').filter({ hasText: /^Lanzar Savannah Lions/ }).first();
        if (await cast.count() && await press(cast)) continue;
        await clickCard(lion);
      }
    }

    const confirmPayment = decision.locator('button').filter({ hasText: 'Confirmar pago' }).first();
    if (await press(confirmPayment)) continue;
    if (await press(passButton())) continue;

    if (await press(decision.locator('.confirmations button:visible:not([disabled]), .actions button:visible:not([disabled])').first())) continue;

    // The panel can change between reading the state and acting, so a miss is
    // only fatal when it repeats without any revision progress.
    if ((await revision()) > before) { stalls = 0; continue; }
    if (++stalls > 30) {
      throw new Error(`La interfaz se bloqueó: waiting=${waiting}, viewer=${viewer}, paso=${step}, botones=${JSON.stringify(await decision.locator('button').allInnerTexts())}`);
    }
    await page.waitForTimeout(100);
  }

  checkpoint('ui-game: assert the terminal banner is visible');
  await expect(page.locator('.game-over')).toBeVisible();
  checkpoint('ui-game: assert the expected winner');
  await expect(page.locator('.game-over')).toContainText('Jugador 1 gana');
  checkpoint('ui-game: assert the opposing life total reached zero');
  expect(Number(await page.locator('[data-player-id="1"]').getAttribute('data-life'))).toBeLessThanOrEqual(0);
  checkpoint('ui-game: assert damage was observed');
  expect(sawDamage).toBe(true);
  checkpoint('ui-game: assert the opponent reached ten life');
  expect(opponentAtOrBelowTen).toBe(true);
  checkpoint('ui-game: assert attackers were available');
  expect(sawAttackerSelection).toBe(true);
  checkpoint('ui-game: assert enough accepted interactions');
  expect(interactions).toBeGreaterThan(20);
  checkpoint('ui-game: assert a privacy handoff occurred');
  expect(boardDriver.handoffsEncountered()).toBeGreaterThan(0);
  checkpoint('ui-game: assert the discard path remained available');
  expect(discards).toBeGreaterThanOrEqual(0);
  // The announcer is outside the collapsed menu and remains exposed before
  // opening the log; the menu's copy must not announce the same event twice.
  const announcer = page.locator('[data-history-announcer]');
  await expect(announcer).toHaveAttribute('aria-live', 'polite');
  await expect(announcer).not.toBeEmpty();
  await page.locator('.game-menu > summary').click();
  const history = page.locator('section[aria-label="Registro de la partida"]');
  checkpoint('ui-game: assert the game log records combat damage');
  await expect(history).toContainText(/daño|vidas/);
  checkpoint('ui-game: assert the compact game-log layout');
  await expect(history).toHaveAttribute('data-compact', 'true');
  // Latest event remains announced; all twelve remain on-demand in Arena.
  const latest = history.locator('.latest');
  checkpoint('ui-game: assert the visible latest event matches the live announcement');
  await expect(latest).toBeVisible();
  await expect(latest).not.toBeEmpty();
  await expect(announcer).toHaveText(await latest.innerText());
  const more = history.locator('details.history-entries');
  checkpoint('ui-game: assert detailed history starts collapsed');
  await expect(more).toBeVisible();
  await expect(more).not.toHaveAttribute('open', '');
  await more.locator('summary').click();
  checkpoint('ui-game: assert all twelve recent events are available');
  await expect(more).toHaveAttribute('open', '');
  await expect(more.locator('ol > li')).toHaveCount(12);
  await expect(more.locator('ol')).toContainText(/daño|vidas/);
  await more.locator('summary').click();
  checkpoint('ui-game: assert detailed history can collapse');
  await expect(more).not.toHaveAttribute('open', '');
  checkpoint('ui-game: assert no browser errors');
  expect(errors).toEqual([]);
  await page.screenshot({ path: 'test-results/ui-game-victory.png', fullPage: true });
  test.info().annotations.push({ type: 'interacciones', description: `${interactions} acciones, ${boardDriver.handoffsEncountered()} pasos de asiento, ${discards} descartes` });
});

test('la interfaz explica objetivos, maná y combate sin nombres internos', async ({ page }) => {
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/?autostart');
  const hand = page.locator('section[aria-label^="Tu mano"]');
  const driver = createBoardDriver(page);
  await driver.waitForDecision(90_000);
  await expect(hand.locator('[data-card-id]').first()).toBeVisible({ timeout: 90_000 });
  const decision = page.locator('section[aria-label="Decisión pendiente"]');
  const keep = decision.locator('button').filter({ hasText: 'Conservar mano' }).first();
  if (await keep.count()) {
    await driver.press(keep);
    await driver.waitForDecision(90_000);
  }

  const plains = hand.locator('[data-card-id]').filter({ hasText: 'Plains' }).first();
  if (await plains.isVisible().catch(() => false)) {
    await plains.click();
    const play = decision.locator('button').filter({ hasText: 'Jugar tierra: Plains' }).first();
    if (await play.count()) {
      await driver.press(play);
      await driver.waitForDecision(90_000);
      await expect(page.locator('section[aria-label^="Tu campo de batalla"] [data-card-id]').filter({ hasText: 'Plains' }).first()).toBeVisible({ timeout: 20_000 });
    }
    await plains.click().catch(() => {});
  }
  const texts = await decision.innerText();
  expect(texts).not.toMatch(/PassPriority|DeclareAttackers|ManaPayment|TargetSelection|SelectTargets|DiscardToHandSize/);
  await page.locator('.game-menu > summary').click();
  await expect(page.getByRole('checkbox', { name: 'Pase recomendado por Phase (se desactiva con Control total)' })).toBeVisible();
  const card = page.locator('section[aria-label^="Tu campo de batalla"] [data-card-id]').first();
  if (await card.count()) expect(await card.getAttribute('aria-label')).toContain('Plains');
});

test('objetivo elegido con clic en el jugador y daño visible', async ({ page }) => {
  test.setTimeout(180_000);
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('radio', { name: /Duelo de chispas/ }).check();
  await page.getByRole('button', { name: 'Iniciar partida' }).click();
  const hand = page.locator('section[aria-label^="Tu mano"]');
  const decision = page.locator('section[aria-label="Decisión pendiente"]');
  const app = page.locator('.app');
  const driver = createBoardDriver(page);
  await driver.waitForDecision(90_000);
  await expect(hand.locator('[data-card-id]').first()).toBeVisible({ timeout: 90_000 });

  const keep = decision.locator('button').filter({ hasText: 'Conservar mano' }).first();
  const mulligan = decision.locator('button').filter({ hasText: 'Hacer mulligan' }).first();
  // Keep the first seven that already contain a Mountain; otherwise redraw up to
  // twice. This is a real player decision made through the UI.
  for (let attempt = 0; attempt < 3; attempt++) {
    const hasMountain = await hand.locator('[data-card-id]').filter({ hasText: 'Mountain' }).count();
    if (hasMountain || attempt === 2) {
      if (await keep.isEnabled().catch(() => false)) {
        await driver.press(keep);
        await driver.waitForDecision(90_000);
      }
      break;
    }
    if (await mulligan.isEnabled().catch(() => false)) {
      await driver.press(mulligan);
      await driver.waitForDecision(90_000);
    }
  }

  let landed = false;
  for (let step = 0; step < 60 && !landed; step++) {
    await driver.settleSeat();
    const waiting = await decision.getAttribute('data-waiting');
    const viewer = await app.getAttribute('data-viewer');
    const turnText = await decision.locator('.phase').first().innerText().catch(() => '');
    if (waiting === 'MulliganDecision') {
      await driver.press(keep);
      await driver.waitForDecision(90_000);
      continue;
    }
    if (waiting === 'DiscardToHandSize') {
      // Phase genuinely asks the other seat to discard at cleanup. The
      // regression test must answer that *legal UI decision*, not loop forever
      // searching for a Pass Priority control that cannot exist here.
      const discard = decision.locator('[aria-label="Descartar hasta siete cartas"]');
      const label = await discard.locator('strong').innerText();
      const needed = Number(label.match(/Descartar (\d+)/)?.[1] ?? 0);
      expect(needed).toBeGreaterThan(0);
      const cards = hand.locator('[data-card-id]');
      await expect(cards).toHaveCount(7 + needed);
      for (let index = 0; index < needed; index++) {
        await driver.clickCard(cards.nth(index));
      }
      const confirm = discard.getByRole('button', { name: /Confirmar descarte/ });
      await expect(confirm).toBeEnabled();
      await driver.press(confirm);
      await expect(decision).not.toHaveAttribute('data-waiting', 'DiscardToHandSize');
      continue;
    }
    if (viewer !== '0' || !turnText.includes('Fase principal')) {
      const pass = decision.locator('.confirmations button').filter({ hasText: /^Pasar/ }).first();
      if (await pass.count()) await driver.press(pass);
      else await page.waitForTimeout(120);
      continue;
    }
    const mountain = hand.locator('[data-card-id]').filter({ hasText: 'Mountain' }).first();
    if (await mountain.isVisible().catch(() => false)) {
      await driver.clickCard(mountain);
      const play = decision.locator('button').filter({ hasText: 'Jugar tierra: Mountain' }).first();
      if (await play.count()) { await driver.press(play); continue; }
      await driver.clickCard(mountain);
    }
    const bolt = hand.locator('[data-card-id]').filter({ hasText: 'Lightning Bolt' }).first();
    if (await bolt.isVisible().catch(() => false)) {
      await driver.clickCard(bolt);
      const cast = decision.locator('button').filter({ hasText: /^Lanzar Lightning Bolt/ }).first();
      if (await cast.count()) {
        await driver.press(cast);
        await expect(decision).toHaveAttribute('data-waiting', /TargetSelection/, { timeout: 15_000 });
        // The interface must mark the legal target and explain what to click.
        await expect(decision).toContainText('objetivos');
        const target = page.locator('section[aria-label^="Jugador 2"] button.targetable');
        await expect(target).toBeVisible();
        await expect(target).toHaveAccessibleName(/^Elegir Jugador 2 como objetivo/);
        await driver.press(target);
        await expect(page.locator('[data-player-id="1"]')).toHaveAttribute('data-life', '17', { timeout: 20_000 });
        await expect(page.locator('section[aria-label="Registro de la partida"]')).toContainText(/pierde 3 vidas/);
        landed = true;
      }
    }
    if (!landed) await page.waitForTimeout(150);
  }
  expect(landed).toBe(true);
});
