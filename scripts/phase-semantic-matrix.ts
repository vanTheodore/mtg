/** Executable, deliberately conservative evidence inventory. A passed case
 * proves only the specific example noted here, not the entire WaitingFor kind.
 * Usage: bun scripts/phase-semantic-matrix.ts [playwright-json] [output-json] [campaign-coverage-json]
 * The JSON reporter must be from the current test run. Without it no
 * behavioral status is promoted. Never infer Phase equivalence from a census.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { WAITING_FOR_SURFACE_MODES } from '../src/lib/game/waiting-for-registry.ts';

type Stage = 'rendered' | 'legalOptions' | 'interaction' | 'engineResult' | 'phaseEquivalence';
type Evidence = { kind: string; file: string; title: string; stages: Stage[]; scope: string };
const cases: Evidence[] = [
  { kind: 'Priority', file: 'ux-decision.spec.ts', title: 'prioridad con pila vacía: contexto, una acción principal y cesión real', stages: ['rendered', 'legalOptions', 'interaction'], scope: 'Una cesión de prioridad con pila vacía; revisión avanza, no certifica todas las opciones.' },
  { kind: 'DeclareAttackers', file: 'phase-combat-hit.spec.ts', title: 'atacar: seleccionar en el campo y confirmar en Phase', stages: ['rendered', 'legalOptions', 'interaction'], scope: 'Una criatura y un destino, táctil a 320 px; revisión avanza.' },
  { kind: 'DeclareBlockers', file: 'phase-combat-hit.spec.ts', title: 'bloquear: elegir ambas criaturas y confirmar en Phase', stages: ['rendered', 'legalOptions', 'interaction'], scope: 'Una bloqueadora y un atacante, táctil a 320 px; revisión avanza.' },
  { kind: 'DeclareBlockers', file: 'ui-deck-10e.spec.ts', title: 'bloqueo real: asignar bloqueadora a un atacante y ver que Phase lo acepta', stages: ['rendered', 'legalOptions', 'interaction', 'engineResult'], scope: 'Partida natural de 10E con semilla 42; comprueba evento y rol de bloqueo para una pareja.' }
];
const text = readFileSync('client/src/adapter/types.ts', 'utf8');
const start = text.indexOf('export type WaitingFor =');
const end = text.indexOf(';\n\n', start + 24);
if (start < 0 || end < 0) throw new Error('WaitingFor no encontrado');
const kinds = [...new Set([...text.slice(start, end).matchAll(/^  \|\s*\{\s*type:\s*"([A-Za-z0-9_]+)"/gm)].map(m => m[1]))].sort();
if (cases.some(c => !kinds.includes(c.kind))) throw new Error('Caso de una variante ausente del contrato');
const reportPath = process.argv[2];
const reportBytes = reportPath ? readFileSync(reportPath) : null;
const report = reportBytes ? JSON.parse(reportBytes.toString()) : null;
type Spec = { title: string; file: string; tests: { status: string; results: { status: string }[] }[] };
const specs: Spec[] = [];
function visit(suites: { specs?: Spec[]; suites?: unknown[] }[]) {
  for (const suite of suites) {
    specs.push(...(suite.specs ?? []));
    visit((suite.suites ?? []) as typeof suites);
  }
}
if (report) visit(report.suites ?? []);
function passed(c: Evidence) {
  const matching = specs.filter(s => s.file.endsWith(c.file) && s.title === c.title);
  return matching.length === 1 && matching[0].tests.length > 0 && matching[0].tests.every(t =>
    t.status === 'expected' && t.results.length > 0 && t.results.every(r => r.status === 'passed'));
}
// Campaign examples are produced mechanically from trusted clicks, matching
// revision/actor/window and accepted worker responses. Verify source hashes so
// a stale analysis cannot silently promote changed campaign files.
type CampaignExample = { kind: string; file: string; sha256: string; scenario: string; action: string; step: number };
const campaignPath = process.argv[4];
const campaignBytes = campaignPath ? readFileSync(campaignPath) : null;
const campaign = campaignBytes ? JSON.parse(campaignBytes.toString()) as { groups: { kind: string; count: number; examples: CampaignExample[] }[] } : null;
for (const group of campaign?.groups ?? []) {
  if (!kinds.includes(group.kind) || group.count !== group.examples.length) throw new Error('Grupo de campaña incoherente');
  for (const example of group.examples) {
    if (example.kind !== group.kind || createHash('sha256').update(readFileSync(example.file)).digest('hex') !== example.sha256) {
      throw new Error(`Evidencia de campaña obsoleta: ${example.file}`);
    }
  }
}
const stageNames: Stage[] = ['rendered', 'legalOptions', 'interaction', 'engineResult', 'phaseEquivalence'];
const rows = kinds.map(kind => ({
  kind,
  registered: Object.prototype.hasOwnProperty.call(WAITING_FOR_SURFACE_MODES, kind),
  surface: WAITING_FOR_SURFACE_MODES[kind as keyof typeof WAITING_FOR_SURFACE_MODES] ?? null,
  stages: Object.fromEntries(stageNames.map(stage => {
    const evidence = cases.filter(c => c.kind === kind && c.stages.includes(stage) && passed(c))
      .map(({ file, title, scope }) => ({ file, title, scope }));
    if (stage === 'rendered' || stage === 'legalOptions' || stage === 'interaction') {
      const group = campaign?.groups.find(g => g.kind === kind);
      if (group?.count) evidence.push({
        file: campaignPath!, title: `Campañas: ${group.count} interacción(es) aceptadas`,
        scope: 'Ejemplos de control confiable, revisión y asiento correlacionados con respuesta aceptada; no demuestra todas las opciones ni equivalencia Phase.'
      });
    }
    return [stage, { status: evidence.length ? 'observed-example' : 'unverified', evidence }];
  }))
}));
const output = {
  schema: 1,
  definition: 'observed-example is partial case evidence, never exhaustive equivalence; unverified includes not run, failed, skipped and unmapped',
  reportSha256: reportBytes ? createHash('sha256').update(reportBytes).digest('hex') : null,
  campaignCoverageSha256: campaignBytes ? createHash('sha256').update(campaignBytes).digest('hex') : null,
  reportStart: report?.stats?.startTime ?? null,
  cases: cases.map(c => ({ ...c, passed: passed(c) })),
  rows
};
const json = JSON.stringify(output, null, 2) + '\n';
if (process.argv[3]) writeFileSync(process.argv[3], json); else process.stdout.write(json);
