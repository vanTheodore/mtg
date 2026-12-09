import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { spawnSync } from 'node:child_process';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

/** Crash-tolerant diagnostics only; never participates in the pass/fail gate.
 * Each line is flushed synchronously. Active test starts also go to the Actions
 * log, which survives job cancellation even when artifact upload cannot run.
 * Step timing is elapsed time, not CPU time or proof of useful/idle work.
 */
export default class TimelineReporter implements Reporter {
  private path = process.env.MESA_E2E_TIMELINE ?? 'test-results/timeline.jsonl';
  private timer?: ReturnType<typeof setInterval>;
  private stepIds = new WeakMap<TestStep, number>();
  private nextStepId = 0;
  private emit(event: Record<string, unknown>, live = false) {
    const line = JSON.stringify({ at: new Date().toISOString(), ...event });
    appendFileSync(this.path, `${line}\n`);
    if (live) process.stdout.write(`MESA_TIMELINE ${line}\n`);
  }
  onBegin(config: FullConfig, suite: Suite) {
    mkdirSync(dirname(this.path), { recursive: true });
    writeFileSync(this.path, '');
    this.emit({ event: 'begin', workers: config.workers, tests: suite.allTests().length, shard: config.shard }, true);
    this.sample();
    this.timer = setInterval(() => this.sample(), 15_000);
    this.timer.unref();
  }
  private sample() {
    const ps = spawnSync('ps', ['-eo', 'comm=,rss='], { encoding: 'utf8', timeout: 3000 });
    let chromiumProcesses = 0, chromiumRssKiB = 0;
    if (ps.status === 0) {
      for (const line of ps.stdout.split('\n')) {
        const match = line.trim().match(/^(chromium|chrome|chrome-headless|headless_shell)\s+(\d+)$/);
        if (match) { chromiumProcesses++; chromiumRssKiB += Number(match[2]); }
      }
    }
    this.emit({ event: 'resources', cpus: cpus().length, load: loadavg(), freeBytes: freemem(), totalBytes: totalmem(), reporterRssBytes: process.memoryUsage().rss, chromiumProcesses: ps.status === 0 ? chromiumProcesses : null, chromiumRssKiB: ps.status === 0 ? chromiumRssKiB : null });
  }
  onTestBegin(test: TestCase, result: TestResult) {
    this.emit({ event: 'test-begin', id: test.id, title: test.titlePath(), file: test.location.file, line: test.location.line, retry: result.retry, worker: result.workerIndex, parallel: result.parallelIndex, timeoutMs: test.timeout }, true);
  }
  onTestEnd(test: TestCase, result: TestResult) {
    this.emit({ event: 'test-end', id: test.id, retry: result.retry, worker: result.workerIndex, status: result.status, expected: test.expectedStatus, durationMs: result.duration }, true);
  }
  onStepBegin(test: TestCase, result: TestResult, step: TestStep) {
    const id = ++this.nextStepId;
    this.stepIds.set(step, id);
    this.emit({ event: 'step-begin', id: test.id, retry: result.retry, worker: result.workerIndex, step: id, parent: step.parent ? this.stepIds.get(step.parent) : null, category: step.category, title: step.title });
  }
  onStepEnd(test: TestCase, result: TestResult, step: TestStep) {
    this.emit({ event: 'step-end', id: test.id, retry: result.retry, worker: result.workerIndex, step: this.stepIds.get(step), durationMs: step.duration, failed: Boolean(step.error) });
  }
  onEnd(result: FullResult) {
    if (this.timer) clearInterval(this.timer);
    this.emit({ event: 'end', status: result.status, durationMs: result.duration }, true);
  }
}
