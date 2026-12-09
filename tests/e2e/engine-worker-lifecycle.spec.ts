import { expect, test } from '@playwright/test';

// Real Worker, real pinned WASM and a Phase-authored state; only network timing
// is controlled. Both requests are deliberately issued before boot completes.
test('concurrent requests wait for the same boot and observe initialization in order', async ({ page, context }) => {
  test.setTimeout(120_000);
  let manifests = 0;
  await context.route('**/wasm-e2e/manifest.json', async route => {
    if (++manifests === 1) await new Promise(resolve => setTimeout(resolve, 2500));
    await route.continue();
  });
  await page.goto('/ux?e2e-scenario=priority-empty');
  const result = await page.evaluate(async () => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/priority-empty.json').then(r => r.json());
    const client = new EngineClient();
    try {
      const init = client.e2eScenario(fixture);
      const view = client.view(0);
      const [first, second] = await Promise.all([init, view]);
      return { first, second };
    } finally { client.terminate(); }
  });
  expect(result.first.ok).toBe(true);
  expect(result.second.ok).toBe(true);
  expect(manifests).toBe(1);
});

test('a timed-out real action is never replayed; an explicit view reconciles the result', async ({ page }) => {
  const { installEngineWorkerTrace, readEngineWorkerTrace } = await import('./support/engine-worker-trace');
  await installEngineWorkerTrace(page);
  await page.goto('/ux?e2e-scenario=privacy-handoff');
  const report = await page.evaluate(async () => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/privacy-handoff.json').then(r => r.json());
    const client = new EngineClient();
    const original = window.setTimeout;
    try {
      const initial: any = await client.e2eScenario(fixture);
      if (!initial.ok || !initial.derived.pass_submission) throw Error('Missing real pass offer');
      // The existing privacy-handoff E2E scenario delays ACTION in the real
      // worker for 500 ms. Shorten only the client's 30 s deadline, not the engine.
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: any[]) => original(fn, ms === 30_000 ? 40 : ms, ...args)) as typeof setTimeout;
      let settlements = 0;
      const outcome = await client.action(initial.viewer, {type:'PassPriority'}, initial.revision, initial.derived.pass_submission)
        .then(() => { settlements++; return 'resolved'; }, () => { settlements++; return 'timeout'; });
      window.setTimeout = original;
      // VIEW is an explicit reconciliation, not a resend. FIFO keeps it behind
      // the delayed action; the real result can therefore be inspected safely.
      const after: any = await client.view(initial.viewer);
      await new Promise(resolve => original(resolve, 100));
      return {outcome, settlements, initialRevision:initial.revision, afterRevision:after.revision, afterOk:after.ok};
    } finally { window.setTimeout = original; client.terminate(); }
  });
  const trace = await readEngineWorkerTrace(page);
  expect(report).toMatchObject({outcome:'timeout', settlements:1, afterOk:true});
  expect(report.afterRevision).toBe(report.initialRevision + 1);
  expect(trace.filter(e => e.kind === 'request' && e.op === 2)).toHaveLength(1);
});

test('failed real WASM initialization is reported and explicit retry boots a fresh session', async ({ page, context }) => {
  let requests = 0;
  await context.route('**/wasm-e2e/manifest.json', async route => {
    if (++requests === 1) await route.fulfill({status:503, body:'unavailable'});
    else await route.continue();
  });
  await page.goto('/ux?e2e-scenario=priority-empty');
  const report = await page.evaluate(async () => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/priority-empty.json').then(r => r.json());
    const client = new EngineClient();
    try {
      let failures = 0;
      await client.e2eScenario(fixture).catch(() => { failures++; });
      const retry = await client.e2eScenario(fixture);
      return { failures, ok:retry.ok };
    } finally { client.terminate(); }
  });
  expect(report).toEqual({failures:1, ok:true});
  expect(requests).toBe(2);
});

test('a manual timeout pauses automatic work on the old view in a real session', async ({page}) => {
  const { installEngineWorkerTrace, readEngineWorkerTrace } = await import('./support/engine-worker-trace');
  await installEngineWorkerTrace(page);
  await page.goto('/ux?e2e-scenario=privacy-handoff');
  const report = await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const {session} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/privacy-handoff.json').then(r => r.json());
    const original = window.setTimeout;
    try {
      session.setTutorialAutomationActive(true);
      await session.startE2EScenario(fixture);
      for (let i = 0; i < 200 && (!(session as any).preferenceSyncIsCurrent(0) || session.busy); i++)
        await new Promise(resolve => original(resolve, 50));
      if (!(session as any).preferenceSyncIsCurrent(0) || session.busy) throw Error('Preferences did not synchronize');
      const before = session.snapshot!;
      if (!before.auto_pass_recommended) throw Error('Scenario did not recommend a pass');
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: any[]) => original(fn, ms === 30_000 ? 40 : ms, ...args)) as typeof setTimeout;
      session.setTutorialAutomationActive(false);
      const result = await session.dispatch({type:'PassPriority'});
      window.setTimeout = original;
      await new Promise(resolve => original(resolve, 1200));
      return {result:result.kind, revision:before.revision, paused:(session as any).autoPassGate.paused};
    } finally { window.setTimeout = original; session.reset(); }
  });
  const trace = await readEngineWorkerTrace(page);
  const passes = trace.filter(e => e.kind === 'request' && e.op === 2 && (e.payload as any)?.action?.type === 'PassPriority');
  expect(report).toMatchObject({result:'failed',paused:true});
  expect(passes).toHaveLength(1);
});
