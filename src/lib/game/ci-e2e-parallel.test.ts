import { afterAll, describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  createBalancedShardPlan,
  extractDiscoveredTests,
  type DurationCatalog,
  type PlaywrightListReport
} from '../../../scripts/e2e-shard-plan.ts';

const SUMMARY_SCRIPT = resolve('scripts/e2e-summary.ts');
const DIAGNOSE_SCRIPT = resolve('scripts/e2e-diagnose-summary.ts');
const DURATIONS_PATH = resolve('docs/ci-e2e-durations.json');

const tmp = mkdtempSync(join(tmpdir(), 'mesa-e2e-parallel-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const REQUIRED_SUITES = [
  {
    file: 'arena-hand-sheet.spec.ts',
    specs: [
      'contrato de despacho (motor real, mazo determinista) › lanzar desde la hoja ejecuta una acción legal del motor',
      'contrato de despacho (motor real, mazo determinista) › doble pulsación produce exactamente un despacho aceptado',
      'escenarios deterministas (Phase GameScenario, motor real) › 1 · lanzamiento con objetivo',
      'escenarios deterministas (Phase GameScenario, motor real) › 2 · pago manual',
      'escenarios deterministas (Phase GameScenario, motor real) › 3 · cancelación real',
      'rechazo explícito (fixture, cliente guionizado) › 4 · rechazo explícito',
      'legalidad explícita (fixture con acciones) › una habilidad activada sigue visible y accionable',
      'escenarios deterministas (Phase GameScenario, motor real) › 5 · cambio de asiento',
      'legalidad explícita (fixture con acciones) › una carta con lanzamiento y activación no se ejecuta de un toque',
      'legalidad explícita (fixture con acciones) › las alternativas del mismo lanzamiento se identifican',
      'navegación por teclado de la hoja › Tab y Shift+Tab'
    ]
  },
  {
    file: 'ux-decision.spec.ts',
    specs: [
      'prioridad con pila vacía: contexto, una acción principal y cesión real',
      'prioridad con hechizo pendiente: pila real, cesión contextual y resolución por prioridades reales',
      'respuesta durante el turno rival: intención y consecuencia del motor',
      'declaración de atacantes: no atacar y confirmar borrador son decisiones distintas',
      'declaración de bloqueadores: no bloquear es explícito y el motor responde',
      'objetivos: selección directa, lista accesible y progreso sin duplicados',
      'pago manual: accesible bajo demanda, nunca dominante',
      'decisión obligatoria: KeepExact conserva la ventana exacta sin auto-selección',
      'decisión opcional: ambas ramas legales siguen en el especialista',
      'cancelación y busy: un doble pulso no despacha dos acciones',
      'cancelación del lanzamiento: la acción de seguridad está fuera del desplegable'
    ]
  },
  {
    file: 'ux-priority.spec.ts',
    specs: [
      'modos temporales y alcances por asiento se sincronizan con Phase',
      'pasar hasta una frontera es explícito y protege la mano del siguiente asiento',
      'handoff estricto oculta y después identifica la mano privada del asiento siguiente',
      'Resolve All propio no solicita consentimiento compartido',
      'una pila vacía no se presenta como Resolve All satisfactorio',
      'CancelAutoPass revoca la sesión propia publicada por Phase'
    ]
  },
  {
    file: 'tutorial.spec.ts',
    specs: ['completa las 7 lecciones del tutorial']
  }
];

function buildDiscoveredAndShards(
  shardCount: number,
  overrides: {
    omitShard?: number;
    dropSpecFromShard?: { shard: number; file: string };
    overrideOutcome?: { file: string; status: string; results: Array<{ status: string; error?: { message: string } }> };
    duplicateSpecIntoShard1?: { file: string; title: string };
  } = {}
): { shardDir: string; discoveredFile: string } {
  const caseDir = mkdtempSync(join(tmp, 'case-'));
  const shardDir = join(caseDir, 'shards');
  mkdirSync(shardDir, { recursive: true });

  const discoveredReport: PlaywrightListReport = {
    suites: REQUIRED_SUITES.map((s) => ({
      title: s.file,
      file: s.file,
      specs: s.specs.map((title, idx) => ({
        title,
        file: s.file,
        line: idx + 1,
        tests: [{ projectName: 'chromium' }]
      }))
    }))
  };
  const discoveredFile = join(caseDir, 'discovered.json');
  writeFileSync(discoveredFile, JSON.stringify(discoveredReport, null, 2));

  // Distribute suites round-robin across shards 1..shardCount
  const shardSuites: Array<typeof REQUIRED_SUITES> = Array.from({ length: shardCount }, () => []);
  REQUIRED_SUITES.forEach((suite, idx) => {
    shardSuites[idx % shardCount]!.push(suite);
  });

  for (let i = 1; i <= shardCount; i++) {
    if (overrides.omitShard === i) continue;

    let suitesForShard = shardSuites[i - 1]!;
    if (overrides.dropSpecFromShard?.shard === i) {
      suitesForShard = suitesForShard.filter((s) => s.file !== overrides.dropSpecFromShard!.file);
    }

    const jsonSuites = suitesForShard.map((s) => ({
      title: s.file,
      file: s.file,
      specs: s.specs.map((title, idx) => {
        const isOverridden = overrides.overrideOutcome?.file === s.file && idx === 0;
        return {
          title,
          file: s.file,
          line: idx + 1,
          ok: !isOverridden || overrides.overrideOutcome!.status === 'expected',
          tests: [
            {
              projectName: 'chromium',
              status: isOverridden ? overrides.overrideOutcome!.status : 'expected',
              results: isOverridden
                ? overrides.overrideOutcome!.results
                : [{ status: 'passed', duration: 250 }]
            }
          ]
        };
      })
    }));

    if (i === 1 && overrides.duplicateSpecIntoShard1) {
      jsonSuites.push({
        title: overrides.duplicateSpecIntoShard1.file,
        file: overrides.duplicateSpecIntoShard1.file,
        specs: [
          {
            title: overrides.duplicateSpecIntoShard1.title,
            file: overrides.duplicateSpecIntoShard1.file,
            line: 1,
            ok: true,
            tests: [{ projectName: 'chromium', status: 'expected', results: [{ status: 'passed', duration: 100 }] }]
          }
        ]
      });
    }

    writeFileSync(
      join(shardDir, `shard-${i}-of-${shardCount}.json`),
      JSON.stringify({ suites: jsonSuites, stats: { duration: 1500 } }, null, 2)
    );
  }

  return { shardDir, discoveredFile };
}

describe('Parallel Chromium shard planner, multi-shard gate & diagnostic reporter', () => {
  test('LPT duration-balanced shard planner partitions tests bijectively across 2 and 4 shards including newly added unknown specs', () => {
    const catalog = JSON.parse(readFileSync(DURATIONS_PATH, 'utf8')) as DurationCatalog;
    const mockReport: PlaywrightListReport = {
      suites: [
        {
          title: 'ux-themes.spec.ts',
          file: 'ux-themes.spec.ts',
          specs: Array.from({ length: 16 }, (_, i) => ({
            title: `las vistas de Phase en tema claro, auditadas (lote ${i + 1}/16)`,
            file: 'ux-themes.spec.ts',
            line: 10 + i,
            tests: [{ projectName: 'chromium' }]
          }))
        },
        {
          title: 'ux-lab.spec.ts',
          file: 'ux-lab.spec.ts',
          specs: Array.from({ length: 60 }, (_, i) => ({
            title: `ux scene ${i + 1}`,
            file: 'ux-lab.spec.ts',
            line: 10 + i,
            tests: [{ projectName: 'chromium' }]
          }))
        },
        {
          title: 'brand-new-feature.spec.ts',
          file: 'brand-new-feature.spec.ts',
          specs: [
            {
              title: 'newly added spec without historical entry is automatically scheduled',
              file: 'brand-new-feature.spec.ts',
              line: 5,
              tests: [{ projectName: 'chromium' }]
            }
          ]
        }
      ]
    };

    const discovered = extractDiscoveredTests(mockReport);
    expect(discovered.length).toBe(77);

    for (const shardTotal of [2, 4]) {
      const plan = createBalancedShardPlan(discovered, shardTotal, catalog);
      expect(plan.totalDiscoveredTests).toBe(77);
      expect(plan.imbalanceRatio).toBeLessThan(1.1);
      const union = new Set(plan.shards.flatMap((s) => s.tests.map((t) => t.key)));
      expect(union.size).toBe(77);
      expect(
        plan.shards.some((s) => s.tests.some((t) => t.file === 'brand-new-feature.spec.ts'))
      ).toBe(true);
    }
  });

  test('Multi-shard consolidation passes when all 4 shards and all discovered tests are green', () => {
    const { shardDir, discoveredFile } = buildDiscoveredAndShards(4);
    const summaryMd = join(tmp, 'green-4shards.md');
    writeFileSync(summaryMd, '');

    const res = spawnSync(
      'bun',
      [
        SUMMARY_SCRIPT,
        '--shards',
        '4',
        '--shard-dir',
        shardDir,
        '--discovered',
        discoveredFile
      ],
      { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summaryMd } }
    );

    expect(res.status).toBe(0);
    const md = readFileSync(summaryMd, 'utf8');
    expect(md).toContain('### Shards de Chromium');
    expect(md).toContain('Las 28 se ejecutaron y pasaron.');
  });

  test('Exp 12: Missing shard report (e.g. shard 4/4 absent) fails closed with exit code 2', () => {
    const { shardDir, discoveredFile } = buildDiscoveredAndShards(4, { omitShard: 4 });
    const summaryMd = join(tmp, 'missing-shard.md');
    writeFileSync(summaryMd, '');

    const res = spawnSync(
      'bun',
      [SUMMARY_SCRIPT, '--shards', '4', '--shard-dir', shardDir, '--discovered', discoveredFile],
      { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summaryMd } }
    );

    expect(res.status).toBe(2);
    expect(readFileSync(summaryMd, 'utf8')).toContain('4/4');
    expect(readFileSync(summaryMd, 'utf8')).toContain('no existe');
  });

  test('Exp 12b & 13: Unexecuted discovered test, duplicate test across shards, non-contract failure, or unauthorized skip all fail closed', () => {
    // 1. Unexecuted discovered test (`tutorial.spec.ts` dropped from shard 4)
    const dropped = buildDiscoveredAndShards(2, {
      dropSpecFromShard: { shard: 2, file: 'tutorial.spec.ts' }
    });
    const rDropped = spawnSync(
      'bun',
      [SUMMARY_SCRIPT, '--shards', '2', '--shard-dir', dropped.shardDir, '--discovered', dropped.discoveredFile],
      { encoding: 'utf8' }
    );
    expect(rDropped.status).toBe(1);
    expect(rDropped.stdout).toContain('Pruebas descubiertas que no se ejecutaron');
    expect(rDropped.stdout).toContain('tutorial.spec.ts');

    // 2. Failed non-contract test (`tutorial.spec.ts` fails while all 28 UX contracts pass!)
    const failedNonContract = buildDiscoveredAndShards(2, {
      overrideOutcome: {
        file: 'tutorial.spec.ts',
        status: 'unexpected',
        results: [{ status: 'failed', error: { message: 'Expected locator to be visible' } }]
      }
    });
    const rFailed = spawnSync(
      'bun',
      [
        SUMMARY_SCRIPT,
        '--shards',
        '2',
        '--shard-dir',
        failedNonContract.shardDir,
        '--discovered',
        failedNonContract.discoveredFile
      ],
      { encoding: 'utf8' }
    );
    expect(rFailed.status).toBe(1);
    expect(rFailed.stdout).toContain('1 fallidas');

    // 3. Unauthorized skipped test (`tutorial.spec.ts` skipped)
    const skippedNonContract = buildDiscoveredAndShards(2, {
      overrideOutcome: {
        file: 'tutorial.spec.ts',
        status: 'skipped',
        results: [{ status: 'skipped' }]
      }
    });
    const rSkipped = spawnSync(
      'bun',
      [
        SUMMARY_SCRIPT,
        '--shards',
        '2',
        '--shard-dir',
        skippedNonContract.shardDir,
        '--discovered',
        skippedNonContract.discoveredFile
      ],
      { encoding: 'utf8' }
    );
    expect(rSkipped.status).toBe(1);
    expect(rSkipped.stdout).toContain('Pruebas omitidas sin autorización');

    // 4. Duplicate execution across shards
    const duped = buildDiscoveredAndShards(2, {
      duplicateSpecIntoShard1: {
        file: 'tutorial.spec.ts',
        title: 'completa las 7 lecciones del tutorial'
      }
    });
    const rDuped = spawnSync(
      'bun',
      [SUMMARY_SCRIPT, '--shards', '2', '--shard-dir', duped.shardDir, '--discovered', duped.discoveredFile],
      { encoding: 'utf8' }
    );
    expect(rDuped.status).toBe(1);
    expect(rDuped.stdout).toContain('Pruebas duplicadas entre shards');
  });

  test('Exp 14 (reporter contract): focused diagnostic summary publishes HEAD, artifact identities, discovered/executed counts, duration, and textual failure diagnostics', () => {
    const diagDir = mkdtempSync(join(tmp, 'diag-'));
    const discFile = join(diagDir, 'discovered.json');
    const repFile = join(diagDir, 'report.json');
    const outJson = join(diagDir, 'out.json');
    const summaryMd = join(diagDir, 'summary.md');
    writeFileSync(summaryMd, '');

    writeFileSync(
      discFile,
      JSON.stringify({
        suites: [
          {
            title: 'up136-ward.spec.ts',
            file: 'up136-ward.spec.ts',
            specs: [{ title: 'Ward—Blight test', file: 'up136-ward.spec.ts', line: 6, tests: [{ projectName: 'chromium' }] }]
          }
        ]
      })
    );

    writeFileSync(
      repFile,
      JSON.stringify({
        suites: [
          {
            title: 'up136-ward.spec.ts',
            file: 'up136-ward.spec.ts',
            specs: [
              {
                title: 'Ward—Blight test',
                file: 'up136-ward.spec.ts',
                line: 6,
                tests: [
                  {
                    projectName: 'chromium',
                    status: 'unexpected',
                    results: [
                      {
                        status: 'failed',
                        duration: 1420,
                        error: { message: 'Error: expect(locator).toBeVisible()\nLocator: [data-blight]' }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ],
        stats: { duration: 1450 }
      })
    );

    const res = spawnSync(
      'bun',
      [
        DIAGNOSE_SCRIPT,
        '--head',
        '1c4e6dcb7154a4f78a559b0b8c6248685675beac',
        '--ref',
        'arena/2432224c-mtg',
        '--trigger',
        'workflow_dispatch',
        '--mode',
        'single',
        '--repeat-count',
        '1',
        '--workers',
        '1',
        '--specs',
        'tests/e2e/up136-ward.spec.ts',
        '--setup-ms',
        '2300',
        '--discovered',
        discFile,
        '--report',
        repFile,
        '--out-json',
        outJson
      ],
      { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summaryMd } }
    );

    // Fails closed on failing diagnostic test
    expect(res.status).toBe(1);
    const md = readFileSync(summaryMd, 'utf8');
    expect(md).toContain('No sustituye `Required CI gate`');
    expect(md).toContain('1c4e6dcb7154a4f78a559b0b8c6248685675beac');
    expect(md).toContain('Descubiertas:** 1');
    expect(md).toContain('Ejecutadas:** 1');
    expect(md).toContain('Locator: [data-blight]');
  });
});
