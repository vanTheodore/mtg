#!/usr/bin/env bun
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { ArtifactManifest } from './engine-cache.ts';
import { extractDiscoveredTests, type PlaywrightListReport } from './e2e-shard-plan.ts';

type JsonError = { message?: string; stack?: string };
type JsonResult = { status?: string; duration?: number; error?: JsonError; errors?: JsonError[] };
type JsonTest = { status?: string; projectName?: string; results?: JsonResult[] };
type JsonSpec = { title?: string; file?: string; line?: number; tests?: JsonTest[] };
type JsonSuite = { file?: string; title?: string; specs?: JsonSpec[]; suites?: JsonSuite[] };
type JsonReport = { suites?: JsonSuite[]; errors?: JsonError[]; stats?: { duration?: number } };

function parseFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '');
}

function readManifestSummary(dir: string, sourceLabel: string) {
  const manifestPath = join(resolve(dir), 'manifest.json');
  if (!existsSync(manifestPath)) {
    return {
      present: false,
      source: sourceLabel,
      artifactKind: 'unknown',
      inputKey: 'missing',
      phasePinCommit: 'unknown',
      outputsCount: 0,
      primarySha256: 'missing',
      totalBytes: 0
    };
  }
  const m = JSON.parse(readFileSync(manifestPath, 'utf8')) as ArtifactManifest;
  // A handoff/bridge manifest records a build, not the content-addressed output
  // list: publish what it does say instead of crashing the whole summary.
  const outputs = Array.isArray(m.outputs) ? m.outputs : [];
  const totalBytes = outputs.reduce((acc, o) => acc + o.bytes, 0);
  return {
    present: true,
    source: sourceLabel,
    artifactKind: m.artifactKind ?? 'unknown',
    inputKey: m.inputKey ?? 'unknown',
    phasePinCommit: m.inputs?.phasePinCommit ?? 'unknown',
    outputsCount: outputs.length,
    primarySha256: outputs[0]?.sha256 ?? 'none',
    totalBytes
  };
}

interface ExecRow {
  file: string;
  line: number;
  title: string;
  outcome: 'passed' | 'failed' | 'timedout' | 'skipped' | 'flaky';
  attempts: number;
  durationMs: number;
  diagnostics: string[];
}

function walkReport(suite: JsonSuite, inheritedFile: string, prefix: string[], out: ExecRow[]) {
  const currentFile = (suite.file ?? inheritedFile).split('\\').join('/').replace(/^(\.\/)?tests\/e2e\//, '');
  const isRoot = Boolean(suite.file) && (!inheritedFile || suite.title === suite.file);
  const nextPrefix = suite.title && !isRoot ? [...prefix, suite.title] : prefix;

  for (const spec of suite.specs ?? []) {
    const file = (spec.file ?? currentFile).split('\\').join('/').replace(/^(\.\/)?tests\/e2e\//, '');
    const title = [...nextPrefix, spec.title ?? 'sin título'].join(' › ');
    for (const t of spec.tests ?? []) {
      const results = t.results ?? [];
      const durationMs = results.reduce((acc, r) => acc + (r.duration ?? 0), 0);
      const lastStatus = (results.at(-1)?.status ?? '').toLowerCase();
      let outcome: ExecRow['outcome'];
      if (!results.length || lastStatus === 'skipped' || t.status === 'skipped') {
        outcome = 'skipped';
      } else if (lastStatus === 'timedout') {
        outcome = 'timedout';
      } else if (lastStatus === 'failed' || lastStatus === 'interrupted') {
        outcome = 'failed';
      } else if (results.length > 1) {
        outcome = 'flaky';
      } else {
        outcome = 'passed';
      }

      const diagnostics: string[] = [];
      for (const r of results) {
        const msgs = [
          r.error?.message,
          ...(r.errors ?? []).map((e) => e.message)
        ].filter((x): x is string => Boolean(x));
        for (const m of msgs) {
          const cleaned = stripAnsi(m)
            .split('\n')
            .map((l) => l.trimEnd())
            .filter(Boolean)
            .slice(0, 14)
            .join('\n');
          if (cleaned && !diagnostics.includes(cleaned)) {
            diagnostics.push(cleaned);
          }
        }
      }

      out.push({
        file,
        line: spec.line ?? 1,
        title,
        outcome,
        attempts: results.length,
        durationMs,
        diagnostics
      });
    }
  }

  for (const child of suite.suites ?? []) {
    walkReport(child, currentFile, nextPrefix, out);
  }
}

const argv = process.argv.slice(2);
const noGate = argv.includes('--no-gate');
const headSha = parseFlag(argv, '--head') ?? process.env.GITHUB_SHA ?? 'unknown';
const refName = parseFlag(argv, '--ref') ?? process.env.GITHUB_REF_NAME ?? 'unknown';
const trigger = parseFlag(argv, '--trigger') ?? process.env.GITHUB_EVENT_NAME ?? 'manual';
const mode = parseFlag(argv, '--mode') ?? 'single';
const repeatCount = Number(parseFlag(argv, '--repeat-count') ?? '1');
const workers = parseFlag(argv, '--workers') ?? '1';
const specsQuery = parseFlag(argv, '--specs') ?? '';
const grepQuery = parseFlag(argv, '--grep') ?? '';
const setupMs = Number(parseFlag(argv, '--setup-ms') ?? '0');
const runMsArg = parseFlag(argv, '--run-ms');
const discoveredPath = resolve(parseFlag(argv, '--discovered') ?? 'test-results/diagnose-discovered.json');
const reportPath = resolve(parseFlag(argv, '--report') ?? 'test-results/diagnose-report.json');
const outJsonPath = resolve(parseFlag(argv, '--out-json') ?? 'test-results/diagnostic-summary.json');
const wasmProdSource = parseFlag(argv, '--wasm-prod-source') ?? 'cache';
const wasmE2eSource = parseFlag(argv, '--wasm-e2e-source') ?? 'cache';
const fixturesSource = parseFlag(argv, '--fixtures-source') ?? 'cache';

const wasmProdInfo = readManifestSummary(
  parseFlag(argv, '--wasm-prod-dir') ?? 'static/wasm',
  wasmProdSource
);
const wasmE2eInfo = readManifestSummary(
  parseFlag(argv, '--wasm-e2e-dir') ?? 'static/wasm-e2e',
  wasmE2eSource
);
const fixturesInfo = readManifestSummary(
  parseFlag(argv, '--fixtures-dir') ?? 'static/e2e-scenarios',
  fixturesSource
);

const summaryFile = process.env.GITHUB_STEP_SUMMARY;

if (!existsSync(discoveredPath)) {
  const msg = `## Diagnóstico E2E Focalizado\n\nNo existe el manifiesto de pruebas descubiertas (\`${discoveredPath}\`).\n`;
  if (summaryFile) appendFileSync(summaryFile, msg);
  console.error(msg);
  process.exit(noGate ? 0 : 2);
}

const discoveredReport = JSON.parse(readFileSync(discoveredPath, 'utf8')) as PlaywrightListReport;
const discovered = extractDiscoveredTests(discoveredReport);

if (!existsSync(reportPath)) {
  const msg = `## Diagnóstico E2E Focalizado\n\nEl informe de ejecución (\`${reportPath}\`) no existe.\n`;
  if (summaryFile) appendFileSync(summaryFile, msg);
  console.error(msg);
  process.exit(noGate ? 0 : 2);
}

const execReport = JSON.parse(readFileSync(reportPath, 'utf8')) as JsonReport;
const executed: ExecRow[] = [];
for (const suite of execReport.suites ?? []) {
  walkReport(suite, '', [], executed);
}

const playwrightWallMs = runMsArg
  ? Number(runMsArg)
  : (execReport.stats?.duration ?? executed.reduce((s, r) => s + r.durationMs, 0));
const totalElapsedMs = setupMs + playwrightWallMs;

const counts = {
  discovered: discovered.length,
  executed: executed.length,
  passed: executed.filter((r) => r.outcome === 'passed').length,
  failed: executed.filter((r) => r.outcome === 'failed').length,
  timedout: executed.filter((r) => r.outcome === 'timedout').length,
  skipped: executed.filter((r) => r.outcome === 'skipped').length,
  flaky: executed.filter((r) => r.outcome === 'flaky').length
};

const failedRows = executed.filter(
  (r) => r.outcome === 'failed' || r.outcome === 'timedout' || r.outcome === 'flaky'
);

const structuredSummary = {
  governance: {
    diagnosticOnly: true,
    satisfiesRequiredCiGate: false
  },
  testedHead: {
    sha: headSha,
    ref: refName,
    trigger,
    mode,
    repeatCount,
    workers,
    specsQuery,
    grepQuery
  },
  artifacts: {
    wasmProd: wasmProdInfo,
    wasmE2e: wasmE2eInfo,
    gameScenarioFixtures: fixturesInfo
  },
  counts,
  durationMs: {
    artifactSetupMs: setupMs,
    playwrightWallMs,
    totalElapsedMs
  },
  discoveredTests: discovered.map((d) => `${d.file}:${d.line} › ${d.fullTitle}`),
  executedTests: executed.map((e) => ({
    location: `${e.file}:${e.line}`,
    title: e.title,
    outcome: e.outcome,
    attempts: e.attempts,
    durationMs: e.durationMs,
    diagnostics: e.diagnostics
  }))
};

mkdirSync(dirname(outJsonPath), { recursive: true });
writeFileSync(outJsonPath, JSON.stringify(structuredSummary, null, 2) + '\n');

const md: string[] = [
  '## Diagnóstico E2E Focalizado (No sustituye `Required CI gate`)',
  '',
  '> **Gobernanza:** Esta ejecución es exclusivamente diagnóstica. Nunca aprueba una PR ni sustituye `Mesa CI / Required CI gate`.',
  '',
  '### 1. Contexto y HEAD probado',
  '',
  '| Campo | Valor |',
  '|---|---|',
  `| HEAD probado | \`${headSha}\` |`,
  `| Ref / Trigger | \`${refName}\` (\`${trigger}\`) |`,
  `| Selección | specs: \`${specsQuery || '(default)'}\`${grepQuery ? ` · grep: \`${grepQuery}\`` : ''} |`,
  `| Modo | \`${mode}\` (repeticiones=${repeatCount}, workers=${workers}) |`,
  `| Duración total (setup + Playwright) | **${(totalElapsedMs / 1000).toFixed(1)} s** (artefactos: ${(setupMs / 1000).toFixed(1)} s · Playwright: ${(playwrightWallMs / 1000).toFixed(1)} s) |`,
  '',
  '### 2. Identidad criptográfica de artefactos reutilizados',
  '',
  '| Artefacto | Origen | `inputKey` (SHA-256) | SHA-256 salida primaria | Pin Phase | Bytes |',
  '|---|---|---|---|---|---:|',
  `| \`wasm-prod\` | \`${wasmProdInfo.source}\` | \`${wasmProdInfo.inputKey.slice(0, 16)}…\` | \`${wasmProdInfo.primarySha256.slice(0, 16)}…\` | \`${wasmProdInfo.phasePinCommit.slice(0, 12)}\` | ${wasmProdInfo.totalBytes.toLocaleString('en-US')} |`,
  `| \`wasm-e2e\` | \`${wasmE2eInfo.source}\` | \`${wasmE2eInfo.inputKey.slice(0, 16)}…\` | \`${wasmE2eInfo.primarySha256.slice(0, 16)}…\` | \`${wasmE2eInfo.phasePinCommit.slice(0, 12)}\` | ${wasmE2eInfo.totalBytes.toLocaleString('en-US')} |`,
  `| \`game-scenario-fixtures\` | \`${fixturesInfo.source}\` | \`${fixturesInfo.inputKey.slice(0, 16)}…\` | \`${fixturesInfo.primarySha256.slice(0, 16)}…\` (${fixturesInfo.outputsCount} JSON) | \`${fixturesInfo.phasePinCommit.slice(0, 12)}\` | ${fixturesInfo.totalBytes.toLocaleString('en-US')} |`,
  '',
  '### 3. Pruebas descubiertas vs ejecutadas y resultados',
  '',
  `- **Descubiertas:** ${counts.discovered}`,
  `- **Ejecutadas:** ${counts.executed} (aprobadas: ${counts.passed} · fallidas: ${counts.failed} · timedout: ${counts.timedout} · omitidas: ${counts.skipped} · inestables: ${counts.flaky})`,
  '',
  '| Archivo | Prueba | Estado | Intentos | Duración |',
  '|---|---|---|---:|---:|',
  ...executed.map(
    (e) =>
      `| \`${e.file}:${e.line}\` | \`${e.title.replace(/\|/g, '\\|')}\` | **${e.outcome}** | ${e.attempts} | ${(e.durationMs / 1000).toFixed(2)} s |`
  ),
  ''
];

if (failedRows.length > 0) {
  md.push('### 4. Diagnósticos textuales de fallos', '');
  for (const f of failedRows) {
    md.push(`#### \`${f.file}:${f.line}\` — ${f.title} (${f.outcome})`);
    if (f.diagnostics.length === 0) {
      md.push('_Sin traza textual adicional en el informe JSON._', '');
    } else {
      for (const diag of f.diagnostics) {
        md.push('```text', diag, '```', '');
      }
    }
  }
} else {
  md.push('### 4. Diagnósticos textuales de fallos', '', 'Sin fallos detectados en la selección ejecutada.', '');
}

const body = md.join('\n');
if (summaryFile) appendFileSync(summaryFile, body);
console.log(body);

console.log(
  `::notice title=E2E Diagnostic::${JSON.stringify({
    head: headSha.slice(0, 12),
    mode,
    repeatCount,
    workers: Number(workers),
    discovered: counts.discovered,
    executed: counts.executed,
    passed: counts.passed,
    failed: counts.failed + counts.timedout,
    skipped: counts.skipped,
    setupSec: Number((setupMs / 1000).toFixed(1)),
    playwrightSec: Number((playwrightWallMs / 1000).toFixed(1)),
    totalSec: Number((totalElapsedMs / 1000).toFixed(1)),
    wasmProdSource: wasmProdInfo.source,
    wasmProdKey: wasmProdInfo.inputKey.slice(0, 16),
    wasmE2eSource: wasmE2eInfo.source,
    wasmE2eKey: wasmE2eInfo.inputKey.slice(0, 16),
    fixturesSource: fixturesInfo.source,
    fixturesKey: fixturesInfo.inputKey.slice(0, 16)
  })}`
);

const ok =
  counts.discovered > 0 &&
  counts.executed > 0 &&
  counts.failed === 0 &&
  counts.timedout === 0 &&
  counts.skipped === 0 &&
  counts.flaky === 0;

process.exit(ok || noGate ? 0 : 1);
