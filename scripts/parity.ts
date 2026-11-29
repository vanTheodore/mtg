import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sha256Hex } from './engine-cache.ts';

const reportPath = resolve(process.env.PARITY_REPORT ?? 'docs/parity-report.json');
const seeds = (process.env.PARITY_SEEDS ?? '42,7,123')
  .split(',')
  .map((value) => Number(value.trim()))
  .filter(Number.isFinite);
const steps = process.env.PARITY_STEPS ?? '80';

function resolveParityBin(): string {
  const configured = process.env.MESA_PARITY_BIN?.trim();
  if (configured) {
    const abs = resolve(configured);
    if (!existsSync(abs)) {
      throw new Error(`MESA_PARITY_BIN does not exist: ${abs}`);
    }
    return abs;
  }

  const ext = process.platform === 'win32' ? '.exe' : '';
  const outDir = resolve('.cache/mesa-native-bins');
  const build = Bun.spawnSync(
    ['bun', 'scripts/build-native-bins.ts', '--bins', 'parity', '--out-dir', outDir],
    { stdout: 'inherit', stderr: 'inherit', env: process.env }
  );
  if (build.exitCode !== 0) {
    process.exit(build.exitCode ?? 1);
  }
  return resolve(outDir, `parity${ext}`);
}

// Never allow a pre-existing or git-tracked report to pass as a fresh execution.
rmSync(reportPath, { force: true });

const parityBin = resolveParityBin();
const binarySha256 = sha256Hex(readFileSync(parityBin));
const startedAt = Date.now();
const runs: Array<Record<string, unknown>> = [];

for (const seed of seeds) {
  const result = Bun.spawnSync(
    [parityBin, 'data/mtgjson/test_fixture.json', 'static/data/decks.json', String(seed), steps],
    {
      stdout: 'pipe',
      stderr: 'inherit',
      env: process.env
    }
  );
  if (result.exitCode !== 0) {
    console.error(`parity failed for seed ${seed}`);
    process.exit(result.exitCode ?? 1);
  }
  const stdout = new TextDecoder().decode(result.stdout).trim();
  const lastLine = stdout.split('\n').at(-1) ?? '';
  runs.push(JSON.parse(lastLine) as Record<string, unknown>);
}

const executionWallMs = Date.now() - startedAt;
const executedAt = new Date().toISOString();
const ok = runs.length > 0 && runs.every((run) => run.ok === true);
const phase = runs[0]?.phase ?? null;
const report = {
  ok,
  executedAt,
  executionWallMs,
  binarySha256,
  phase,
  seeds,
  steps: Number(steps),
  runs
};

mkdirSync(resolve(reportPath, '..'), { recursive: true });
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!ok) process.exit(1);
