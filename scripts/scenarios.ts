import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sha256Hex } from './engine-cache.ts';

const reportPath = resolve(process.env.SCENARIOS_REPORT ?? 'docs/scenarios-report.json');
const seed = process.env.SCENARIOS_SEED ?? '42';

function resolveScenariosBin(): string {
  const configured = process.env.MESA_SCENARIOS_BIN?.trim();
  if (configured) {
    const abs = resolve(configured);
    if (!existsSync(abs)) {
      throw new Error(`MESA_SCENARIOS_BIN does not exist: ${abs}`);
    }
    return abs;
  }

  const ext = process.platform === 'win32' ? '.exe' : '';
  const outDir = resolve('.cache/mesa-native-bins');
  const build = Bun.spawnSync(
    ['bun', 'scripts/build-native-bins.ts', '--bins', 'scenarios', '--out-dir', outDir],
    { stdout: 'inherit', stderr: 'inherit', env: process.env }
  );
  if (build.exitCode !== 0) {
    process.exit(build.exitCode ?? 1);
  }
  return resolve(outDir, `scenarios${ext}`);
}

// Never allow a pre-existing or git-tracked report to pass as a fresh execution.
rmSync(reportPath, { force: true });

const scenariosBin = resolveScenariosBin();
const binarySha256 = sha256Hex(readFileSync(scenariosBin));
const startedAt = Date.now();

const result = Bun.spawnSync([scenariosBin, 'static/data/cards.json', seed], {
  stdout: 'pipe',
  stderr: 'inherit',
  env: process.env
});
if (result.exitCode !== 0) {
  console.error('scenario harness failed');
  process.exit(result.exitCode ?? 1);
}

const executionWallMs = Date.now() - startedAt;
const executedAt = new Date().toISOString();
const stdout = new TextDecoder().decode(result.stdout).trim();
const lastLine = stdout.split('\n').at(-1) ?? '';
const rawReport = JSON.parse(lastLine) as { ok: boolean } & Record<string, unknown>;
const report = {
  ...rawReport,
  executedAt,
  executionWallMs,
  binarySha256
};

mkdirSync(resolve(reportPath, '..'), { recursive: true });
writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
