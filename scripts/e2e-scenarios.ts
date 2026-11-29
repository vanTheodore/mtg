import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const outDir = resolve(process.argv[2] ?? 'static/e2e-scenarios');

function resolveGeneratorBin(): string {
  const configured = process.env.MESA_E2E_SCENARIOS_BIN?.trim();
  if (configured) {
    const abs = resolve(configured);
    if (!existsSync(abs)) {
      throw new Error(`MESA_E2E_SCENARIOS_BIN does not exist: ${abs}`);
    }
    return abs;
  }

  const ext = process.platform === 'win32' ? '.exe' : '';
  const binDir = resolve('.cache/mesa-scenario-gen-bin');
  const build = Bun.spawnSync(
    [
      'bun',
      'scripts/build-native-bins.ts',
      '--bins',
      'e2e_scenarios',
      '--features',
      'e2e-scenario-generator',
      '--out-dir',
      binDir
    ],
    { stdout: 'inherit', stderr: 'inherit', env: process.env }
  );
  if (build.exitCode !== 0) {
    process.exit(build.exitCode ?? 1);
  }
  return resolve(binDir, `e2e_scenarios${ext}`);
}

const generatorBin = resolveGeneratorBin();
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const result = Bun.spawnSync([generatorBin, 'static/data/cards.json', outDir], {
  stdout: 'inherit',
  stderr: 'inherit',
  env: process.env
});

if (result.exitCode !== 0) {
  console.error('E2E scenario generation failed');
  process.exit(result.exitCode ?? 1);
}
