import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('Phase Mirror capture campaign accounting', () => {
  test('fixed synthetic game is pinned and altered fixture bytes fail closed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-fixed-game-'));
    mkdirSync(join(dir, 'tests/e2e/fixtures'), { recursive: true });
    mkdirSync(join(dir, 'docs'), { recursive: true });
    for (const name of ['mirror-developed.json', 'mirror-developed-provenance.json']) {
      copyFileSync(resolve('tests/e2e/fixtures', name), join(dir, 'tests/e2e/fixtures', name));
    }
    copyFileSync(resolve('docs/PHASE-UPSTREAM-PIN.json'), join(dir, 'docs/PHASE-UPSTREAM-PIN.json'));
    const run = () => spawnSync('node', [resolve('scripts/phase-mirror/verify-fixed-fixture.mjs')], { cwd: dir, encoding: 'utf8' });
    expect(run().status).toBe(0);
    const provenanceFile = join(dir, 'tests/e2e/fixtures/mirror-developed-provenance.json');
    const originalProvenance = readFileSync(provenanceFile, 'utf8');
    const forged = JSON.parse(originalProvenance);
    forged.pin = JSON.parse(readFileSync(join(dir, 'docs/PHASE-UPSTREAM-PIN.json'), 'utf8')).commit;
    writeFileSync(provenanceFile, JSON.stringify(forged));
    expect(run().status).not.toBe(0); // A historic fixture cannot be relabelled as the current pin.
    writeFileSync(provenanceFile, originalProvenance);
    const file = join(dir, 'tests/e2e/fixtures/mirror-developed.json');
    writeFileSync(file, readFileSync(file, 'utf8') + ' ');
    expect(run().status).not.toBe(0);
    const campaign = readFileSync(resolve('scripts/phase-mirror/campaign-ci.sh'), 'utf8');
    expect(campaign).toContain('node scripts/phase-mirror/generate-developed.mjs');
    expect(campaign).toContain('node scripts/phase-mirror/verify-fixed-fixture.mjs');
    expect(campaign).toContain('export PHASE_DEVELOPED_FIXTURE="$PWD/tests/e2e/fixtures/mirror-developed.json"');
  });

  test('four-attacker synthetic game retains its actual origin and rejects tampering', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-four-game-'));
    mkdirSync(join(dir, 'tests/e2e/fixtures'), { recursive: true });
    for (const name of ['mirror-developed-four.json', 'mirror-developed-four-provenance.json']) {
      copyFileSync(resolve('tests/e2e/fixtures', name), join(dir, 'tests/e2e/fixtures', name));
    }
    const run = () => spawnSync('node', [resolve('scripts/phase-mirror/verify-developed-four.mjs')], { cwd: dir, encoding: 'utf8' });
    expect(run().status).toBe(0);
    const provenanceFile = join(dir, 'tests/e2e/fixtures/mirror-developed-four-provenance.json');
    const original = readFileSync(provenanceFile, 'utf8');
    const forged = JSON.parse(original);
    forged.pin = '0000000000000000000000000000000000000000';
    writeFileSync(provenanceFile, JSON.stringify(forged));
    expect(run().status).not.toBe(0);
    writeFileSync(provenanceFile, original);
    const file = join(dir, 'tests/e2e/fixtures/mirror-developed-four.json');
    writeFileSync(file, readFileSync(file, 'utf8') + ' ');
    expect(run().status).not.toBe(0);
  });

  test('requires all captures and rejects mixed candidates and altered pixels', () => {
    const dir = mkdtempSync(join(tmpdir(), 'mesa-campaign-'));
    const bin = join(dir, 'bin'); mkdirSync(bin);
    for (const command of ['identify', 'compare', 'convert']) {
      const file = join(bin, command);
      writeFileSync(file, `#!/usr/bin/env node
const path=require('path'), cmd=path.basename(process.argv[1]), args=process.argv.slice(2);
const file=args.find(a=>a.endsWith('.png'));
if(cmd==='identify'){const m=file.match(/(\\d+)x(\\d+)-/);process.stdout.write(m[1]+' '+m[2]);}
if(cmd==='compare'){process.stderr.write('123 (0.123)');process.exit(1);}
if(cmd==='convert'){const m=file.match(/(\\d+)x(\\d+)-/);process.stdout.write(Buffer.alloc(Number(m[1])*Number(m[2])*3,file.includes('-phase.png')?0:255));}
`);
      chmodSync(file, 0o755);
    }
    const root = join(dir, 'captures');
    const reports: string[] = [];
    for (const scene of ['developed', 'sacrifice']) for (const theme of ['dark', 'light']) {
      const folder = join(root, `${scene}-${theme}`); mkdirSync(folder, { recursive: true });
      const rows = [];
      for (const [width, height] of [[1440, 900], [390, 844], [320, 844]]) {
        const imageSha256 = [];
        for (const side of ['phase', 'mesa']) {
          const bytes = Buffer.from(`${scene}-${theme}-${width}-${side}`);
          writeFileSync(join(folder, `${width}x${height}-${side}.png`), bytes);
          imageSha256.push(createHash('sha256').update(bytes).digest('hex'));
        }
        rows.push({ viewport: { width, height }, status: 'captured', imageSha256, publicDifferences: [], phaseGroups: [{ creatures: [[7]] }], mesaGroups: [{ creatures: [[7]] }], geometry: { phase: { 7: { cx: 0.5 } }, mesa: { 7: { cx: 0.6 } }, matched: 1, total: 1, missing: [], visibilityMismatches: 0, centerHitMismatches: 0 } });
      }
      const report = { pin: 'pin', phaseWasmSha256: 'phase', phaseReferenceRun: 'run', mesaCommit: 'head', mesaTree: 'tree', workspaceSha256: 'source', mesaWasmSha256: 'wasm', mesaWasmInputKey: 'input', browser: 'browser', runtime: { node: 'node' }, mesaDirty: false, sourceChanged: false, fixtureChanged: false, fixtureSha256: scene, fixtureSha256After: scene, wasmBaseline: 'working tree', measurement: { theme, artwork: 'blocked' }, rows };
      const file = join(folder, 'report.json'); writeFileSync(file, JSON.stringify(report)); reports.push(file);
    }
    const run = () => spawnSync('node', [resolve('scripts/phase-mirror/campaign-summary.mjs'), root, join(dir, 'output')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    const complete = run();
    expect(complete.status).toBe(0);
    const summary = JSON.parse(readFileSync(join(dir, 'output', 'summary.json'), 'utf8'));
    expect(summary.aggregate.count).toBe(12);
    expect(summary.aggregate.median).toBe(0.123);
    expect(summary.aggregate.worstCell.mae).toBe(1);
    const captured = readFileSync(join(root, 'developed-dark/1440x900-phase.png'));
    expect(summary.rows[0].unredactedImageSha256[0]).toBe(createHash('sha256').update(captured).digest('hex'));
    expect(summary.rows[0].phaseGroups[0].creatures).toEqual([[7]]);
    expect(summary.rows[0].phaseGeometry['7'].cx).toBe(0.5);
    expect(summary.rows[0].mesaGeometry['7'].cx).toBe(0.6);
    const file = reports[1]!;
    const original = JSON.parse(readFileSync(file, 'utf8'));
    writeFileSync(file, JSON.stringify({ ...original, mesaCommit: 'another-commit' }));
    expect(run().status).not.toBe(0);
    writeFileSync(file, JSON.stringify({ ...original, rows: original.rows.slice(1) }));
    expect(run().status).not.toBe(0);
    writeFileSync(file, JSON.stringify(original));
    writeFileSync(join(root, 'developed-light/320x844-phase.png'), 'altered');
    expect(run().status).not.toBe(0);
  }, 30_000);
});
