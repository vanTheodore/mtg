#!/usr/bin/env bun
/**
 * Publishes the Playwright result (single report or N parallel shard reports)
 * to the GitHub Actions job summary, reconciles executed tests against the
 * discovered test catalog when `--discovered` is supplied, and fails closed
 * on missing shards, missing/skipped/failed/timedout tests, or retries.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { extractDiscoveredTests, type PlaywrightListReport } from './e2e-shard-plan.ts';

type JsonError = { message?: string };
type JsonResult = { status?: string; duration?: number; error?: JsonError };
type JsonTest = {
  status?: string;
  expectedStatus?: string;
  projectName?: string;
  results?: JsonResult[];
};
type JsonSpec = { title?: string; file?: string; line?: number; ok?: boolean; tests?: JsonTest[] };
type JsonSuite = { file?: string; title?: string; specs?: JsonSpec[]; suites?: JsonSuite[] };
type JsonReport = {
  suites?: JsonSuite[];
  errors?: JsonError[];
  stats?: { duration?: number };
};
type Outcome = 'passed' | 'failed' | 'skipped' | 'flaky' | 'timedout';

interface Row {
  key: string;
  title: string;
  fullTitle: string;
  file: string;
  normalizedFile: string;
  line: number;
  outcome: Outcome;
  retries: number;
  durationMs: number;
  shard?: string;
  error?: string;
}

const REQUIRED: { file: string; title: string; why: string }[] = [
  { file: 'arena-hand-sheet.spec.ts', title: 'contrato de despacho (motor real, mazo determinista) › jugar desde la mano ejecuta una acción legal del motor', why: 'una acción legal del motor se despacha de verdad' },
  { file: 'arena-hand-sheet.spec.ts', title: 'contrato de despacho (motor real, mazo determinista) › doble pulsación produce exactamente un despacho aceptado', why: 'un solo despacho por doble pulsación' },
  { file: 'arena-hand-sheet.spec.ts', title: 'escenarios deterministas (Phase GameScenario, motor real) › 1 · lanzamiento con objetivo', why: 'objetivo elegido y daño verificado' },
  { file: 'arena-hand-sheet.spec.ts', title: 'escenarios deterministas (Phase GameScenario, motor real) › 2 · pago manual', why: 'pago manual completado' },
  { file: 'arena-hand-sheet.spec.ts', title: 'escenarios deterministas (Phase GameScenario, motor real) › 3 · cancelación real', why: 'cancelación con estado restaurado' },
  { file: 'arena-hand-sheet.spec.ts', title: 'rechazo explícito (fixture, cliente guionizado) › 4 · rechazo explícito', why: 'rechazo con mensaje y reintento' },
  { file: 'arena-hand-sheet.spec.ts', title: 'legalidad explícita (fixture con acciones) › una habilidad activada sigue visible y accionable', why: 'una habilidad activada no desaparece' },
  { file: 'arena-hand-sheet.spec.ts', title: 'escenarios deterministas (Phase GameScenario, motor real) › 5 · cambio de asiento', why: 'cambio de asiento por identidad, no por cantidad' },
  { file: 'arena-hand-sheet.spec.ts', title: 'legalidad explícita (fixture con acciones) › una carta con lanzamiento y activación no se ejecuta de un toque', why: 'ambigüedad: no se adivina' },
  { file: 'arena-hand-sheet.spec.ts', title: 'legalidad explícita (fixture con acciones) › las alternativas del mismo lanzamiento se identifican', why: 'alternativas distinguibles' },
  { file: 'arena-hand-sheet.spec.ts', title: 'navegación por teclado de la mano en línea › Tab y Shift+Tab', why: 'sin árbol accesible duplicado' },
  { file: 'ux-decision.spec.ts', title: 'prioridad con pila vacía: contexto, una acción principal y cesión real', why: 'cesión de prioridad despachada por el motor real' },
  { file: 'ux-decision.spec.ts', title: 'prioridad con hechizo pendiente: pila real, cesión contextual y resolución por prioridades reales', why: 'la pila y la resolución pasan por prioridades reales' },
  { file: 'ux-decision.spec.ts', title: 'respuesta durante el turno rival: intención y consecuencia del motor', why: 'la consecuencia distingue el turno del rival' },
  { file: 'ux-decision.spec.ts', title: 'declaración de atacantes: no atacar y confirmar borrador son decisiones distintas', why: 'ambas decisiones de ataque siguen separadas' },
  { file: 'ux-decision.spec.ts', title: 'declaración de bloqueadores: no bloquear es explícito y el motor responde', why: 'la ventana de bloqueo aplica una acción real' },
  { file: 'ux-decision.spec.ts', title: 'objetivos: selección directa, lista accesible y progreso sin duplicados', why: 'la selección y el progreso no se duplican' },
  { file: 'ux-decision.spec.ts', title: 'pago manual: accesible bajo demanda, nunca dominante', why: 'el pago manual no sustituye a la acción principal' },
  { file: 'ux-decision.spec.ts', title: 'decisión obligatoria: KeepExact conserva la ventana exacta sin auto-selección', why: 'KeepExact no auto-selecciona ni pierde su ventana' },
  { file: 'ux-decision.spec.ts', title: 'decisión opcional: ambas ramas legales siguen en el especialista', why: 'las ramas opcionales siguen accionables' },
  { file: 'ux-decision.spec.ts', title: 'cancelación y busy: un doble pulso no despacha dos acciones', why: 'un doble pulso produce un solo despacho' },
  { file: 'ux-decision.spec.ts', title: 'cancelación del lanzamiento: la acción de seguridad está fuera del desplegable', why: 'cancelar no depende de abrir el panel avanzado' },
  { file: 'ux-priority.spec.ts', title: 'modos temporales y alcances por asiento se sincronizan con Phase', why: 'modos y scopes llegan al snapshot Phase del asiento' },
  { file: 'ux-priority.spec.ts', title: 'pasar hasta una frontera es explícito y protege la mano del siguiente asiento', why: 'el handoff cubre la mano antes de revelar el siguiente viewer' },
  { file: 'ux-priority.spec.ts', title: 'handoff estricto oculta y después identifica la mano privada del asiento siguiente', why: 'el modo estricto conserva la identidad privada hasta confirmar' },
  { file: 'ux-priority.spec.ts', title: 'Resolve All propio no solicita consentimiento compartido', why: 'Resolve All permanece en scope Own, conserva respuestas y no abre consentimiento Shared' },
  { file: 'ux-priority.spec.ts', title: 'una pila vacía no se presenta como Resolve All satisfactorio', why: 'una pila vacía no se registra ni se presenta como resuelta' },
  { file: 'ux-priority.spec.ts', title: 'CancelAutoPass revoca la sesión propia publicada por Phase', why: 'CancelAutoPass retira la sesión Phase del mismo asiento' }
];

const FAILED = new Set(['failed', 'timedout', 'interrupted']);
const OPT_IN_SKIP_FILES = new Set([
  ...(process.env.MESA_LIVE_SCRYFALL === '1' ? [] : ['images-live.spec.ts'])
]);

function normalizeSpecFile(file: string): string {
  return file.split('\\').join('/').replace(/^(\.\/)?tests\/e2e\//, '');
}

function outcomeOf(test: JsonTest): { outcome: Outcome; retries: number; durationMs: number } {
  const results = test.results ?? [];
  const retries = Math.max(0, results.length - 1);
  const durationMs = results.reduce((sum, r) => sum + (r.duration ?? 0), 0);
  const last = results[results.length - 1];
  const lastStatus = (last?.status ?? '').toLowerCase();
  if (!last || lastStatus === 'skipped' || test.status === 'skipped') {
    return { outcome: 'skipped', retries, durationMs };
  }
  if (FAILED.has(lastStatus)) {
    return {
      outcome: lastStatus === 'timedout' ? 'timedout' : 'failed',
      retries,
      durationMs
    };
  }
  return { outcome: retries > 0 ? 'flaky' : 'passed', retries, durationMs };
}

function walk(
  suite: JsonSuite,
  inheritedFile: string,
  prefixTitles: string[],
  rows: Row[],
  shardLabel?: string
) {
  const currentFile = suite.file ?? inheritedFile;
  const isFileRootSuite =
    Boolean(suite.file) && (inheritedFile === 'tests/e2e' || suite.title === suite.file);
  const nextTitles =
    suite.title && !isFileRootSuite ? [...prefixTitles, suite.title] : prefixTitles;

  for (const spec of suite.specs ?? []) {
    const rawFile = spec.file || currentFile || 'tests/e2e';
    const normalizedFile = normalizeSpecFile(rawFile);
    const fullTitle = [...nextTitles, spec.title ?? 'sin título'].join(' › ');
    const legacyTitle = `${suite.title ? `${suite.title} › ` : ''}${spec.title ?? 'sin título'}`;

    for (const test of spec.tests ?? []) {
      const projectName = test.projectName || 'chromium';
      const { outcome, retries, durationMs } = outcomeOf(test);
      const message = (test.results ?? [])
        .map((result) => result.error?.message)
        .filter(Boolean)
        .join(' · ');
      rows.push({
        key: `${projectName}::${normalizedFile}::${fullTitle}`,
        title: isFileRootSuite ? fullTitle : legacyTitle,
        fullTitle,
        file: rawFile,
        normalizedFile,
        line: spec.line ?? 1,
        outcome,
        retries,
        durationMs,
        shard: shardLabel,
        error: message ? message.split('\n')[0] : undefined
      });
    }
  }
  for (const child of suite.suites ?? []) {
    walk(child, currentFile, nextTitles, rows, shardLabel);
  }
}

function table(rows: Row[]): string {
  const head = '| Prueba | Resultado | Reintentos |\n|---|---|---|\n';
  return (
    head +
    rows
      .map((row) => `| \`${row.title.replace(/\|/g, '\\|')}\` | ${row.outcome} | ${row.retries} |`)
      .join('\n')
  );
}

function parseFlag(argv: string[], flag: string): string | undefined {
  const idx = argv.indexOf(flag);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

const args = process.argv.slice(2);
const noGate = args.includes('--no-gate');
const shardsFlag = parseFlag(args, '--shards');
const shardDirFlag = parseFlag(args, '--shard-dir');
const discoveredFlag = parseFlag(args, '--discovered');
const outMergedFlag = parseFlag(args, '--out-merged');
const summaryPath = process.env.GITHUB_STEP_SUMMARY;

const rows: Row[] = [];
const globalErrors: string[] = [];
const duplicateShardKeys: string[] = [];
let maxWallDurationMs = 0;

interface ShardStat {
  shard: string;
  tests: number;
  passed: number;
  failed: number;
  skipped: number;
  flaky: number;
  durationMs: number;
}
const shardStats: ShardStat[] = [];

if (shardsFlag !== undefined) {
  const shardTotal = Number(shardsFlag);
  if (!Number.isInteger(shardTotal) || shardTotal < 1) {
    const message = `## Playwright\n\nConfiguración inválida de shards: \`${shardsFlag}\`.\n`;
    if (summaryPath) appendFileSync(summaryPath, message);
    console.error(message);
    process.exit(noGate ? 0 : 2);
  }

  const shardDir = resolve(shardDirFlag ?? 'test-results/shards');
  const seenKeys = new Map<string, string>();
  const mergedSuites: JsonSuite[] = [];

  for (let i = 1; i <= shardTotal; i++) {
    const label = `${i}/${shardTotal}`;
    const shardFile = join(shardDir, `shard-${i}-of-${shardTotal}.json`);
    if (!existsSync(shardFile)) {
      const message = `## Playwright\n\nEl informe del shard \`${label}\` (\`${shardFile}\`) no existe: falta un shard de ejecución.\n`;
      if (summaryPath) appendFileSync(summaryPath, message);
      console.error(message);
      process.exit(noGate ? 0 : 2);
    }

    let shardReport: JsonReport;
    try {
      shardReport = JSON.parse(readFileSync(shardFile, 'utf8')) as JsonReport;
    } catch (err) {
      const message = `## Playwright\n\nEl informe del shard \`${label}\` (\`${shardFile}\`) está corrupto: ${(err as Error).message}\n`;
      if (summaryPath) appendFileSync(summaryPath, message);
      console.error(message);
      process.exit(noGate ? 0 : 2);
    }

    const shardRows: Row[] = [];
    for (const suite of shardReport.suites ?? []) {
      walk(suite, 'tests/e2e', [], shardRows, label);
    }
    for (const error of shardReport.errors ?? []) {
      globalErrors.push(`[shard ${label}] ${error.message ?? 'error global'}`);
    }

    if (shardRows.length === 0) {
      const message = `## Playwright\n\nEl informe del shard \`${label}\` está vacío (0 pruebas ejecutadas).\n`;
      if (summaryPath) appendFileSync(summaryPath, message);
      console.error(message);
      process.exit(noGate ? 0 : 2);
    }

    for (const r of shardRows) {
      const prev = seenKeys.get(r.key);
      if (prev) {
        duplicateShardKeys.push(`${r.key} (shards ${prev} y ${label})`);
      } else {
        seenKeys.set(r.key, label);
      }
      rows.push(r);
    }

    const durMs =
      shardReport.stats?.duration ?? shardRows.reduce((acc, r) => acc + r.durationMs, 0);
    maxWallDurationMs = Math.max(maxWallDurationMs, durMs);
    mergedSuites.push(...(shardReport.suites ?? []));

    shardStats.push({
      shard: label,
      tests: shardRows.length,
      passed: shardRows.filter((r) => r.outcome === 'passed').length,
      failed: shardRows.filter((r) => r.outcome === 'failed' || r.outcome === 'timedout').length,
      skipped: shardRows.filter((r) => r.outcome === 'skipped').length,
      flaky: shardRows.filter((r) => r.outcome === 'flaky').length,
      durationMs: durMs
    });
  }

  if (outMergedFlag) {
    const outPath = resolve(outMergedFlag);
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(
      outPath,
      JSON.stringify(
        {
          suites: mergedSuites,
          errors: globalErrors.map((message) => ({ message })),
          stats: { duration: maxWallDurationMs }
        },
        null,
        2
      ) + '\n'
    );
  }
} else {
  const path =
    args.find(
      (arg, i) =>
        !arg.startsWith('--') &&
        args[i - 1] !== '--discovered' &&
        args[i - 1] !== '--out-merged' &&
        args[i - 1] !== '--shard-dir' &&
        args[i - 1] !== '--shards'
    ) ?? 'test-results/report.json';

  if (!existsSync(path)) {
    const message = `## Playwright\n\nEl informe \`${path}\` no existe: la suite no llegó a ejecutarse.\n`;
    if (summaryPath) appendFileSync(summaryPath, message);
    console.log(message);
    process.exit(noGate ? 0 : 2);
  }

  const report = (await Bun.file(path).json()) as JsonReport;
  for (const suite of report.suites ?? []) walk(suite, 'tests/e2e', [], rows);
  for (const error of report.errors ?? []) globalErrors.push(error.message ?? 'error global');
  maxWallDurationMs = report.stats?.duration ?? rows.reduce((acc, r) => acc + r.durationMs, 0);
}

const missingDiscovered: string[] = [];
let discoveredTotal: number | null = null;
if (discoveredFlag) {
  const discPath = resolve(discoveredFlag);
  if (!existsSync(discPath)) {
    const message = `## Playwright\n\nEl catálogo descubierto \`${discPath}\` no existe.\n`;
    if (summaryPath) appendFileSync(summaryPath, message);
    console.error(message);
    process.exit(noGate ? 0 : 2);
  }
  const discReport = JSON.parse(readFileSync(discPath, 'utf8')) as PlaywrightListReport;
  const discovered = extractDiscoveredTests(discReport);
  discoveredTotal = discovered.length;
  const executedKeys = new Set(rows.map((r) => r.key));
  for (const d of discovered) {
    if (!executedKeys.has(d.key)) {
      missingDiscovered.push(`${d.file}:${d.line} › ${d.fullTitle}`);
    }
  }
}

const count = (outcome: Outcome) => rows.filter((row) => row.outcome === outcome).length;
const total = rows.length;
const retried = rows.filter((row) => row.retries > 0).length;
const failedCount = count('failed') + count('timedout');
const flakyCount = count('flaky');
const unexpectedSkips = rows.filter(
  (r) =>
    r.outcome === 'skipped' &&
    ![...OPT_IN_SKIP_FILES].some((allowed) => r.normalizedFile.endsWith(allowed))
);

const sheetRows = rows.filter((row) => row.file.includes('arena-hand-sheet.spec.ts'));
const decisionRows = rows.filter(
  (row) => row.file.includes('ux-decision.spec.ts') && !row.file.includes('ux-decision-evidence.spec.ts')
);
const priorityRows = rows.filter((row) => row.file.includes('ux-priority.spec.ts'));

const missing: string[] = [];
for (const required of REQUIRED) {
  const match = rows.find(
    (row) =>
      row.file.includes(required.file) &&
      (row.title.includes(required.title) || row.fullTitle.includes(required.title))
  );
  if (!match) missing.push(`${required.title} — no se ejecutó (${required.why})`);
  else if (match.outcome === 'skipped') missing.push(`${required.title} — se omitió (${required.why})`);
  else if (match.outcome !== 'passed') missing.push(`${required.title} — ${match.outcome} (${required.why})`);
}

const lines: string[] = [];
lines.push('## Playwright');
lines.push('');
lines.push(
  `**${total}** pruebas` +
    (discoveredTotal !== null ? ` (${discoveredTotal} descubiertas)` : '') +
    ` · ${count('passed')} aprobadas · ${failedCount} fallidas · ${count('skipped')} omitidas · ${retried} con reintentos · ${flakyCount} inestables`
);
lines.push('');

if (shardStats.length > 0) {
  lines.push('### Shards de Chromium');
  lines.push('');
  lines.push('| Shard | Pruebas | Aprobadas | Fallidas | Omitidas | Inestables | Duración |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|');
  for (const s of shardStats) {
    lines.push(
      `| ${s.shard} | ${s.tests} | ${s.passed} | ${s.failed} | ${s.skipped} | ${s.flaky} | ${(s.durationMs / 1000).toFixed(1)}s |`
    );
  }
  lines.push('');
}

if (globalErrors.length) {
  lines.push('### Errores globales');
  lines.push('');
  for (const error of globalErrors) lines.push(`- ${error.split('\n')[0]}`);
  lines.push('');
}

if (missingDiscovered.length) {
  lines.push('### Pruebas descubiertas que no se ejecutaron');
  lines.push('');
  for (const item of missingDiscovered.slice(0, 50)) lines.push(`- \`${item}\``);
  lines.push('');
}

if (duplicateShardKeys.length) {
  lines.push('### Pruebas duplicadas entre shards');
  lines.push('');
  for (const item of duplicateShardKeys.slice(0, 20)) lines.push(`- \`${item}\``);
  lines.push('');
}

if (unexpectedSkips.length) {
  lines.push('### Pruebas omitidas sin autorización');
  lines.push('');
  for (const item of unexpectedSkips) {
    lines.push(`- \`${item.normalizedFile}:${item.line}\` — ${item.fullTitle} — se omitió`);
  }
  lines.push('');
}

const nonContractFailures = rows.filter(
  (r) => r.outcome === 'failed' || r.outcome === 'timedout' || r.outcome === 'flaky'
);
if (nonContractFailures.length) {
  lines.push('### Fallos e inestabilidades detectados');
  lines.push('');
  for (const item of nonContractFailures) {
    lines.push(
      `- \`${item.normalizedFile}:${item.line}\`${item.shard ? ` [shard ${item.shard}]` : ''} — ${item.fullTitle} (${item.outcome}${item.error ? `: ${item.error}` : ''})`
    );
  }
  lines.push('');
}

lines.push('### `arena-hand-sheet.spec.ts` (UX-HAND)');
lines.push('');
if (!sheetRows.length) lines.push('Ninguna prueba de la hoja de la mano se ejecutó.');
else lines.push(table(sheetRows));
lines.push('');
lines.push('### `ux-decision.spec.ts` (UX-DECISION)');
lines.push('');
if (!decisionRows.length) lines.push('Ninguna prueba de transición de UX-DECISION se ejecutó.');
else lines.push(table(decisionRows));
lines.push('');
lines.push('### `ux-priority.spec.ts` (UX-PRIORITY)');
lines.push('');
if (!priorityRows.length) lines.push('Ninguna prueba funcional de UX-PRIORITY se ejecutó.');
else lines.push(table(priorityRows));
lines.push('');

if (missing.length) {
  lines.push('### Pruebas funcionales obligatorias que no pasaron');
  lines.push('');
  lines.push(
    'Una suite verde no puede significar «nada corrió». Estas pruebas son la garantía funcional de UX-HAND, UX-DECISION y UX-PRIORITY y deben ejecutarse y pasar:'
  );
  lines.push('');
  for (const item of missing) lines.push(`- **${item}**`);
  lines.push('');
} else {
  lines.push('### Pruebas funcionales obligatorias');
  lines.push('');
  lines.push(`Las ${REQUIRED.length} se ejecutaron y pasaron.`);
  lines.push('');
}

const body = lines.join('\n');
if (summaryPath) appendFileSync(summaryPath, body);
console.log(body);

console.log(
  `::notice title=Chromium::${JSON.stringify({
    total,
    discovered: discoveredTotal,
    shards: shardStats.length || 1,
    maxWallSec: Number((maxWallDurationMs / 1000).toFixed(1)),
    passed: count('passed'),
    failed: failedCount,
    retried,
    flaky: flakyCount,
    unexpectedSkips: unexpectedSkips.length,
    missingDiscovered: missingDiscovered.length,
    duplicateAcrossShards: duplicateShardKeys.length,
    required: REQUIRED.length,
    missing,
    skipped: rows.filter((r) => r.outcome === 'skipped').map((r) => r.title)
  })}`
);

const gateFailed =
  total === 0 ||
  missing.length > 0 ||
  failedCount > 0 ||
  flakyCount > 0 ||
  unexpectedSkips.length > 0 ||
  missingDiscovered.length > 0 ||
  duplicateShardKeys.length > 0 ||
  globalErrors.length > 0;

process.exit(gateFailed && !noGate ? 1 : 0);
