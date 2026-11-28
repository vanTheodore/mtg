#!/usr/bin/env bun
/** Execute a selection of ORIGINAL libtest cases. A listing is not a result. */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import pin from '../docs/PHASE-UPSTREAM-PIN.json';

const [target, ...filters] = process.argv.slice(2);
if (!target || filters.length === 0) throw new Error('Usage: phase-source-run.ts TARGET FILTER... (or --all)');
const cargo = ['cargo', 'test', '--locked', '-p', 'phase-engine', '--test', target, '--'];
async function harness(args: string[]) {
  const child = Bun.spawn([...cargo, ...args], { stdout: 'pipe', stderr: 'inherit' });
  const [text, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  return { text, code };
}

const list = await harness(['--list']);
if (list.code !== 0) throw new Error(`No se pudo registrar ${target}: ${list.code}`);
const registered = [...list.text.matchAll(/^(.+): test$/gm)].map((m) => m[1]);
const names = new Set<string>();
for (const filter of filters) {
  // Module prefixes end in ::; fully qualified case names are exact. The
  // unqualified historical Ripple/Hellrider/Cavalcade filters are substrings.
  const matches = registered.filter((name) => filter === '--all' || (filter.endsWith('::')
    ? name.startsWith(filter) : filter.includes('::') ? name === filter : name.includes(filter)));
  if (!filter || !matches.length) throw new Error(`${target}: filtro vacío o sin casos: ${filter}`);
  for (const name of matches) names.add(name);
}

// Nightly libtest emits a terminal event per test, including ignored tests.
// --exact ensures a dependency with a similar name can't pad the counts.
const { code, text } = await harness(['--test-threads=1', '-Z', 'unstable-options', '--format=json', '--exact', ...names]);
type Outcome = 'ok' | 'failed' | 'ignored';
const outcomes = new Map<string, Outcome>();
for (const line of text.trim().split('\n').filter(Boolean)) {
  const event = JSON.parse(line);
  if (event.type !== 'test' || !['ok', 'failed', 'ignored'].includes(event.event)) continue;
  if (!names.has(event.name) || outcomes.has(event.name)) throw new Error(`Resultado inesperado o duplicado: ${event.name}`);
  outcomes.set(event.name, event.event);
  if (event.event === 'failed') console.error(`::error title=${target}::${event.name} FAILED\n${event.stdout ?? ''}`);
}
function count(cases: string[]) {
  const passed = cases.filter((n) => outcomes.get(n) === 'ok').length;
  const failed = cases.filter((n) => outcomes.get(n) === 'failed').length;
  const ignored = cases.filter((n) => outcomes.get(n) === 'ignored').length;
  return { registered: cases.length, selected: cases.filter((n) => names.has(n)).length, executed: passed + failed, passed, failed, ignored };
}
const totals = count(registered);
const modules = [...new Set(registered.map((n) => n.split('::')[0]))].map((module) => ({
  module, ...count(registered.filter((n) => n.startsWith(module + '::')))
}));
const report = { pin: pin.commit, target, filters, totals, modules, registered, selected: [...names], outcomes: Object.fromEntries(outcomes) };
mkdirSync('test-results/phase', { recursive: true });
writeFileSync(`test-results/phase/${target}.json`, JSON.stringify(report, null, 2));
const summary = [`### ${target}`, '| Módulo | Registradas | Seleccionadas | Ejecutadas | Aprobadas | Fallidas | Ignoradas |', '|---|---:|---:|---:|---:|---:|---:|',
  ...[...modules, { module: 'Total', ...totals }].map((m) => `| ${m.module} | ${m.registered} | ${m.selected} | ${m.executed} | ${m.passed} | ${m.failed} | ${m.ignored} |`), ''].join('\n');
console.log(summary);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
console.log(`::notice title=${target}::${JSON.stringify(totals)}`);
if (code !== 0 || totals.failed || totals.executed === 0 || outcomes.size !== names.size) {
  throw new Error(`${target}: ejecución incompleta o fallida (exit=${code}, resultados=${outcomes.size}/${names.size})`);
}
