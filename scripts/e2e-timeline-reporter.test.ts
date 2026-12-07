import { afterEach, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FullConfig, FullResult, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';
import TimelineReporter from './e2e-timeline-reporter';

const dirs: string[] = [];
afterEach(() => { delete process.env.MESA_E2E_TIMELINE; for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

test('persists in-flight steps and distinguishes attempts without needing onEnd', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mesa-timeline-')); dirs.push(dir);
  const path = join(dir, 'nested', 'timeline.jsonl');
  process.env.MESA_E2E_TIMELINE = path;
  const reporter = new TimelineReporter();
  const t = { id: 'test-id', titlePath: () => ['spec', 'test'], location: { file: 'spec.ts', line: 4 }, timeout: 120000, expectedStatus: 'passed' } as unknown as TestCase;
  const attempt = { retry: 1, workerIndex: 2, parallelIndex: 0, status: 'failed', duration: 50 } as TestResult;
  const parent = { category: 'test.step', title: 'parent', duration: 40 } as TestStep;
  const child = { category: 'pw:api', title: 'expect', parent, duration: 30, error: { message: 'failure' } } as TestStep;
  reporter.onBegin({ workers: 1, shard: null } as FullConfig, { allTests: () => [t] } as unknown as Suite);
  reporter.onTestBegin(t, attempt);
  reporter.onStepBegin(t, attempt, parent);
  reporter.onStepBegin(t, attempt, child);
  // The open step must be on disk before test/end hooks run.
  let events = readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  const begin = events.find((e) => e.event === 'step-begin' && e.title === 'expect');
  expect(begin).toMatchObject({ id: 'test-id', retry: 1, worker: 2, parent: 1, step: 2 });
  reporter.onStepEnd(t, attempt, child);
  reporter.onTestEnd(t, attempt);
  reporter.onEnd({ status: 'failed', duration: 100 } as FullResult);
  events = readFileSync(path, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  expect(events.find((e) => e.event === 'step-end')).toMatchObject({ step: 2, durationMs: 30, failed: true });
  expect(events.find((e) => e.event === 'test-end')).toMatchObject({ retry: 1, status: 'failed' });
  expect(events.at(-1)).toMatchObject({ event: 'end', status: 'failed' });
});
