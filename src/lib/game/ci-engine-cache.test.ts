import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import {
  ARTIFACT_KINDS,
  computeArtifactIdentity,
  evaluateTrustContext,
  packArtifactBundle,
  REQUIRED_SCENARIO_FIXTURES,
  restoreOrPrepareBuild,
  verifyArtifactBundle,
  verifyWasmBinaryContract
} from '../../../scripts/engine-cache.ts';
import { parseSha256sum } from '../../../scripts/install-ci-wasm.ts';

function uleb128(value: number): number[] {
  const out: number[] = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    out.push(b);
  } while (v !== 0);
  return out;
}

function sleb128BigInt(value: bigint): number[] {
  const out: number[] = [];
  let v = value;
  let more = true;
  while (more) {
    const byte = Number(v & 0x7fn);
    v >>= 7n;
    const signBit = (byte & 0x40) !== 0;
    if ((v === 0n && !signBit) || (v === -1n && signBit)) {
      more = false;
      out.push(byte);
    } else {
      out.push(byte | 0x80);
    }
  }
  return out;
}

function wasmSection(id: number, payload: number[]): number[] {
  return [id, ...uleb128(payload.length), ...payload];
}

function wasmName(str: string): number[] {
  const bytes = [...new TextEncoder().encode(str)];
  return [...uleb128(bytes.length), ...bytes];
}

/**
 * Builds a minimal, 100% spec-compliant WebAssembly module that exports
 * `memory`, `mtg_alloc`, `mtg_free`, and `mtg_request`, returning `replyJson`
 * from linear memory at offset 2048. Exercises real `WebAssembly.instantiate`!
 */
function buildMockMesaWasm(replyJson: string, initialPages = 256): Uint8Array {
  const replyBytes = [...new TextEncoder().encode(replyJson)];
  const replyOffset = 2048;
  const packedReturn = (BigInt(replyOffset) << 32n) | BigInt(replyBytes.length);

  // Section 1: Type
  // t0: (i32) -> (i32)
  // t1: (i32, i32) -> ()
  // t2: (i32, i32, i32) -> (i64)
  const typePayload = [
    3,
    0x60, 1, 0x7f, 1, 0x7f,
    0x60, 2, 0x7f, 0x7f, 0,
    0x60, 3, 0x7f, 0x7f, 0x7f, 1, 0x7e
  ];

  // Section 3: Function -> [0, 1, 2]
  const funcPayload = [3, 0, 1, 2];

  // Section 5: Memory -> 1 memory, flags=0 (no max), initialPages
  const memPayload = [1, 0x00, ...uleb128(initialPages)];

  // Section 7: Export
  const exportsList = [
    [...wasmName('memory'), 0x02, 0],
    [...wasmName('mtg_alloc'), 0x00, 0],
    [...wasmName('mtg_free'), 0x00, 1],
    [...wasmName('mtg_request'), 0x00, 2]
  ];
  const exportPayload = [exportsList.length, ...exportsList.flat()];

  // Section 10: Code
  const body0 = [0, 0x41, ...sleb128BigInt(1024n), 0x0b]; // i32.const 1024; end
  const body1 = [0, 0x0b]; // end
  const body2 = [0, 0x42, ...sleb128BigInt(packedReturn), 0x0b]; // i64.const packed; end
  const codePayload = [
    3,
    ...uleb128(body0.length), ...body0,
    ...uleb128(body1.length), ...body1,
    ...uleb128(body2.length), ...body2
  ];

  // Section 11: Data -> 1 active segment at i32.const 2048
  const dataPayload = [
    1,
    0x00,
    0x41, ...sleb128BigInt(BigInt(replyOffset)), 0x0b,
    ...uleb128(replyBytes.length),
    ...replyBytes
  ];

  return new Uint8Array([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    ...wasmSection(1, typePayload),
    ...wasmSection(3, funcPayload),
    ...wasmSection(5, memPayload),
    ...wasmSection(7, exportPayload),
    ...wasmSection(10, codePayload),
    ...wasmSection(11, dataPayload)
  ]);
}

function buildMockElfBinary(tag: string): Uint8Array {
  const tail = new TextEncoder().encode(`mesa-native-bin:${tag}:${'x'.repeat(64)}`);
  const out = new Uint8Array(4 + tail.byteLength);
  out.set([0x7f, 0x45, 0x4c, 0x46], 0);
  out.set(tail, 4);
  return out;
}

const tempDirs: string[] = [];
afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function writeRel(root: string, rel: string, content: string | Uint8Array): void {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

function createSyntheticWorkspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'mesa-ca-ws-'));
  tempDirs.push(root);

  const pin = {
    version: '0.136.0',
    commit: '35a7946e62996dfb3d10de8a61f7bbe4bca52191',
    sourceSha256: 'a'.repeat(64),
    trees: [{ source: 'crates/engine', local: 'crates/phase-engine', sha256: 'b'.repeat(64) }]
  };
  writeRel(root, 'docs/PHASE-UPSTREAM-PIN.json', JSON.stringify(pin, null, 2));
  writeRel(root, 'Cargo.toml', '[workspace]\nmembers = ["crates/mtg-engine-wasm"]\n');
  writeRel(root, 'Cargo.lock', 'version = 4\n[[package]]\nname = "phase-engine"\nversion = "0.136.0"\n');
  writeRel(root, '.cargo/config.toml', '[build]\n');
  writeRel(root, 'crates/phase-ast/Cargo.toml', '[package]\nname = "phase-ast"\n');
  writeRel(root, 'crates/phase-ast/build.rs', 'fn main() {}\n');
  writeRel(root, 'crates/phase-ast/src/lib.rs', 'pub struct Ast;\n');
  writeRel(root, 'crates/phase-ast/data/known-tokens.toml', 'tokens = []\n');
  writeRel(root, 'crates/phase-parser/Cargo.toml', '[package]\nname = "phase-parser"\n');
  writeRel(root, 'crates/phase-parser/src/lib.rs', 'pub struct Parser;\n');
  writeRel(root, 'crates/phase-engine/Cargo.toml', '[package]\nname = "phase-engine"\n');
  writeRel(root, 'crates/phase-engine/src/lib.rs', 'pub struct Engine;\n');
  writeRel(root, 'crates/phase-engine/data/basic-land-art-v1.json', '{}');
  writeRel(root, 'crates/phase-engine/tests/fixtures/integration_cards/a.jsonl', '{"name":"Card"}\n');
  writeRel(root, 'data/bracket_lists.json', '{}');
  writeRel(root, 'crates/mtg-engine-wasm/Cargo.toml', '[package]\nname = "mtg-engine-wasm"\n');
  writeRel(root, 'crates/mtg-engine-wasm/src/lib.rs', 'pub fn bridge() -> u32 { 1 }\n');
  writeRel(root, 'crates/mtg-engine-wasm/src/bin/parity.rs', 'fn main() {}\n');
  writeRel(root, 'crates/mtg-engine-wasm/src/bin/scenarios.rs', 'fn main() {}\n');
  writeRel(root, 'crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs', 'fn main() {}\n');
  writeRel(root, 'crates/mtg-engine-wasm/src/bin/provenance/mod.rs', 'pub const PIN: &str = "0.136.0";\n');
  writeRel(root, 'scripts/build-engine.ts', '// build-engine\n');
  writeRel(root, 'scripts/optimize-wasm.ts', '// optimize-wasm\n');
  writeRel(root, 'scripts/build-native-bins.ts', '// build-native-bins\n');
  writeRel(root, 'scripts/e2e-scenarios.ts', '// e2e-scenarios\n');
  writeRel(root, 'scripts/derive-combat-fixtures.ts', '// derive-combat-fixtures\n');
  writeRel(root, 'static/data/cards.json', '{"cards":[]}');
  writeRel(root, 'fixtures/adapter-contract/sample.json', '{}');
  writeRel(root, 'src/routes/arena.css', '.board { color: #fff; }\n');
  writeRel(root, 'src/lib/game/session.svelte.ts', 'export const x = 1;\n');

  return root;
}

const COMPILER_STUB = {
  rustcVerbose: 'rustc 1.87.0-nightly (35a7946e6 2025-03-01)',
  cargoVersion: 'cargo 1.87.0-nightly (2025-03-01)'
};

const TRUSTED_CI_ENV = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: 'vanTheodore/mtg',
  GITHUB_EVENT_NAME: 'pull_request',
  MESA_HEAD_REPO_FULL_NAME: 'vanTheodore/mtg',
  GITHUB_WORKFLOW: 'Mesa CI',
  GITHUB_RUN_ID: '999999',
  GITHUB_REF: 'refs/pull/82/merge',
  GITHUB_SHA: '1c4e6dcb7154a4f78a559b0b8c6248685675beac'
};

describe('Content-addressed engine artifacts & mandatory invalidation/corruption experiments', () => {
  test('real repository computes 4 distinct cryptographic identities without mutating the productive pin', () => {
    const pinBefore = readFileSync('docs/PHASE-UPSTREAM-PIN.json', 'utf8');
    const ids = ARTIFACT_KINDS.map((kind) => computeArtifactIdentity(kind));
    const uniqueInputKeys = new Set(ids.map((i) => i.inputKey));
    const uniqueCacheKeys = new Set(ids.map((i) => i.cacheKey));
    expect(uniqueInputKeys.size).toBe(4);
    expect(uniqueCacheKeys.size).toBe(4);
    for (const id of ids) {
      expect(id.inputKey).toMatch(/^[0-9a-f]{64}$/);
      // UP-141: fourth real TECH-CI pin change — the productive pin moved from
      // a6c30f16 to 3a8a5db3 and the declared workspace version did NOT move
      // (0.139.0 on both sides). That is exactly the case the commit field
      // exists for: upstream's 0.139.0 release branch kept its version string
      // while eleven commits changed the engine, so a version-derived identity
      // would have served a stale cached artifact under a green build.
      //
      // UP-142: fifth pin change, 3a8a5db3 → 37c8625b with the version moving
      // 0.139.0 → 0.140.0. Both fields now move together, which is the ordinary
      // case; the commit stays the load-bearing one because a version bump on
      // the far side is not a promise that the tree changed, nor that it did not.
      expect(id.phasePinCommit).toBe('37c8625b6ef54413a9643d3a291708ad13b49fd8');
      expect(id.phasePinVersion).toBe('0.140.0');
    }
    expect(readFileSync('docs/PHASE-UPSTREAM-PIN.json', 'utf8')).toBe(pinBefore);
  });

  test('Exp 3 & 4: CSS-only and TypeScript-only modifications preserve all 4 engine identities 100%', () => {
    const ws = createSyntheticWorkspace();
    const baseline = Object.fromEntries(
      ARTIFACT_KINDS.map((k) => [k, computeArtifactIdentity(k, { root: ws }).inputKey])
    );

    // Exp 3: CSS-only edit
    writeRel(ws, 'src/routes/arena.css', '.board { color: #00ff99; gap: 8px; }\n');
    for (const k of ARTIFACT_KINDS) {
      expect(computeArtifactIdentity(k, { root: ws }).inputKey).toBe(baseline[k]);
    }

    // Exp 4: TypeScript/Svelte/Playwright-only edit
    writeRel(ws, 'src/lib/game/session.svelte.ts', 'export const x = 42;\n');
    writeRel(ws, 'tests/e2e/new-ui.spec.ts', 'export {};\n');
    for (const k of ARTIFACT_KINDS) {
      expect(computeArtifactIdentity(k, { root: ws }).inputKey).toBe(baseline[k]);
    }
  });

  test('Exp 5, 6, 7 & 8: Rust sources, Cargo.lock, Phase pin (isolated temp), and GameScenario generator invalidate exact target identities', () => {
    const ws = createSyntheticWorkspace();
    const snapshot = () =>
      Object.fromEntries(
        ARTIFACT_KINDS.map((k) => [
          k,
          computeArtifactIdentity(k, { root: ws, hostPlatform: 'linux-x64' }).inputKey
        ])
      );

    const base = snapshot();

    // Exp 8: GameScenario generator change invalidates ONLY `game-scenario-fixtures`!
    writeRel(ws, 'crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs', 'fn main() { /* v2 */ }\n');
    const afterGenChange = snapshot();
    expect(afterGenChange['wasm-prod']).toBe(base['wasm-prod']);
    expect(afterGenChange['wasm-e2e']).toBe(base['wasm-e2e']);
    expect(afterGenChange['native-bins']).toBe(base['native-bins']);
    expect(afterGenChange['game-scenario-fixtures']).not.toBe(base['game-scenario-fixtures']);

    // Exp 5a: Native parity harness change invalidates ONLY `native-bins`!
    writeRel(ws, 'crates/mtg-engine-wasm/src/bin/parity.rs', 'fn main() { /* seed tweak */ }\n');
    const afterParityChange = snapshot();
    expect(afterParityChange['wasm-prod']).toBe(afterGenChange['wasm-prod']);
    expect(afterParityChange['wasm-e2e']).toBe(afterGenChange['wasm-e2e']);
    expect(afterParityChange['game-scenario-fixtures']).toBe(afterGenChange['game-scenario-fixtures']);
    expect(afterParityChange['native-bins']).not.toBe(afterGenChange['native-bins']);

    // Exp 5b: Rust bridge / Phase source change invalidates ALL 4 identities!
    writeRel(ws, 'crates/mtg-engine-wasm/src/lib.rs', 'pub fn bridge() -> u32 { 2 }\n');
    const afterRustChange = snapshot();
    for (const k of ARTIFACT_KINDS) {
      expect(afterRustChange[k]).not.toBe(afterParityChange[k]);
    }

    // Exp 6: Cargo.lock change invalidates ALL 4 identities!
    writeRel(
      ws,
      'Cargo.lock',
      'version = 4\n[[package]]\nname = "phase-engine"\nversion = "0.136.0"\nchecksum = "changed"\n'
    );
    const afterLockChange = snapshot();
    for (const k of ARTIFACT_KINDS) {
      expect(afterLockChange[k]).not.toBe(afterRustChange[k]);
    }

    // Exp 7: Phase pin change (in isolated temp workspace; productive pin untouched) invalidates ALL 4 identities!
    writeRel(
      ws,
      'docs/PHASE-UPSTREAM-PIN.json',
      JSON.stringify(
        {
          version: '0.138.0',
          commit: '93e91574f4bd03974a0e90fdeb0724beb1cb3f9b',
          sourceSha256: 'c'.repeat(64),
          trees: [{ source: 'crates/engine', local: 'crates/phase-engine', sha256: 'd'.repeat(64) }]
        },
        null,
        2
      )
    );
    const afterPinChange = snapshot();
    for (const k of ARTIFACT_KINDS) {
      expect(afterPinChange[k]).not.toBe(afterLockChange[k]);
    }
  });

  test('Exp 12: the combat fixture derivation invalidates ONLY the GameScenario fixture identity', () => {
    const ws = createSyntheticWorkspace();
    const snapshot = () =>
      Object.fromEntries(
        ARTIFACT_KINDS.map((k) => [
          k,
          computeArtifactIdentity(k, { root: ws, hostPlatform: 'linux-x64' }).inputKey
        ])
      );

    const base = snapshot();
    writeRel(ws, 'scripts/derive-combat-fixtures.ts', '// derive-combat-fixtures v2\n');
    const derived = snapshot();

    // The derived fixtures are part of the fixture bundle and of nothing else:
    // production WASM, E2E WASM and the native binaries must stay identical, so
    // a documentation-sized change never triggers a Rust rebuild downstream.
    expect(derived['game-scenario-fixtures']).not.toBe(base['game-scenario-fixtures']);
    expect(derived['wasm-prod']).toBe(base['wasm-prod']);
    expect(derived['wasm-e2e']).toBe(base['wasm-e2e']);
    expect(derived['native-bins']).toBe(base['native-bins']);

    // And the generator itself keeps its own, separate effect.
    writeRel(ws, 'crates/mtg-engine-wasm/src/bin/e2e_scenarios.rs', 'fn main() { /* v3 */ }\n');
    const generated = snapshot();
    expect(generated['game-scenario-fixtures']).not.toBe(derived['game-scenario-fixtures']);
    expect(generated['wasm-prod']).toBe(derived['wasm-prod']);
  });

  test('Exp 1, 2, 9, 10 & 11: Cold build -> warm restore -> prod/E2E separation -> corrupt/missing artifact fail-closed & clean rebuild', async () => {
    const ws = createSyntheticWorkspace();
    const idOpts = { root: ws, env: TRUSTED_CI_ENV, hostPlatform: 'linux-x64' };
    const trustOpts = { env: TRUSTED_CI_ENV, expectedRepo: 'vanTheodore/mtg' };

    const prodSrc = join(ws, 'build-src/wasm-prod');
    const prodCache = join(ws, 'cache/wasm-prod');
    const prodInstall = join(ws, 'static/wasm');
    const e2eSrc = join(ws, 'build-src/wasm-e2e');
    const e2eCache = join(ws, 'cache/wasm-e2e');

    // Exp 1 (Cold cache miss): bundleDir does not exist -> status = 'miss'
    const coldCheck = await restoreOrPrepareBuild({
      kind: 'wasm-prod',
      bundleDir: prodCache,
      installDir: prodInstall,
      verifyOptions: { ...idOpts, requireCiProvenance: true }
    });
    expect(coldCheck.hit).toBe(false);
    expect(coldCheck.status).toBe('miss');

    // Pack valid prod WASM (op 5 returns "unknown operation") & E2E WASM (op 5 returns "scenario payload:...")
    const prodWasmBytes = buildMockMesaWasm('{"ok":false,"error":"unknown operation"}', 256);
    const e2eWasmBytes = buildMockMesaWasm('{"ok":false,"error":"scenario payload: missing id"}', 256);
    writeRel(ws, 'build-src/wasm-prod/mtg_engine_wasm.wasm', prodWasmBytes);
    writeRel(ws, 'build-src/wasm-e2e/mtg_engine_wasm_e2e.wasm', e2eWasmBytes);

    await packArtifactBundle({
      kind: 'wasm-prod',
      sourceDir: prodSrc,
      bundleDir: prodCache,
      identityOptions: idOpts,
      trustOptions: trustOpts,
      compilerMetadata: COMPILER_STUB
    });
    await packArtifactBundle({
      kind: 'wasm-e2e',
      sourceDir: e2eSrc,
      bundleDir: e2eCache,
      identityOptions: idOpts,
      trustOptions: trustOpts,
      compilerMetadata: COMPILER_STUB
    });

    // Exp 2 (Warm cache hit): restores verified binary + legacy sidecars without Rust build
    const warmCheck = await restoreOrPrepareBuild({
      kind: 'wasm-prod',
      bundleDir: prodCache,
      installDir: prodInstall,
      verifyOptions: { ...idOpts, requireCiProvenance: true }
    });
    expect(warmCheck.hit).toBe(true);
    expect(warmCheck.status).toBe('hit');
    // Cross-contract check: both cached bundle and installed static/wasm directory satisfy scripts/install-ci-wasm.ts
    for (const dir of [prodCache, prodInstall]) {
      const wasmHash = parseSha256sum(
        readFileSync(join(dir, 'mtg_engine_wasm.wasm.sha256'), 'utf8'),
        'static/wasm/mtg_engine_wasm.wasm'
      );
      const cargoHash = parseSha256sum(
        readFileSync(join(dir, 'Cargo.lock.sha256'), 'utf8'),
        'Cargo.lock'
      );
      expect(wasmHash).toBe(warmCheck.manifest!.outputs[0]!.sha256);
      expect(cargoHash).toBe(warmCheck.identity.cargoLockSha256);
    }

    // Exp 11 (Prod / E2E separation):
    // 1. Direct WASM contract rejects E2E binary when verifying as prod, and rejects prod binary when verifying as E2E!
    await expect(verifyWasmBinaryContract(e2eWasmBytes, 'wasm-prod')).rejects.toThrow(
      /prod WASM separation violation/
    );
    await expect(verifyWasmBinaryContract(prodWasmBytes, 'wasm-e2e')).rejects.toThrow(
      /e2e WASM separation violation/
    );
    // 2. WASM stack-guard check rejects binaries with < 256 initial linear memory pages!
    const undersizedStackWasm = buildMockMesaWasm('{"ok":false,"error":"unknown operation"}', 32);
    await expect(verifyWasmBinaryContract(undersizedStackWasm, 'wasm-prod')).rejects.toThrow(
      /initial linear memory too small/
    );
    // 3. Passing E2E bundle directory to `verifyArtifactBundle('wasm-prod', ...)` fails closed!
    await expect(
      verifyArtifactBundle('wasm-prod', e2eCache, { ...idOpts, requireCiProvenance: true })
    ).rejects.toThrow(/artifact_kind_mismatch/);

    // Exp 9 (Corrupt artifact): flip 1 byte in cached `mtg_engine_wasm.wasm`
    const cachedWasmPath = join(prodCache, 'mtg_engine_wasm.wasm');
    const tampered = new Uint8Array(readFileSync(cachedWasmPath));
    tampered[tampered.length - 1]! ^= 0xff;
    writeFileSync(cachedWasmPath, tampered);

    // Consumer gate (`onCorrupt: 'fail'` / `verifyArtifactBundle`) fails closed!
    await expect(
      verifyArtifactBundle('wasm-prod', prodCache, { ...idOpts, requireCiProvenance: true })
    ).rejects.toThrow(/sha256_mismatch/);

    // Producer job (`onCorrupt: 'rebuild'`) purges the corrupt directory and schedules a clean rebuild!
    const corruptProducerCheck = await restoreOrPrepareBuild({
      kind: 'wasm-prod',
      bundleDir: prodCache,
      installDir: prodInstall,
      onCorrupt: 'rebuild',
      verifyOptions: { ...idOpts, requireCiProvenance: true }
    });
    expect(corruptProducerCheck.hit).toBe(false);
    expect(corruptProducerCheck.status).toBe('corrupt_rebuilt');
    expect(corruptProducerCheck.reason).toContain('sha256_mismatch');

    // Exp 10 (Missing artifact): missing output file or missing directory fails closed on consumer verification!
    await expect(
      verifyArtifactBundle('wasm-prod', join(ws, 'does-not-exist'), idOpts)
    ).rejects.toThrow(/missing_artifact_dir/);

    // Repack valid native-bins and game-scenario-fixtures, then delete 1 fixture to prove missing-file detection
    const nativeSrc = join(ws, 'build-src/native-bins');
    const nativeCache = join(ws, 'cache/native-bins');
    writeRel(ws, 'build-src/native-bins/parity', buildMockElfBinary('parity'));
    writeRel(ws, 'build-src/native-bins/scenarios', buildMockElfBinary('scenarios'));
    await packArtifactBundle({
      kind: 'native-bins',
      sourceDir: nativeSrc,
      bundleDir: nativeCache,
      identityOptions: idOpts,
      trustOptions: trustOpts,
      compilerMetadata: COMPILER_STUB
    });

    const fixturesSrc = join(ws, 'build-src/fixtures');
    const fixturesCache = join(ws, 'cache/fixtures');
    for (const file of REQUIRED_SCENARIO_FIXTURES) {
      const id = file.replace(/\.json$/, '');
      writeRel(
        ws,
        `build-src/fixtures/${file}`,
        JSON.stringify({
          id,
          seed: 42,
          state: { waiting_for: { type: 'Priority' }, players: [{ id: 0 }, { id: 1 }] }
        })
      );
    }
    await packArtifactBundle({
      kind: 'game-scenario-fixtures',
      sourceDir: fixturesSrc,
      bundleDir: fixturesCache,
      identityOptions: idOpts,
      trustOptions: trustOpts,
      compilerMetadata: COMPILER_STUB
    });

    // Delete 1 of the 15 scenario JSONs -> verifyArtifactBundle fails closed!
    rmSync(join(fixturesCache, 'ward-blight.json'));
    await expect(
      verifyArtifactBundle('game-scenario-fixtures', fixturesCache, {
        ...idOpts,
        requireCiProvenance: true
      })
    ).rejects.toThrow(/missing_output_file: ward-blight\.json/);
  });

  test('Trust boundaries: fork pull_request and pull_request_target contexts are rejected fail-closed', async () => {
    const ws = createSyntheticWorkspace();
    const forkEnv = {
      ...TRUSTED_CI_ENV,
      MESA_HEAD_REPO_FULL_NAME: 'malicious-fork/mtg'
    };
    expect(evaluateTrustContext({ env: forkEnv }).trustedContext).toBe(false);

    const prTargetEnv = {
      ...TRUSTED_CI_ENV,
      GITHUB_EVENT_NAME: 'pull_request_target'
    };
    expect(evaluateTrustContext({ env: prTargetEnv }).trustedContext).toBe(false);

    writeRel(
      ws,
      'build-src/wasm-prod/mtg_engine_wasm.wasm',
      buildMockMesaWasm('{"ok":false,"error":"unknown operation"}', 256)
    );
    await expect(
      packArtifactBundle({
        kind: 'wasm-prod',
        sourceDir: join(ws, 'build-src/wasm-prod'),
        bundleDir: join(ws, 'cache/fork-attempt'),
        identityOptions: { root: ws, env: forkEnv, hostPlatform: 'linux-x64' },
        trustOptions: { env: forkEnv, expectedRepo: 'vanTheodore/mtg' },
        compilerMetadata: COMPILER_STUB
      })
    ).rejects.toThrow(/untrusted context/);
  });
});
