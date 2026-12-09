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
      const paused = (session as any).autoPassGate.paused;
      const blocked = await session.dispatch({type:'PassPriority'});
      await session.reconcileUncertainAction();
      await new Promise(resolve => original(resolve, 200));
      return {result:result.kind, revision:before.revision, paused, blocked:blocked.kind,
        recoveredRevision:session.snapshot?.revision, recoveredViewer:session.snapshot?.viewer,
        uncertain:session.transportUncertain, stillPaused:(session as any).autoPassGate.paused};
    } finally { window.setTimeout = original; session.reset(); }
  });
  const trace = await readEngineWorkerTrace(page);
  const passes = trace.filter(e => e.kind === 'request' && e.op === 2 && (e.payload as any)?.action?.type === 'PassPriority');
  expect(report).toMatchObject({result:'failed',paused:true,blocked:'unavailable',uncertain:false,stillPaused:true});
  expect(report.recoveredRevision).toBe(report.revision + 1);
  expect(report.recoveredViewer).toBe(1);
  expect(passes).toHaveLength(1);
});

test('a Worker script transport failure rejects once and explicit retry creates a usable Worker', async ({page, context}) => {
  const { installEngineWorkerTrace, readEngineWorkerTrace } = await import('./support/engine-worker-trace');
  await installEngineWorkerTrace(page);
  await page.addInitScript(() => {
    const Base = window.Worker;
    (window as any).__lifecycleWorkers = [];
    window.Worker = class extends Base {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        (window as any).__lifecycleWorkers.push(this);
      }
    };
  });
  let attempts = 0;
  await context.route('**/src/lib/engine/engine.worker.ts**', async route => {
    if (++attempts === 1) await route.abort('failed');
    else await route.continue();
  });
  await page.goto('/ux?e2e-scenario=priority-empty');
  const result = await page.evaluate(async () => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/priority-empty.json').then(r => r.json());
    const client = new EngineClient();
    try {
      let settlements = 0;
      const first = await client.e2eScenario(fixture).then(() => {settlements++; return 'resolved';}, () => {settlements++; return 'rejected';});
      const retry = client.e2eScenario(fixture);
      const oldWorker = (window as any).__lifecycleWorkers[0] as Worker;
      oldWorker.dispatchEvent(new MessageEvent('message', {data:{id:2,reply:{ok:false,error:'late old reply'}}}));
      oldWorker.dispatchEvent(new ErrorEvent('error', {message:'late old failure'}));
      const recovered = await retry;
      await new Promise(resolve => setTimeout(resolve, 100));
      return {first, settlements, recovered:recovered.ok};
    } finally {client.terminate();}
  });
  const trace = await readEngineWorkerTrace(page);
  const requests = trace.filter(e => e.kind === 'request');
  expect(result).toEqual({first:'rejected',settlements:1,recovered:true});
  expect(attempts).toBe(2);
  expect(requests).toHaveLength(2);
  expect(requests[0].workerId).not.toBe(requests[1].workerId);
});

test('closing a real game drops its open card menu before reopening another game', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('mesa:autoPass','off'));
  await page.goto('/?e2e-scenario=priority-empty');
  await expect(page.locator('.app')).toHaveAttribute('data-waiting','Priority',{timeout:30000});
  const card = page.locator('[data-card-id="1"]').first();
  await card.click({button:'right'});
  await expect(page.getByRole('menu')).toBeVisible();
  const result = await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const {session} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/priority-empty.json').then(r => r.json());
    session.reset();
    session.setTutorialAutomationActive(true);
    const closed = session.cardMenu;
    await session.startE2EScenario(fixture);
    return {closed, reopened:session.cardMenu, ready:session.status};
  });
  expect(result).toEqual({closed:null, reopened:null, ready:'ready'});
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-busy','false');
  await card.click({button:'right',timeout:15000});
  await expect(page.getByRole('menu')).toBeVisible();
  const directRestart = await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const {session} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/priority-empty.json').then(r => r.json());
    await session.startE2EScenario(fixture);
    return session.cardMenu;
  });
  expect(directRestart).toBeNull();
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('a crashed Worker cannot masquerade as a recovered game; a new game is explicit', async ({page}) => {
  const { installEngineWorkerTrace, readEngineWorkerTrace } = await import('./support/engine-worker-trace');
  await installEngineWorkerTrace(page);
  await page.goto('/ux?e2e-scenario=privacy-handoff');
  const report = await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const {session} = await import(/* @vite-ignore */ path);
    const fixture = await fetch('/e2e-scenarios/privacy-handoff.json').then(r => r.json());
    try {
      session.setTutorialAutomationActive(true);
      await session.startE2EScenario(fixture);
      for (let i=0;i<200 && (!(session as any).preferenceSyncIsCurrent(0) || session.busy);i++)
        await new Promise(resolve => setTimeout(resolve,50));
      if (!(session as any).preferenceSyncIsCurrent(0) || session.busy) throw Error('Preferences did not synchronize');
      const oldWorker = (session as any).client.worker as Worker;
      const pending = session.dispatch({type:'PassPriority'});
      // The Worker is real; the event injects a transport failure while the
      // scenario's delayed action may already have left the page.
      await new Promise(resolve => setTimeout(resolve,20));
      oldWorker.dispatchEvent(new ErrorEvent('error',{message:'injected transport failure'}));
      const result = await pending;
      await session.reconcileUncertainAction();
      const failedRecovery = {uncertain:session.transportUncertain, paused:session.autoPassPaused, error:session.error};
      const blocked = await session.dispatch({type:'PassPriority'});
      await session.startE2EScenario(fixture);
      return {result:result.kind,failedRecovery,blocked:blocked.kind,newGame:session.status,uncertain:session.transportUncertain};
    } finally {session.reset();}
  });
  const trace = await readEngineWorkerTrace(page);
  const passes = trace.filter(e=>e.kind==='request'&&e.op===2&&(e.payload as any)?.action?.type==='PassPriority');
  expect(report).toMatchObject({result:'failed',failedRecovery:{uncertain:true,paused:true},blocked:'unavailable',newGame:'ready',uncertain:false});
  expect(report.failedRecovery.error).toContain('inicia una partida nueva');
  expect(passes).toHaveLength(1);
});

test('recovery is visible on the main board without opening advanced controls', async ({page}) => {
  const { installEngineWorkerTrace, readEngineWorkerTrace } = await import('./support/engine-worker-trace');
  await installEngineWorkerTrace(page);
  await page.goto('/?e2e-scenario=privacy-handoff');
  const result = await page.evaluate(async () => {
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
      const revision = session.snapshot!.revision;
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: any[]) => original(fn, ms === 30_000 ? 40 : ms, ...args)) as typeof setTimeout;
      const outcome = await session.dispatch({type:'PassPriority'});
      return {kind:outcome.kind,revision};
    } finally {window.setTimeout = original;}
  });
  expect(result.kind).toBe('failed');
  const recovery = page.locator('[data-transport-recovery]');
  await expect(recovery).toBeVisible();
  await expect(page.getByRole('button',{name:'Actualizar estado'})).toHaveCount(1);
  await recovery.getByRole('button',{name:'Actualizar estado'}).click();
  await expect(recovery).toHaveCount(0);
  await expect(page.locator('.app')).toHaveAttribute('data-revision',String(result.revision + 1));
  const trace = await readEngineWorkerTrace(page);
  expect(trace.filter(e => e.kind === 'request' && e.op === 2 && (e.payload as any)?.action?.type === 'PassPriority')).toHaveLength(1);
});

test('the guided lesson also exposes uncertain-transport recovery', async ({page}) => {
  await page.goto('/aprender');
  await expect(page.getByRole('heading',{name:'Mi primera partida'})).toBeVisible();
  await page.evaluate(async () => {
    const path = '/src/lib/game/session.svelte.ts';
    const {session} = await import(/* @vite-ignore */ path);
    session.transportUncertain = true;
  });
  await expect(page.locator('[data-transport-recovery]').getByRole('button',{name:'Actualizar estado'})).toBeVisible();
});
