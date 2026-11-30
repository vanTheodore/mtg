import { expect, test } from '@playwright/test';
import { ENGINE_ACTION_OP, installEngineWorkerTrace, readEngineWorkerTrace } from './support/engine-worker-trace';

// UP-137.1 · CR 508.7 through the real stack: the fixture `reselect-attack-target`
// is a state Phase itself produced (Misleading Signpost cast during declare
// attackers, resolved to the engine-published EntryAttackTargetChoice with
// purpose=Reselect). No DTO is simulated: the window, the legal destinations
// and the confirmation all come from the real WASM engine.
test('UP-137.1: CR 508.7 — el cliente reselectiona el objetivo del atacante y Phase lo confirma', async ({ page }) => {
  await installEngineWorkerTrace(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto('/?e2e-scenario=reselect-attack-target');

  // The engine published the reselection window: Mesa identifies it as a
  // reselection (not an entry), with the CR 508.7 contextual text.
  const prompt = page.locator('[data-entry-attack]');
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('Reelige a quién ataca');
  await expect(prompt).toContainText('CR 508.7');

  // Phase published both legal destinations: the defending player and Jace.
  const targets = prompt.locator('[data-entry-attack-target]');
  await expect(targets).toHaveCount(2);
  await expect(prompt).toContainText('Jugador 2');
  await expect(prompt).toContainText('Jace Beleren');

  // Select the planeswalker through the interface.
  const jaceButton = prompt.locator('[data-entry-attack-target^="Planeswalker:"]');
  await expect(jaceButton).toHaveCount(1);
  const jaceId = Number((await jaceButton.getAttribute('data-entry-attack-target'))?.split(':')[1]);
  await jaceButton.click();

  // The window closes: the engine answered and the game continues.
  await expect(prompt).toHaveCount(0);

  // Exactly one dispatch to the engine, carrying the planeswalker destination,
  // answered ok with the game back at a Priority window (Phase confirmed the
  // reselection and the attacker stays attacking).
  const trace = await readEngineWorkerTrace(page);
  const answers = trace.filter((entry) => {
    if (entry.kind !== 'request' || entry.op !== ENGINE_ACTION_OP) return false;
    const { actor, action } = entry.payload as {
      actor: number;
      action?: { type: string; data?: { target?: { type: string; data: number } } };
    };
    return (
      actor === 0 &&
      action?.type === 'ChooseEntryAttackTarget' &&
      action.data?.target?.type === 'Planeswalker' &&
      action.data?.target?.data === jaceId
    );
  });
  expect(answers).toHaveLength(1);
  const reply = trace.find(
    (e) => e.kind === 'response' && e.workerId === answers[0].workerId && e.id === answers[0].id
  );
  expect(reply).toMatchObject({ reply: { ok: true, waiting: 'Priority' } });

  // Phase's own combat state confirms the reselection: the single attacker
  // now attacks Jace, and the defending player follows (CR 508.5 + 508.7a).
  // This reads the public DTO (state.combat.attackers), not a local
  // projection: no combat rules are re-implemented in Mesa.
  const attackers = (reply as { reply?: { attackers?: unknown } }).reply?.attackers;
  expect(attackers).toHaveLength(1);
  // toMatchObject: Phase also serializes band_id (null outside bands); the
  // assertion pins the reselected target, not the whole struct shape.
  expect(attackers).toMatchObject([
    {
      defending_player: 1,
      attack_target: { type: 'Planeswalker', data: jaceId },
      blocked: false
    }
  ]);
});
