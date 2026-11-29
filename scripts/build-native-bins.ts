import { chmodSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DEFAULT_RUST_TOOLCHAIN, effectiveNativeRustflags } from './engine-cache.ts';

function parseFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  return argv[idx + 1];
}

const argv = process.argv.slice(2);
const outDir = resolve(parseFlag(argv, '--out-dir') ?? '.cache/mesa-native-bins');
const binsArg = parseFlag(argv, '--bins') ?? 'parity,scenarios';
const bins = binsArg
  .split(',')
  .map((b) => b.trim())
  .filter(Boolean);
const features = parseFlag(argv, '--features') ?? '';

const toolchain = process.env.RUST_TOOLCHAIN ?? DEFAULT_RUST_TOOLCHAIN;
const profile = process.env.MESA_NATIVE_PROFILE ?? 'tool';
const jobs = process.env.MESA_CARGO_JOBS ?? '1';
const targetDir = resolve(process.env.CARGO_TARGET_DIR ?? 'target-native');
const targetTriple = process.env.MESA_NATIVE_TARGET?.trim() ?? '';

const args = ['rustup', 'run', toolchain, 'cargo', 'build', '--locked', '-p', 'mtg-engine-wasm'];
if (profile === 'dev') {
  // default cargo dev profile
} else if (profile === 'release') {
  args.push('--release');
} else {
  args.push('--profile', profile);
}
if (targetTriple) {
  args.push('--target', targetTriple);
}
if (features) {
  args.push('--features', features);
}
for (const bin of bins) {
  args.push('--bin', bin);
}
args.push('-j', jobs);

const env: Record<string, string | undefined> = {
  ...process.env,
  CARGO_TARGET_DIR: targetDir,
  CARGO_BUILD_JOBS: jobs,
  CARGO_INCREMENTAL: '0',
  RUSTFLAGS: effectiveNativeRustflags(process.env)
};

console.log(
  `building native binaries [${bins.join(', ')}] profile=${profile} jobs=${jobs} targetDir=${targetDir}`
);
const startedAt = Date.now();
const build = Bun.spawnSync(args, {
  stdout: 'inherit',
  stderr: 'inherit',
  env
});
if (build.exitCode !== 0) {
  process.exit(build.exitCode ?? 1);
}

const profileOutSubdir = profile === 'dev' ? 'debug' : profile;
const cargoOutDir = targetTriple
  ? join(targetDir, targetTriple, profileOutSubdir)
  : join(targetDir, profileOutSubdir);

mkdirSync(outDir, { recursive: true });
const ext = process.platform === 'win32' ? '.exe' : '';
for (const bin of bins) {
  const filename = `${bin}${ext}`;
  const builtPath = join(cargoOutDir, filename);
  if (!existsSync(builtPath)) {
    console.error(`expected compiled binary not found: ${builtPath}`);
    process.exit(1);
  }
  const destPath = join(outDir, filename);
  copyFileSync(builtPath, destPath);
  if (process.platform !== 'win32') {
    chmodSync(destPath, 0o755);
  }
}

const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(`built native binaries [${bins.join(', ')}] in ${elapsedSec}s -> ${outDir}`);
