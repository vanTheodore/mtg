import { createHash } from 'node:crypto';
import {
   appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { buildImports } from '../src/lib/engine/wasm-imports.ts';

export const ENGINE_CACHE_SCHEMA_VERSION = 1;
export const ENGINE_CACHE_PREFIX = 'mesa-ca-v1';
export const DEFAULT_EXPECTED_REPO = 'vanTheodore/mtg';
export const DEFAULT_RUST_TOOLCHAIN = 'nightly-2025-03-02';
export const MIN_WASM_MEMORY_PAGES = 256; // 256 * 64 KiB = 16 MiB shadow stack guard

export const ARTIFACT_KINDS = [
  'wasm-prod',
  'wasm-e2e',
  'native-bins',
  'game-scenario-fixtures'
] as const;

export type ArtifactKind = (typeof ARTIFACT_KINDS)[number];

export const REQUIRED_SCENARIO_FIXTURES = [
  'cancel-cast.json',
  // UX-COMBAT-DECLARATION 1.2 · contratos producidos por Phase (GameScenario +
  // GameRunner). Si el generador deja de emitirlos, el gate de CI lo dice aquí.
  'combat-live-attack-two.json',
  'combat-live-blockers-two.json',
  'combat-live-menace.json',
  'combat-live-wide-blocker.json',
  'declare-attackers.json',
  'declare-blockers.json',
  'manual-payment.json',
  'obligatory-decision.json',
  'opponent-turn-response.json',
  'optional-decision.json',
  'priority-auto-pass.json',
  'priority-empty.json',
  'priority-low-use.json',
  'priority-long-stack.json',
  'priority-resolve-own.json',
  'priority-stack.json',
  'privacy-handoff.json',
  'stack-reveal-reflexive.json',
  'stack-reveal-response.json',
  'reselect-attack-target.json',
  'target-cast.json',
  'ward-blight.json'
] as const;

export interface ComponentDigest {
  files: number;
  bytes: number;
  sha256: string;
}

export interface PostProcessConfig {
  optimize: boolean;
  wasmOptLevel: string | null;
  wasmOptVersion: string | null;
}

export interface ArtifactIdentity {
  schemaVersion: number;
  artifactKind: ArtifactKind;
  inputKey: string;
  cacheKey: string;
  phasePinCommit: string;
  phasePinVersion: string;
  phaseSourceSha256: string;
  cargoLockSha256: string;
  toolchain: string;
  hostPlatform: string;
  target: string;
  profile: string;
  features: string[];
  rustflags: string;
  buildStd: boolean;
  postProcess: PostProcessConfig;
  componentDigests: Record<string, ComponentDigest>;
}

export interface ArtifactProvenance {
  repository: string;
  headRepoFullName: string;
  workflow: string;
  runId: string;
  event: string;
  ref: string;
  headSha: string;
  trustedContext: boolean;
  ci: boolean;
}

export interface ArtifactOutputEntry {
  path: string;
  sha256: string;
  bytes: number;
  executable?: boolean;
}

export interface ArtifactManifest {
  schemaVersion: number;
  artifactKind: ArtifactKind;
  inputKey: string;
  cacheKey: string;
  createdAt: string;
  inputs: Omit<ArtifactIdentity, 'schemaVersion' | 'artifactKind' | 'inputKey' | 'cacheKey'>;
  compiler: {
    rustcVerbose: string;
    cargoVersion: string;
  };
  provenance: ArtifactProvenance;
  outputs: ArtifactOutputEntry[];
}

export interface IdentityOptions {
  root?: string;
  env?: Record<string, string | undefined>;
  hostPlatform?: string;
  wasmOptVersion?: string | null;
}

export interface TrustOptions {
  expectedRepo?: string;
  env?: Record<string, string | undefined>;
  headSha?: string;
}

export interface VerifyOptions extends IdentityOptions {
  expectedRepo?: string;
  requireCiProvenance?: boolean;
  requireMainRef?: boolean;
  skipWasmInstantiate?: boolean;
}

// `slice_as_chunks` entra con UP-142: `ability_utils.rs` usa
// `as_chunks::<2>()` y este toolchain todavía la considera inestable. Es la
// misma concesión que el job `retained-tree` ya hacía; aquí se extiende al
// build productivo porque el código que la usa es del motor, no de las pruebas.
const WASM_BASE_RUSTFLAGS = [
  '-Zcrate-attr=feature(if_let_guard)',
  '-Zcrate-attr=feature(let_chains)',
  '-Zcrate-attr=feature(slice_as_chunks)',
  '-Zthreads=1',
  '-Zshare-generics',
  '-Zmir-opt-level=0',
  '-C',
  'link-arg=-z',
  '-C',
  'link-arg=stack-size=16777216',
  '--cfg',
  'getrandom_backend="custom"'
].join(' ');

const NATIVE_BASE_RUSTFLAGS = [
  '-Zcrate-attr=feature(if_let_guard)',
  '-Zcrate-attr=feature(let_chains)',
  '-Zcrate-attr=feature(slice_as_chunks)',
  '-Zthreads=1',
  '-Zshare-generics',
  '-Zmir-opt-level=0'
].join(' ');

export function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function toPosix(relPath: string): string {
  return relPath.split('\\').join('/');
}

function defaultHostTarget(hostPlatform: string): string {
  switch (hostPlatform) {
    case 'linux-x64':
      return 'x86_64-unknown-linux-gnu';
    case 'linux-arm64':
      return 'aarch64-unknown-linux-gnu';
    case 'darwin-arm64':
      return 'aarch64-apple-darwin';
    case 'darwin-x64':
      return 'x86_64-apple-darwin';
    case 'win32-x64':
      return 'x86_64-pc-windows-msvc';
    default:
      return hostPlatform;
  }
}

export function effectiveWasmRustflags(env: Record<string, string | undefined> = process.env): string {
  const parts = [WASM_BASE_RUSTFLAGS];
  if (env.MESA_RUSTFLAGS_EXTRA?.trim()) parts.push(env.MESA_RUSTFLAGS_EXTRA.trim());
  if (env.RUSTFLAGS?.trim()) parts.push(env.RUSTFLAGS.trim());
  return parts.join(' ');
}

export function effectiveNativeRustflags(env: Record<string, string | undefined> = process.env): string {
  const parts = [NATIVE_BASE_RUSTFLAGS];
  if (env.MESA_NATIVE_RUSTFLAGS_EXTRA?.trim()) parts.push(env.MESA_NATIVE_RUSTFLAGS_EXTRA.trim());
  if (env.RUSTFLAGS?.trim()) parts.push(env.RUSTFLAGS.trim());
  return parts.join(' ');
}

interface InputSpec {
  label: string;
  relPath: string;
  excludePrefix?: string[];
}

function collectFiles(
  root: string,
  relPath: string,
  excludePrefix: string[] = []
): Array<{ rel: string; abs: string }> {
  const absTarget = resolve(root, relPath);
  if (!existsSync(absTarget)) {
    throw new Error(`missing required engine input path: ${relPath}`);
  }
  const st = lstatSync(absTarget);
  if (st.isSymbolicLink()) {
    throw new Error(`refusing symlink in engine input path: ${relPath}`);
  }
  if (st.isFile()) {
    const posixRel = toPosix(relative(root, absTarget));
    if (excludePrefix.some((prefix) => posixRel.startsWith(prefix))) {
      return [];
    }
    return [{ rel: posixRel, abs: absTarget }];
  }
  if (!st.isDirectory()) {
    throw new Error(`unsupported filesystem entry in engine input path: ${relPath}`);
  }

  const found: Array<{ rel: string; abs: string }> = [];
  const walk = (dir: string) => {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    );
    for (const entry of entries) {
      const childAbs = join(dir, entry.name);
      const childRel = toPosix(relative(root, childAbs));
      if (excludePrefix.some((prefix) => childRel === prefix || childRel.startsWith(`${prefix}/`))) {
        continue;
      }
      const childStat = lstatSync(childAbs);
      if (childStat.isSymbolicLink()) {
        throw new Error(`refusing symlink in engine input tree: ${childRel}`);
      }
      if (childStat.isDirectory()) {
        walk(childAbs);
      } else if (childStat.isFile()) {
        found.push({ rel: childRel, abs: childAbs });
      }
    }
  };

  walk(absTarget);
  found.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return found;
}

function hashInputSpec(root: string, spec: InputSpec): ComponentDigest {
  const files = collectFiles(root, spec.relPath, spec.excludePrefix ?? []);
  if (files.length === 0) {
    throw new Error(`engine input component matched 0 files: ${spec.label} (${spec.relPath})`);
  }
  const hasher = createHash('sha256');
  let totalBytes = 0;
  for (const file of files) {
    const buf = readFileSync(file.abs);
    totalBytes += buf.byteLength;
    const fileDigest = sha256Hex(buf);
    hasher.update(`${file.rel}\0${buf.byteLength}\0${fileDigest}\n`);
  }
  return {
    files: files.length,
    bytes: totalBytes,
    sha256: hasher.digest('hex')
  };
}

interface PhasePinManifest {
  commit?: string;
  version?: string;
  sourceSha256?: string;
  trees?: Array<{ source?: string; local?: string; sha256?: string }>;
}

function readAndValidatePin(root: string): {
  commit: string;
  version: string;
  sourceSha256: string;
} {
  const pinPath = resolve(root, 'docs/PHASE-UPSTREAM-PIN.json');
  if (!existsSync(pinPath)) {
    throw new Error('missing docs/PHASE-UPSTREAM-PIN.json');
  }
  const raw = JSON.parse(readFileSync(pinPath, 'utf8')) as PhasePinManifest;
  if (!raw.commit || !/^[0-9a-f]{40}$/.test(raw.commit)) {
    throw new Error('invalid commit in docs/PHASE-UPSTREAM-PIN.json');
  }
  if (!raw.version || typeof raw.version !== 'string') {
    throw new Error('invalid version in docs/PHASE-UPSTREAM-PIN.json');
  }
  if (!raw.sourceSha256 || !/^[0-9a-f]{64}$/.test(raw.sourceSha256)) {
    throw new Error('invalid sourceSha256 in docs/PHASE-UPSTREAM-PIN.json');
  }
  if (!Array.isArray(raw.trees) || raw.trees.length === 0) {
    throw new Error('missing trees in docs/PHASE-UPSTREAM-PIN.json');
  }
  for (const tree of raw.trees) {
    if (!tree.local || !tree.sha256 || !/^[0-9a-f]{64}$/.test(tree.sha256)) {
      throw new Error('invalid tree entry in docs/PHASE-UPSTREAM-PIN.json');
    }
  }
  return {
    commit: raw.commit,
    version: raw.version,
    sourceSha256: raw.sourceSha256
  };
}

function inputSpecsForKind(kind: ArtifactKind, optimizeWasm: boolean): InputSpec[] {
  const core: InputSpec[] = [
    { label: 'phase-pin', relPath: 'docs/PHASE-UPSTREAM-PIN.json' },
    { label: 'workspace-cargo-toml', relPath: 'Cargo.toml' },
    { label: 'workspace-cargo-lock', relPath: 'Cargo.lock' },
    { label: 'cargo-config', relPath: '.cargo/config.toml' },
    { label: 'phase-ast-manifest', relPath: 'crates/phase-ast/Cargo.toml' },
    { label: 'phase-ast-build-script', relPath: 'crates/phase-ast/build.rs' },
    { label: 'phase-ast-src', relPath: 'crates/phase-ast/src' },
    { label: 'phase-ast-data', relPath: 'crates/phase-ast/data' },
    { label: 'phase-parser-manifest', relPath: 'crates/phase-parser/Cargo.toml' },
    { label: 'phase-parser-src', relPath: 'crates/phase-parser/src' },
    { label: 'phase-engine-manifest', relPath: 'crates/phase-engine/Cargo.toml' },
    { label: 'phase-engine-src', relPath: 'crates/phase-engine/src' },
    { label: 'phase-engine-data', relPath: 'crates/phase-engine/data' },
    { label: 'bracket-lists', relPath: 'data/bracket_lists.json' },
    { label: 'bridge-manifest', relPath: 'crates/mtg-engine-wasm/Cargo.toml' },
    {
      label: 'bridge-lib-src',
      relPath: 'crates/mtg-engine-wasm/src',
      excludePrefix: ['crates/mtg-engine-wasm/src/bin']
    }
  ];

  if (kind === 'wasm-prod' || kind === 'wasm-e2e') {
    const wasmSpecs: InputSpec[] = [
      ...core,
      { label: 'build-engine-script', relPath: 'scripts/build-engine.ts' }
    ];
    if (optimizeWasm) {
      wasmSpecs.push({ label: 'optimize-wasm-script', relPath: 'scripts/optimize-wasm.ts' });
    }
    return wasmSpecs;
  }

  if (kind === 'native-bins') {
    return [
      ...core,
      { label: 'bin-parity-src', relPath: 'crates/mtg-engine-wasm/src/bin/parity.rs' },
      { label: 'bin-scenarios-src', relPath: 'crates/mtg-engine-wasm/src/bin/scenarios.rs' },
      { label: 'bin-provenance-src', relPath: 'crates/mtg-engine-wasm/src/bin/provenance' },
      { label: 'build-native-bins-script', relPath: 'scripts/build-native-bins.ts' }
    ];
  }

  // kind === 'game-scenario-fixtures'
  return [
    ...core,
    { label: 'bin-e2e-scenarios-src', relPath: 'crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs' },
    { label: 'e2e-scenarios-script', relPath: 'scripts/e2e-scenarios.ts' },
    // UX-COMBAT-DECLARATION 1.2 · el derivador escribe fixtures del bundle
    // `game-scenario-fixtures`; si cambia, el conjunto deja de ser el mismo.
    { label: 'derive-combat-fixtures-script', relPath: 'scripts/derive-combat-fixtures.ts' },
    { label: 'cards-catalog', relPath: 'static/data/cards.json' },
    {
      label: 'integration-cards-fixtures',
      relPath: 'crates/phase-engine/tests/fixtures/integration_cards'
    },
    { label: 'adapter-contract-fixtures', relPath: 'fixtures/adapter-contract' }
  ];
}

export function computeArtifactIdentity(
  kind: ArtifactKind,
  options: IdentityOptions = {}
): ArtifactIdentity {
  const root = resolve(options.root ?? process.cwd());
  const env = options.env ?? process.env;
  const hostPlatform = options.hostPlatform ?? `${process.platform}-${process.arch}`;
  const toolchain = (env.RUST_TOOLCHAIN ?? DEFAULT_RUST_TOOLCHAIN).trim();
  const pin = readAndValidatePin(root);
  const cargoLockBytes = readFileSync(resolve(root, 'Cargo.lock'));
  const cargoLockSha256 = sha256Hex(cargoLockBytes);

  const isWasm = kind === 'wasm-prod' || kind === 'wasm-e2e';
  const optimize = isWasm && env.ENGINE_OPTIMIZE === '1';
  const wasmOptLevel = optimize ? (env.WASM_OPT_LEVEL ?? '-O1') : null;
  const wasmOptVersion = optimize ? (options.wasmOptVersion ?? env.WASM_OPT_VERSION ?? 'binaryen') : null;

  const target = isWasm
    ? 'wasm32-unknown-unknown'
    : (env.MESA_NATIVE_TARGET?.trim() || defaultHostTarget(hostPlatform));

  const profile = isWasm
    ? (env.ENGINE_PROFILE?.trim() || 'release')
    : (env.MESA_NATIVE_PROFILE?.trim() || 'tool');

  const features =
    kind === 'wasm-prod'
      ? []
      : kind === 'wasm-e2e'
        ? ['e2e-scenarios']
        : kind === 'native-bins'
          ? []
          : ['e2e-scenario-generator'];

  const rustflags = isWasm ? effectiveWasmRustflags(env) : effectiveNativeRustflags(env);
  const buildStd = isWasm && env.ENGINE_BUILD_STD === '1';

  const specs = inputSpecsForKind(kind, optimize);
  const componentDigests: Record<string, ComponentDigest> = {};
  for (const spec of specs) {
    componentDigests[spec.label] = hashInputSpec(root, spec);
  }

  const postProcess: PostProcessConfig = {
    optimize,
    wasmOptLevel,
    wasmOptVersion
  };

  const canonicalPayload = JSON.stringify({
    schemaVersion: ENGINE_CACHE_SCHEMA_VERSION,
    artifactKind: kind,
    phasePinCommit: pin.commit,
    phasePinVersion: pin.version,
    phaseSourceSha256: pin.sourceSha256,
    cargoLockSha256,
    toolchain,
    hostPlatform,
    target,
    profile,
    features,
    rustflags,
    buildStd,
    cargoLocked: true,
    cargoIncremental: '0',
    postProcess,
    componentDigests
  });

  const inputKey = sha256Hex(canonicalPayload);
  const cacheKey = `${ENGINE_CACHE_PREFIX}-${kind}-${inputKey}`;

  return {
    schemaVersion: ENGINE_CACHE_SCHEMA_VERSION,
    artifactKind: kind,
    inputKey,
    cacheKey,
    phasePinCommit: pin.commit,
    phasePinVersion: pin.version,
    phaseSourceSha256: pin.sourceSha256,
    cargoLockSha256,
    toolchain,
    hostPlatform,
    target,
    profile,
    features,
    rustflags,
    buildStd,
    postProcess,
    componentDigests
  };
}

export function evaluateTrustContext(options: TrustOptions = {}): ArtifactProvenance {
  const env = options.env ?? process.env;
  const expectedRepo = options.expectedRepo ?? env.MESA_EXPECTED_REPO ?? DEFAULT_EXPECTED_REPO;
  const isCi = env.GITHUB_ACTIONS === 'true';

  if (!isCi) {
    let headSha = options.headSha ?? env.GITHUB_SHA ?? 'local';
    if (headSha === 'local') {
      const gitRev = Bun.spawnSync(['git', 'rev-parse', 'HEAD'], { stdout: 'pipe', stderr: 'pipe' });
      if (gitRev.exitCode === 0) {
        headSha = new TextDecoder().decode(gitRev.stdout).trim();
      }
    }
    return {
      repository: expectedRepo,
      headRepoFullName: expectedRepo,
      workflow: 'local',
      runId: 'local',
      event: 'local',
      ref: 'local',
      headSha,
      trustedContext: true,
      ci: false
    };
  }

  const repository = env.GITHUB_REPOSITORY ?? '';
  const event = env.GITHUB_EVENT_NAME ?? '';
  // For pull_request events, workflows pass MESA_HEAD_REPO_FULL_NAME from github.event.pull_request.head.repo.full_name.
  // Fail closed if event is pull_request and MESA_HEAD_REPO_FULL_NAME is missing or differs from expectedRepo.
  const headRepoFullName =
    event === 'pull_request' || event === 'pull_request_target'
      ? (env.MESA_HEAD_REPO_FULL_NAME ?? '')
      : repository;

  const trustedContext =
    repository === expectedRepo &&
    headRepoFullName === expectedRepo &&
    event !== 'pull_request_target' &&
    event !== '';

  return {
    repository,
    headRepoFullName,
    workflow: env.GITHUB_WORKFLOW ?? '',
    runId: env.GITHUB_RUN_ID ?? '',
    event,
    ref: env.GITHUB_REF ?? '',
    headSha: options.headSha ?? env.GITHUB_SHA ?? '',
    trustedContext,
    ci: true
  };
}

function readUleb128(bytes: Uint8Array, startOffset: number): { value: number; nextOffset: number } {
  let result = 0;
  let shift = 0;
  let offset = startOffset;
  while (offset < bytes.byteLength) {
    const byte = bytes[offset]!;
    offset += 1;
    result |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) {
      return { value: result >>> 0, nextOffset: offset };
    }
    shift += 7;
    if (shift > 35) {
      throw new Error('malformed LEB128 integer in WASM binary');
    }
  }
  throw new Error('truncated LEB128 integer in WASM binary');
}

export function readWasmInitialMemoryPages(bytes: Uint8Array): number {
  if (
    bytes.byteLength < 8 ||
    bytes[0] !== 0x00 ||
    bytes[1] !== 0x61 ||
    bytes[2] !== 0x73 ||
    bytes[3] !== 0x6d ||
    bytes[4] !== 0x01 ||
    bytes[5] !== 0x00 ||
    bytes[6] !== 0x00 ||
    bytes[7] !== 0x00
  ) {
    throw new Error('invalid WASM magic or version header');
  }

  let offset = 8;
  while (offset < bytes.byteLength) {
    const sectionId = bytes[offset]!;
    offset += 1;
    const { value: sectionSize, nextOffset: payloadStart } = readUleb128(bytes, offset);
    const sectionEnd = payloadStart + sectionSize;
    if (sectionEnd > bytes.byteLength) {
      throw new Error(`truncated WASM section ${sectionId}`);
    }
    if (sectionId === 5) {
      const { value: memCount, nextOffset: afterCount } = readUleb128(bytes, payloadStart);
      if (memCount < 1) {
        throw new Error('WASM memory section declares 0 memories');
      }
      const flags = bytes[afterCount]!;
      if (flags !== 0 && flags !== 1 && flags !== 3 && flags !== 4) {
        throw new Error(`unexpected WASM memory limits flags: ${flags}`);
      }
      const { value: initialPages } = readUleb128(bytes, afterCount + 1);
      return initialPages;
    }
    offset = sectionEnd;
  }
  throw new Error('WASM binary has no memory section');
}

interface RawWasmExports {
  memory: WebAssembly.Memory;
  mtg_alloc: (len: number) => number;
  mtg_free: (ptr: number, len: number) => void;
  mtg_request: (op: number, ptr: number, len: number) => bigint;
  __wasm_call_ctors?: () => void;
}

export async function verifyWasmBinaryContract(
  wasmBytes: Uint8Array,
  expectedKind: 'wasm-prod' | 'wasm-e2e',
  options: { skipInstantiate?: boolean } = {}
): Promise<{ initialPages: number; op5Error: string | null }> {
  const initialPages = readWasmInitialMemoryPages(wasmBytes);
  if (initialPages < MIN_WASM_MEMORY_PAGES) {
    throw new Error(
      `WASM initial linear memory too small (${initialPages} pages < ${MIN_WASM_MEMORY_PAGES} required for 16 MiB stack)`
    );
  }

  if (options.skipInstantiate) {
    return { initialPages, op5Error: null };
  }

  const compiledModule = await WebAssembly.compile(wasmBytes as BufferSource);
  let memoryRef: WebAssembly.Memory | null = null;
  const imports = buildImports(WebAssembly.Module.imports(compiledModule), {
    now: () => performance.now(),
    random: (dest: Uint8Array): number => {
      for (let offset = 0; offset < dest.length; offset += 65_536) {
        crypto.getRandomValues(dest.subarray(offset, Math.min(offset + 65_536, dest.length)));
      }
      return 0;
    },
    memory: () => {
      if (!memoryRef) throw new Error('WASM memory not initialized');
      return memoryRef.buffer;
    }
  });

  const instance = await WebAssembly.instantiate(compiledModule, imports);
  const exports = instance.exports as unknown as RawWasmExports;
  memoryRef = exports.memory;
  exports.__wasm_call_ctors?.();

  const encoded = new TextEncoder().encode('{}');
  const inPtr = exports.mtg_alloc(encoded.byteLength);
  if (!inPtr) {
    throw new Error('mtg_alloc returned null pointer');
  }
  let packed = 0n;
  try {
    new Uint8Array(exports.memory.buffer, inPtr, encoded.byteLength).set(encoded);
    packed = exports.mtg_request(5, inPtr, encoded.byteLength);
  } finally {
    exports.mtg_free(inPtr, encoded.byteLength);
  }

  const outPtr = Number(packed >> 32n);
  const outLen = Number(packed & 0xffff_ffffn);
  if (!outPtr || !outLen) {
    throw new Error('WASM mtg_request(5, ...) returned invalid empty pointer/length');
  }
  let replyText: string;
  try {
    replyText = new TextDecoder().decode(
      new Uint8Array(exports.memory.buffer, outPtr, outLen).slice()
    );
  } finally {
    exports.mtg_free(outPtr, outLen);
  }

  const reply = JSON.parse(replyText) as { ok?: boolean; error?: string };
  if (expectedKind === 'wasm-prod') {
    if (reply.ok !== false || reply.error !== 'unknown operation') {
      throw new Error(
        `prod WASM separation violation: op 5 must return "unknown operation", got ${replyText}`
      );
    }
  } else {
    if (reply.ok !== false || !reply.error?.startsWith('scenario payload:')) {
      throw new Error(
        `e2e WASM separation violation: op 5 with empty payload must return "scenario payload:...", got ${replyText}`
      );
    }
  }

  return { initialPages, op5Error: reply.error ?? null };
}

function verifyNativeExecutable(binPath: string, hostPlatform: string): void {
  const bytes = readFileSync(binPath);
  if (bytes.byteLength < 64) {
    throw new Error(`native binary ${basename(binPath)} is unexpectedly small (${bytes.byteLength} B)`);
  }
  if (hostPlatform.startsWith('linux-')) {
    if (bytes[0] !== 0x7f || bytes[1] !== 0x45 || bytes[2] !== 0x4c || bytes[3] !== 0x46) {
      throw new Error(`native binary ${basename(binPath)} does not have a valid ELF header`);
    }
  }
  chmodSync(binPath, 0o755);
}

function verifyScenarioFixturesDir(dir: string): string[] {
  const entries = readdirSync(dir)
    .filter((name) => name.endsWith('.json') && name !== 'manifest.json')
    .sort();
  for (const required of REQUIRED_SCENARIO_FIXTURES) {
    if (!entries.includes(required)) {
      throw new Error(`missing required GameScenario fixture: ${required}`);
    }
  }
  for (const file of entries) {
    const raw = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
      id?: string;
      seed?: number;
      state?: { waiting_for?: { type?: string }; players?: unknown[] };
    };
    const expectedId = file.replace(/\.json$/, '');
    if (raw.id !== expectedId) {
      throw new Error(`GameScenario fixture ${file} has mismatched id "${String(raw.id)}"`);
    }
    if (typeof raw.seed !== 'number') {
      throw new Error(`GameScenario fixture ${file} is missing numeric seed`);
    }
    if (
      !raw.state ||
      typeof raw.state.waiting_for?.type !== 'string' ||
      !Array.isArray(raw.state.players) ||
      raw.state.players.length !== 2
    ) {
      throw new Error(`GameScenario fixture ${file} has invalid Phase state payload`);
    }
  }
  return entries;
}

export function expectedOutputFilesForKind(kind: ArtifactKind, dir?: string): string[] {
  switch (kind) {
    case 'wasm-prod':
      return ['mtg_engine_wasm.wasm'];
    case 'wasm-e2e':
      return ['mtg_engine_wasm_e2e.wasm'];
    case 'native-bins': {
      const ext = process.platform === 'win32' ? '.exe' : '';
      return [`parity${ext}`, `scenarios${ext}`];
    }
    case 'game-scenario-fixtures':
      if (dir && existsSync(dir)) {
        const dynamic = readdirSync(dir)
          .filter((name) => name.endsWith('.json') && name !== 'manifest.json')
          .sort();
        const combined = new Set<string>([...REQUIRED_SCENARIO_FIXTURES, ...dynamic]);
        return [...combined].sort();
      }
      return [...REQUIRED_SCENARIO_FIXTURES];
  }
}

export function readRustCompilerMetadata(toolchain = DEFAULT_RUST_TOOLCHAIN): {
  rustcVerbose: string;
  cargoVersion: string;
} {
  const tryCmd = (cmd: string[]): string | null => {
    const res = Bun.spawnSync(cmd, { stdout: 'pipe', stderr: 'pipe' });
    if (res.exitCode !== 0) return null;
    return new TextDecoder().decode(res.stdout).trim();
  };

  const rustcVerbose =
    tryCmd(['rustup', 'run', toolchain, 'rustc', '-vV']) ??
    tryCmd(['rustc', '-vV']);
  const cargoVersion =
    tryCmd(['rustup', 'run', toolchain, 'cargo', '-V']) ??
    tryCmd(['cargo', '-V']);

  if (!rustcVerbose || !rustcVerbose.startsWith('rustc ')) {
    throw new Error('unable to query rustc -vV while packing engine artifact');
  }
  if (!cargoVersion || !cargoVersion.startsWith('cargo ')) {
    throw new Error('unable to query cargo -V while packing engine artifact');
  }
  return { rustcVerbose, cargoVersion };
}

export async function packArtifactBundle(params: {
  kind: ArtifactKind;
  sourceDir: string;
  bundleDir: string;
  identityOptions?: IdentityOptions;
  trustOptions?: TrustOptions;
  compilerMetadata?: { rustcVerbose: string; cargoVersion: string };
  skipWasmInstantiate?: boolean;
}): Promise<ArtifactManifest> {
  const { kind, identityOptions, trustOptions } = params;
  const sourceDir = resolve(params.sourceDir);
  const bundleDir = resolve(params.bundleDir);
  const identity = computeArtifactIdentity(kind, identityOptions);
  const provenance = evaluateTrustContext(trustOptions);

  if (!provenance.trustedContext) {
    throw new Error(
      `refusing to certify engine artifact in untrusted context (repo=${provenance.repository}, headRepo=${provenance.headRepoFullName}, event=${provenance.event})`
    );
  }

  const outputRelPaths = expectedOutputFilesForKind(kind, sourceDir);
  for (const rel of outputRelPaths) {
    if (!existsSync(join(sourceDir, rel))) {
      throw new Error(`cannot pack ${kind}: missing built output ${join(sourceDir, rel)}`);
    }
  }

  // Semantic check on source outputs BEFORE packing
  if (kind === 'wasm-prod' || kind === 'wasm-e2e') {
    const wasmBytes = readFileSync(join(sourceDir, outputRelPaths[0]!));
    await verifyWasmBinaryContract(wasmBytes, kind, {
      skipInstantiate: params.skipWasmInstantiate
    });
  } else if (kind === 'native-bins') {
    for (const rel of outputRelPaths) {
      verifyNativeExecutable(join(sourceDir, rel), identity.hostPlatform);
    }
  } else {
    verifyScenarioFixturesDir(sourceDir);
  }

  const compiler = params.compilerMetadata ?? readRustCompilerMetadata(identity.toolchain);
  if (!compiler.rustcVerbose.startsWith('rustc ')) {
    throw new Error('invalid compiler.rustcVerbose metadata');
  }

  if (bundleDir !== sourceDir) {
    rmSync(bundleDir, { recursive: true, force: true });
    mkdirSync(bundleDir, { recursive: true });
  }

  const outputs: ArtifactOutputEntry[] = [];
  const isExecutable = kind === 'native-bins';
  for (const rel of outputRelPaths) {
    const srcFile = join(sourceDir, rel);
    const dstFile = join(bundleDir, rel);
    if (dstFile !== srcFile) {
      mkdirSync(dirname(dstFile), { recursive: true });
      copyFileSync(srcFile, dstFile);
    }
    if (isExecutable) {
      chmodSync(dstFile, 0o755);
    }
    const bytes = readFileSync(dstFile);
    outputs.push({
      path: rel,
      sha256: sha256Hex(bytes),
      bytes: bytes.byteLength,
      ...(isExecutable ? { executable: true } : {})
    });
  }

  const {
    schemaVersion: _sv,
    artifactKind: _ak,
    inputKey: _ik,
    cacheKey: _ck,
    ...manifestInputs
  } = identity;

  const manifest: ArtifactManifest = {
    schemaVersion: ENGINE_CACHE_SCHEMA_VERSION,
    artifactKind: kind,
    inputKey: identity.inputKey,
    cacheKey: identity.cacheKey,
    createdAt: new Date().toISOString(),
    inputs: manifestInputs,
    compiler,
    provenance,
    outputs
  };

  const manifestJson = JSON.stringify(manifest, null, 2) + '\n';
  writeFileSync(join(bundleDir, 'manifest.json'), manifestJson);
  if (bundleDir !== sourceDir) {
    writeFileSync(join(sourceDir, 'manifest.json'), manifestJson);
  }

  // Backward-compatible sidecars for `wasm-prod` (`scripts/install-ci-wasm.ts` & `windows-install-smoke.yml`)
  if (kind === 'wasm-prod') {
    const wasmOut = outputs[0]!;
    const writeSidecars = (targetDir: string) => {
      writeFileSync(
        join(targetDir, 'mtg_engine_wasm.wasm.sha256'),
        `${wasmOut.sha256}  static/wasm/mtg_engine_wasm.wasm\n`
      );
      writeFileSync(
        join(targetDir, 'Cargo.lock.sha256'),
        `${identity.cargoLockSha256}  Cargo.lock\n`
      );
      writeFileSync(join(targetDir, 'rustc-version.txt'), `${compiler.rustcVerbose}\n`);
    };
    writeSidecars(bundleDir);
    if (bundleDir !== sourceDir) writeSidecars(sourceDir);
  }

  // Self-verify the packed bundle end-to-end before returning
  await verifyArtifactBundle(kind, bundleDir, {
    ...identityOptions,
    expectedRepo: trustOptions?.expectedRepo,
    requireCiProvenance: provenance.ci,
    skipWasmInstantiate: params.skipWasmInstantiate
  });

  return manifest;
}

export async function verifyArtifactBundle(
  kind: ArtifactKind,
  dir: string,
  options: VerifyOptions = {}
): Promise<{ identity: ArtifactIdentity; manifest: ArtifactManifest }> {
  const bundleDir = resolve(dir);
  if (!existsSync(bundleDir)) {
    throw new Error(`missing_artifact_dir: ${bundleDir} does not exist`);
  }

  const manifestPath = join(bundleDir, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(`missing_manifest: ${manifestPath} does not exist`);
  }

  let manifest: ArtifactManifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as ArtifactManifest;
  } catch (err) {
    throw new Error(`corrupt_manifest_json: ${(err as Error).message}`);
  }

  if (manifest.schemaVersion !== ENGINE_CACHE_SCHEMA_VERSION) {
    throw new Error(
      `schema_version_mismatch: expected ${ENGINE_CACHE_SCHEMA_VERSION}, got ${String(manifest.schemaVersion)}`
    );
  }
  if (manifest.artifactKind !== kind) {
    throw new Error(
      `artifact_kind_mismatch: expected ${kind}, got ${String(manifest.artifactKind)}`
    );
  }

  const expectedRepo =
    options.expectedRepo ?? options.env?.MESA_EXPECTED_REPO ?? DEFAULT_EXPECTED_REPO;
  if (!manifest.provenance || manifest.provenance.trustedContext !== true) {
    throw new Error('untrusted_provenance: manifest.provenance.trustedContext is not true');
  }
  if (
    manifest.provenance.repository !== expectedRepo ||
    manifest.provenance.headRepoFullName !== expectedRepo
  ) {
    throw new Error(
      `untrusted_provenance: expected repo ${expectedRepo}, got repo=${String(manifest.provenance.repository)} headRepo=${String(manifest.provenance.headRepoFullName)}`
    );
  }
  if (manifest.provenance.event === 'pull_request_target') {
    throw new Error('untrusted_provenance: pull_request_target artifacts are never accepted');
  }
  if (options.requireCiProvenance && manifest.provenance.ci !== true) {
    throw new Error('untrusted_provenance: local non-CI manifest rejected when requireCiProvenance=true');
  }
  if (options.requireMainRef && manifest.provenance.ref !== 'refs/heads/main') {
    throw new Error(
      `untrusted_provenance: expected refs/heads/main, got ${String(manifest.provenance.ref)}`
    );
  }

  // Also ensure the current runtime context is trusted if running in CI
  const runtimeTrust = evaluateTrustContext({
    expectedRepo,
    env: options.env
  });
  if (runtimeTrust.ci && !runtimeTrust.trustedContext) {
    throw new Error(
      `untrusted_runtime_context: refusing to certify cached artifact in untrusted context (headRepo=${runtimeTrust.headRepoFullName}, event=${runtimeTrust.event})`
    );
  }

  const expectedIdentity = computeArtifactIdentity(kind, options);
  if (manifest.inputs?.phasePinCommit !== expectedIdentity.phasePinCommit) {
    throw new Error(
      `phase_pin_mismatch: manifest has ${String(manifest.inputs?.phasePinCommit)}, workspace requires ${expectedIdentity.phasePinCommit}`
    );
  }
  if (manifest.inputs?.cargoLockSha256 !== expectedIdentity.cargoLockSha256) {
    throw new Error(
      `cargo_lock_mismatch: manifest has ${String(manifest.inputs?.cargoLockSha256)}, workspace requires ${expectedIdentity.cargoLockSha256}`
    );
  }
  if (manifest.inputKey !== expectedIdentity.inputKey) {
    throw new Error(
      `input_key_mismatch: manifest has ${String(manifest.inputKey)}, workspace requires ${expectedIdentity.inputKey}`
    );
  }
  if (manifest.cacheKey !== expectedIdentity.cacheKey) {
    throw new Error(
      `cache_key_mismatch: manifest has ${String(manifest.cacheKey)}, workspace requires ${expectedIdentity.cacheKey}`
    );
  }
  if (!manifest.compiler?.rustcVerbose?.startsWith('rustc ')) {
    throw new Error('invalid_compiler_metadata: rustcVerbose missing or malformed');
  }

  if (!Array.isArray(manifest.outputs) || manifest.outputs.length === 0) {
    throw new Error('empty_outputs: manifest declares 0 outputs');
  }

  const requiredFiles = expectedOutputFilesForKind(kind);
  const declaredPaths = new Set(manifest.outputs.map((o) => o.path));
  for (const reqFile of requiredFiles) {
    if (!declaredPaths.has(reqFile)) {
      throw new Error(`missing_required_output_in_manifest: ${reqFile}`);
    }
  }

  for (const entry of manifest.outputs) {
    if (!entry.path || entry.path.includes('..') || entry.path.startsWith('/')) {
      throw new Error(`unsafe_output_path: ${String(entry.path)}`);
    }
    const filePath = join(bundleDir, entry.path);
    if (!existsSync(filePath)) {
      throw new Error(`missing_output_file: ${entry.path}`);
    }
    const bytes = readFileSync(filePath);
    if (bytes.byteLength !== entry.bytes) {
      throw new Error(
        `size_mismatch for ${entry.path}: expected ${entry.bytes} B, got ${bytes.byteLength} B`
      );
    }
    const actualSha = sha256Hex(bytes);
    if (actualSha !== entry.sha256) {
      throw new Error(
        `sha256_mismatch for ${entry.path}: expected ${entry.sha256}, got ${actualSha}`
      );
    }
    if (entry.executable) {
      chmodSync(filePath, 0o755);
    }
  }

  if (kind === 'wasm-prod') {
    // Also validate legacy sidecars if present
    const shaSidecar = join(bundleDir, 'mtg_engine_wasm.wasm.sha256');
    if (existsSync(shaSidecar)) {
      const sidecarHash = readFileSync(shaSidecar, 'utf8').trim().split(/\s+/)[0];
      if (sidecarHash !== manifest.outputs[0]!.sha256) {
        throw new Error('sidecar_sha256_mismatch: mtg_engine_wasm.wasm.sha256 disagrees with manifest');
      }
    }
    const wasmBytes = readFileSync(join(bundleDir, 'mtg_engine_wasm.wasm'));
    await verifyWasmBinaryContract(wasmBytes, 'wasm-prod', {
      skipInstantiate: options.skipWasmInstantiate
    });
  } else if (kind === 'wasm-e2e') {
    const wasmBytes = readFileSync(join(bundleDir, 'mtg_engine_wasm_e2e.wasm'));
    await verifyWasmBinaryContract(wasmBytes, 'wasm-e2e', {
      skipInstantiate: options.skipWasmInstantiate
    });
  } else if (kind === 'native-bins') {
    for (const entry of manifest.outputs) {
      verifyNativeExecutable(join(bundleDir, entry.path), expectedIdentity.hostPlatform);
    }
  } else if (kind === 'game-scenario-fixtures') {
    verifyScenarioFixturesDir(bundleDir);
  }

  return { identity: expectedIdentity, manifest };
}

export function installVerifiedBundle(
  manifest: ArtifactManifest,
  bundleDir: string,
  installDir: string
): void {
  const srcRoot = resolve(bundleDir);
  const dstRoot = resolve(installDir);
  if (srcRoot === dstRoot) return;

  rmSync(dstRoot, { recursive: true, force: true });
  mkdirSync(dstRoot, { recursive: true });

  for (const entry of manifest.outputs) {
    const srcFile = join(srcRoot, entry.path);
    const dstFile = join(dstRoot, entry.path);
    mkdirSync(dirname(dstFile), { recursive: true });
    copyFileSync(srcFile, dstFile);
    if (entry.executable) {
      chmodSync(dstFile, 0o755);
    }
  }

  copyFileSync(join(srcRoot, 'manifest.json'), join(dstRoot, 'manifest.json'));
  if (manifest.artifactKind === 'wasm-prod') {
    const wasmOut = manifest.outputs[0]!;
    writeFileSync(
      join(dstRoot, 'mtg_engine_wasm.wasm.sha256'),
      `${wasmOut.sha256}  static/wasm/mtg_engine_wasm.wasm\n`
    );
    writeFileSync(
      join(dstRoot, 'Cargo.lock.sha256'),
      `${manifest.inputs.cargoLockSha256}  Cargo.lock\n`
    );
    writeFileSync(join(dstRoot, 'rustc-version.txt'), `${manifest.compiler.rustcVerbose}\n`);
  }
}

export async function restoreOrPrepareBuild(params: {
  kind: ArtifactKind;
  bundleDir: string;
  installDir: string;
  onCorrupt?: 'rebuild' | 'fail';
  verifyOptions?: VerifyOptions;
}): Promise<{
  hit: boolean;
  status: 'hit' | 'miss' | 'corrupt_rebuilt';
  identity: ArtifactIdentity;
  manifest?: ArtifactManifest;
  reason?: string;
}> {
  const identity = computeArtifactIdentity(params.kind, params.verifyOptions);
  const bundleDir = resolve(params.bundleDir);
  const installDir = resolve(params.installDir);
  const onCorrupt = params.onCorrupt ?? 'rebuild';

  if (!existsSync(bundleDir) || readdirSync(bundleDir).length === 0) {
    rmSync(installDir, { recursive: true, force: true });
    return { hit: false, status: 'miss', identity };
  }

  try {
    const { manifest } = await verifyArtifactBundle(params.kind, bundleDir, params.verifyOptions);
    installVerifiedBundle(manifest, bundleDir, installDir);
    return { hit: true, status: 'hit', identity, manifest };
  } catch (err) {
    const reason = (err as Error).message;
    if (onCorrupt === 'fail') {
      throw new Error(`cached bundle verification failed for ${params.kind}: ${reason}`);
    }
    rmSync(bundleDir, { recursive: true, force: true });
    rmSync(installDir, { recursive: true, force: true });
    return {
      hit: false,
      status: 'corrupt_rebuilt',
      identity,
      reason
    };
  }
}

function parseFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  if (idx === -1) return undefined;
  return argv[idx + 1];
}

function parseKind(raw: string | undefined): ArtifactKind {
  if (!raw || !(ARTIFACT_KINDS as readonly string[]).includes(raw)) {
    throw new Error(`expected --kind to be one of ${ARTIFACT_KINDS.join(', ')}; got ${String(raw)}`);
  }
  return raw as ArtifactKind;
}

function writeGithubOutput(outputPath: string | undefined, pairs: Record<string, string>): void {
  if (!outputPath) return;
  const lines = Object.entries(pairs).map(([k, v]) => `${k}=${v}`);
  appendFileSync(outputPath, lines.join('\n') + '\n');
}

async function runCli(argv: string[]): Promise<void> {
  const subcommand = argv[0];
  const ghOut = parseFlag(argv, '--github-output') ?? process.env.GITHUB_OUTPUT;

  if (subcommand === 'identity') {
    const kindArg = parseFlag(argv, '--kind') ?? 'all';
    const jsonFlag = argv.includes('--json');
    const kinds: ArtifactKind[] = kindArg === 'all' ? [...ARTIFACT_KINDS] : [parseKind(kindArg)];
    const results: Record<string, ArtifactIdentity> = {};
    const outPairs: Record<string, string> = {};

    for (const k of kinds) {
      const id = computeArtifactIdentity(k);
      results[k] = id;
      const slug = k.replace(/-/g, '_');
      outPairs[`${slug}_input_key`] = id.inputKey;
      outPairs[`${slug}_cache_key`] = id.cacheKey;
      outPairs[`phase_pin_commit`] = id.phasePinCommit;
      outPairs[`cargo_lock_sha256`] = id.cargoLockSha256;
    }

    const trust = evaluateTrustContext();
    outPairs.trusted_context = String(trust.trustedContext);
    writeGithubOutput(ghOut, outPairs);

    if (jsonFlag) {
      console.log(JSON.stringify({ trustedContext: trust.trustedContext, identities: results }, null, 2));
    } else {
      for (const id of Object.values(results)) {
        console.log(`${id.artifactKind}: inputKey=${id.inputKey} cacheKey=${id.cacheKey}`);
      }
      console.log(`trustedContext=${trust.trustedContext}`);
    }
    return;
  }

  if (subcommand === 'restore-check') {
    const kind = parseKind(parseFlag(argv, '--kind'));
    const bundleDir = parseFlag(argv, '--bundle-dir');
    const installDir = parseFlag(argv, '--install-to');
    const onCorrupt = (parseFlag(argv, '--on-corrupt') ?? 'rebuild') as 'rebuild' | 'fail';
    const requireCi = argv.includes('--require-ci');
    if (!bundleDir || !installDir) {
      throw new Error('restore-check requires --bundle-dir <dir> and --install-to <dir>');
    }

    const result = await restoreOrPrepareBuild({
      kind,
      bundleDir,
      installDir,
      onCorrupt,
      verifyOptions: { requireCiProvenance: requireCi }
    });

    const slug = kind.replace(/-/g, '_');
    writeGithubOutput(ghOut, {
      [`${slug}_hit`]: String(result.hit),
      [`${slug}_status`]: result.status,
      [`${slug}_input_key`]: result.identity.inputKey
    });

    if (result.status === 'hit') {
      const totalBytes = result.manifest!.outputs.reduce((acc, o) => acc + o.bytes, 0);
      const summary = `${kind} HIT key=${result.identity.inputKey.slice(0, 16)} outputs=${result.manifest!.outputs.length} bytes=${totalBytes}`;
      console.log(summary);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(`::notice title=Engine Cache (${kind})::${summary}`);
      }
    } else if (result.status === 'corrupt_rebuilt') {
      const warn = `${kind} CORRUPT/INVALID (${result.reason}); purged and scheduled clean rebuild`;
      console.warn(warn);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(`::warning title=Engine Cache (${kind})::${warn}`);
      }
    } else {
      const miss = `${kind} MISS key=${result.identity.inputKey.slice(0, 16)}`;
      console.log(miss);
      if (process.env.GITHUB_ACTIONS === 'true') {
        console.log(`::notice title=Engine Cache (${kind})::${miss}`);
      }
    }
    return;
  }

  if (subcommand === 'pack') {
    const kind = parseKind(parseFlag(argv, '--kind'));
    const sourceDir = parseFlag(argv, '--source-dir');
    const bundleDir = parseFlag(argv, '--bundle-dir');
    if (!sourceDir || !bundleDir) {
      throw new Error('pack requires --source-dir <dir> and --bundle-dir <dir>');
    }
    const manifest = await packArtifactBundle({ kind, sourceDir, bundleDir });
    const totalBytes = manifest.outputs.reduce((acc, o) => acc + o.bytes, 0);
    console.log(
      `packed ${kind}: inputKey=${manifest.inputKey} outputs=${manifest.outputs.length} bytes=${totalBytes}`
    );
    return;
  }

  if (subcommand === 'verify') {
    const kind = parseKind(parseFlag(argv, '--kind'));
    const dir = parseFlag(argv, '--dir');
    const requireCi = argv.includes('--require-ci');
    const requireMain = argv.includes('--require-main');
    if (!dir) {
      throw new Error('verify requires --dir <dir>');
    }
    const { identity, manifest } = await verifyArtifactBundle(kind, dir, {
      requireCiProvenance: requireCi,
      requireMainRef: requireMain
    });
    const totalBytes = manifest.outputs.reduce((acc, o) => acc + o.bytes, 0);
    console.log(
      `verified ${kind}: inputKey=${identity.inputKey} outputs=${manifest.outputs.length} bytes=${totalBytes}`
    );
    return;
  }

  throw new Error(
    `unknown subcommand "${String(subcommand)}"; expected identity | restore-check | pack | verify`
  );
}

if (import.meta.main) {
  runCli(process.argv.slice(2)).catch((err) => {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`engine-cache error: ${message}`);
    if (process.env.GITHUB_ACTIONS === 'true') {
      console.log(`::error title=Engine Artifact Verification::${message.replace(/\r?\n/g, ' ')}`);
    }
    process.exit(1);
  });
}
