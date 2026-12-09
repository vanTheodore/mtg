import { expect, test } from '@playwright/test';

// Requires the candidate bridge and Phase-authored scenario, not the 7799
// product artifact. The workflow explicitly supplies and verifies the pin.
if (process.env.MESA_EXPECTED_PHASE === '001873be20c735bc84321999b35ae14bf25cf18e') test('001873: el bridge admite solo la oferta vigente de pasar turno del actor', async ({page}) => {
  const expectedPhase = process.env.MESA_EXPECTED_PHASE;
  await page.goto('/?e2e-scenario=target-counter-spell');
  const report = await page.evaluate(async expected => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const manifest = await fetch('/wasm-e2e/manifest.json', {cache:'no-store'}).then(r => r.json());
    if (manifest.inputs?.phasePinCommit !== expected) throw Error('Not the candidate WASM');
    const response = await fetch('/e2e-scenarios/target-counter-spell.json');
    if (!response.ok) throw Error('Missing candidate scenario');
    const fixture = await response.json();
    const client = new EngineClient();
    try {
      const before: any = await client.e2eScenario(fixture);
      if (!before.ok || before.viewer !== 0 || before.state.waiting_for.type !== 'Priority') throw Error('Unexpected initial state');
      const offer = before.derived?.pass_turn_submission;
      const pass = before.derived?.pass_submission;
      if (!offer || !pass || !before.legal.by_object['1']?.some((a: any) => a.type === 'CastSpell')) throw Error('Missing engine offers');
      const action = {type:'SetAutoPass', data:{mode:{type:'UntilTurnBoundary', until:'EndOfCurrentTurn'}}};
      const forged = structuredClone(offer);
      forged.response.data.choiceId += '.forged';
      const badChoice = await client.action(0, action, before.revision, undefined, forged);
      const badActor = await client.action(1, action, before.revision, undefined, offer);
      const badAction = await client.action(0, {type:'PassPriority'}, before.revision, undefined, offer);
      const mixed = await client.action(0, action, before.revision, pass, offer);
      const after: any = await client.action(0, action, before.revision, undefined, offer);
      if (!after.ok) throw Error(`Valid offer refused: ${JSON.stringify(after)}`);
      const replay = await client.action(0, action, after.revision, undefined, offer);
      const cancelled: any = await client.action(0, {type:'CancelAutoPass'}, after.revision);
      if (!cancelled.ok) throw Error(`Cancellation refused: ${JSON.stringify(cancelled)}`);
      return {
        badChoice, badActor, badAction, mixed, replay,
        initial:{revision:before.revision, priority:before.state.priority_player, stack:before.state.stack.map((e:any)=>e.id)},
        result:{revision:after.revision, priority:after.state.priority_player, waiting:after.state.waiting_for.type,
          stack:after.state.stack.map((e:any)=>e.id), auto:after.state.auto_pass?.['0'],
          interaction:after.viewer_interaction,
          hasPrivateShortcuts:Object.hasOwn(after.state, 'pass_turn_shortcuts')},
        cancelled:{auto:cancelled.state.auto_pass?.['0'] ?? null, interaction:cancelled.viewer_interaction}
      };
    } finally {client.terminate();}
  }, expectedPhase);
  for (const result of [report.badChoice, report.badActor, report.badAction, report.mixed, report.replay]) {
    expect(result.ok).toBe(false);
  }
  expect(report.initial.priority).toBe(0);
  expect(report.result.priority).toBe(0); // Counterspell is a live response, not silently passed.
  expect(report.result.waiting).toBe('Priority');
  expect(report.result.stack).toEqual(report.initial.stack);
  expect(report.result.revision).toBe(report.initial.revision + 1);
  expect(report.result.auto).toMatchObject({type:'UntilTurnBoundary', until:'EndOfCurrentTurn'});
  expect(report.result.interaction).toMatchObject({canSubmit:true, authorizedSubmitters:[0],
    autoPassRecommended:false, passTurnResponseTo:3, passTurnCancelSeats:[0]});
  expect(report.result.hasPrivateShortcuts).toBe(false);
  expect(report.cancelled.auto).toBeNull();
  expect(report.cancelled.interaction.passTurnCancelSeats ?? []).toEqual([]);
});
