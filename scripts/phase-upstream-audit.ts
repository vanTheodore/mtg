#!/usr/bin/env bun
/** Offline audit of the local Phase pin and the WaitingFor presentation census.
 * This checks provenance and registry coverage, not visual or gameplay parity.
 */
import { readFileSync } from 'node:fs';
import { WAITING_FOR_SURFACE_MODES } from '../src/lib/game/waiting-for-registry.ts';

const pin = JSON.parse(readFileSync('docs/PHASE-UPSTREAM-PIN.json', 'utf8')) as { origin: string; commit: string; version: string };
const verify = Bun.spawnSync(['bun', 'scripts/verify-engine.ts'], { stdout: 'pipe', stderr: 'pipe' });
let engine: unknown;
try { engine = JSON.parse(verify.stdout.toString()); }
catch { engine = { ok: false, error: verify.stderr.toString() || 'No se pudo interpretar engine:verify' }; }

const client = readFileSync('client/src/adapter/types.ts');
const mirror = readFileSync('crates/phase-engine/client-mirror/types.ts');
const text = client.toString('utf8');
const start = text.indexOf('export type WaitingFor =');
const end = text.indexOf(';\n\n', start + 24);
if (start < 0 || end < 0) throw new Error('No se encontró la unión WaitingFor completa en el contrato');
const variants = [...new Set([...text.slice(start, end).matchAll(/^  \|\s*\{\s*type:\s*"([A-Za-z0-9_]+)"/gm)].map((match) => match[1]))].sort();
const registered = Object.keys(WAITING_FOR_SURFACE_MODES).sort();
const missing = variants.filter((kind) => !registered.includes(kind));
const extra = registered.filter((kind) => !variants.includes(kind));
const modes: Record<string, number> = {};
for (const mode of Object.values(WAITING_FOR_SURFACE_MODES)) modes[mode] = (modes[mode] ?? 0) + 1;
const mirrorEqual = client.equals(mirror);
const ok = verify.exitCode === 0 && mirrorEqual && variants.length > 0 && missing.length === 0 && extra.length === 0;
console.log(JSON.stringify({
  scope: 'Comprobación local de procedencia y cobertura de registro; no verifica equivalencia visual ni de comportamiento.',
  upstream: pin,
  engine,
  adapterMirrorEqual: mirrorEqual,
  waitingFor: { count: variants.length, registered: registered.length, modes, missing, extra },
  ok
}, null, 2));
if (!ok) process.exitCode = 1;
