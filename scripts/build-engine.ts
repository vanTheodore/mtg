import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { DEFAULT_RUST_TOOLCHAIN, effectiveWasmRustflags } from './engine-cache.ts';

const toolchain = process.env.RUST_TOOLCHAIN ?? DEFAULT_RUST_TOOLCHAIN;
const argv = process.argv.slice(2);
const flagValue = (flag: string): string | undefined => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
};
const features = flagValue('--features') ?? process.env.ENGINE_FEATURES ?? '';
const defaultOut = features.split(',').includes('e2e-scenarios')
  ? 'static/wasm-e2e/mtg_engine_wasm_e2e.wasm'
  : 'static/wasm/mtg_engine_wasm.wasm';
const out = resolve(flagValue('--out') ?? defaultOut);
const buildStd = process.env.ENGINE_BUILD_STD === '1';
const optimize = process.env.ENGINE_OPTIMIZE === '1';
const jobs = process.env.MESA_CARGO_JOBS ?? '1';
const targetDir = resolve(process.env.CARGO_TARGET_DIR ?? 'target-wasm');

const args = ['rustup', 'run', toolchain, 'cargo'];
if (buildStd) {
  args.push('-Z', 'build-std=std,panic_abort', '-Z', 'build-std-features=optimize_for_size');
}
args.push(
  'build',
  '--locked',
  '--release',
  '--target',
  'wasm32-unknown-unknown',
  '-p',
  'mtg-engine-wasm',
  '--lib'
);
if (features) args.push('--features', features);
args.push('-j', jobs);

const env = {
  ...process.env,
  CARGO_TARGET_DIR: targetDir,
  CARGO_BUILD_JOBS: jobs,
  CARGO_INCREMENTAL: '0',
  RUSTFLAGS: effectiveWasmRustflags(process.env)
};

console.log(`building mtg-engine-wasm with ${toolchain} (jobs=${jobs}, build-std=${buildStd})...`);
const build = Bun.spawnSync(args, { stdout: 'inherit', stderr: 'inherit', env });
if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);

const built = resolve(targetDir, 'wasm32-unknown-unknown/release/mtg_engine_wasm.wasm');
if (!existsSync(built)) {
  console.error(`expected ${built}`);
  process.exit(1);
}

mkdirSync(dirname(out), { recursive: true });
copyFileSync(built, out);

if (optimize) {
  const opt = Bun.spawnSync(['bun', 'scripts/optimize-wasm.ts', out], {
    stdout: 'inherit',
    stderr: 'inherit'
  });
  if (opt.exitCode !== 0) process.exit(opt.exitCode ?? 1);
}

const bytes = statSync(out).size;
// Local builds get a minimal identity record so the worker can reject stale or
// mixed binaries. CI's engine-cache pack replaces this with its full provenance
// manifest; this local record is deliberately not a CI certification.
const phasePinCommit = JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).commit;
const artifactKind = features.split(',').includes('e2e-scenarios') ? 'wasm-e2e' : 'wasm-prod';
const sha256 = createHash('sha256').update(readFileSync(out)).digest('hex');
writeFileSync(join(dirname(out), 'manifest.json'), JSON.stringify({artifactKind, inputs:{phasePinCommit}, outputs:[{path:basename(out), sha256, bytes}], localBuild:true}, null, 2) + '\n');
console.log(`wrote ${out} (${(bytes / 1024 / 1024).toFixed(2)} MiB)`);
