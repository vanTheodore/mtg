import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

describe('Phase Mirror capture campaign accounting', () => {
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
        rows.push({ viewport: { width, height }, status: 'captured', imageSha256, publicDifferences: [], geometry: { matched: 1, total: 1, missing: [], visibilityMismatches: 0, centerHitMismatches: 0 } });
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
