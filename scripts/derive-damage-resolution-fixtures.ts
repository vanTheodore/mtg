#!/usr/bin/env bun
/**
 * UX-COMBAT-RESOLUTION · generador canónico de ventanas de daño.
 *
 * No fabrica ninguna ventana: arranca una `GameScenario` real, **juega acciones
 * reales** con `GameRunner` (por la ABI del WASM E2E) hasta que Phase abre el
 * `AssignCombatDamage`/`AssignBlockerDamage`, y **afirma el contrato antes de
 * escribir**. Si una afirmación falla, no se escribe nada y el script sale con
 * código 1: una fixture a medias es peor que ninguna.
 *
 * Qué se afirma (sobre la ventana viva, no sobre la fixture):
 *   1. el tipo de ventana es el esperado;
 *   2. `derived.waiting_for_identity` existe (identidad para ligar el borrador);
 *   3. el actor publicado (`player`) es el esperado;
 *   4. los destinos publicados son exactamente los de la receta —ninguno de más,
 *      ninguno de menos: una bloqueadora que abandonó el combate no aparece—;
 *   5. el total del modo normal es el publicado (`combat_damage_normal_total`),
 *      y `0` explícito es distinto de ausente;
 *   6. cada modo ofrecido tiene al menos una acción legal del mismo tipo;
 *   7. la sugerencia del motor, si existe, encaja con la ventana y con la suma;
 *   8. ninguna acción legal de daño contradice la ventana (misma fuente, mismo
 *      conjunto de destinos, suma dentro del total).
 *
 * Lo que este script **no** hace: no escribe una fixture reiniciable. El ABI
 * del motor sólo expone el estado **proyectado** para un asiento
 * (`project_state(&filtered)`), y ese estado no vuelve a entrar por
 * `InitRequest`/`ScenarioInitRequest` (le faltan campos que la proyección
 * oculta, p. ej. `mana`). Por eso la evidencia que produce es el **contrato
 * afirmado sobre la ventana viva** —que es lo que se certifica— y no una
 * fixture que la interfaz pueda abrir; para eso están las canónicas del
 * generador Rust (`combat-multi-block`, `combat-trample`, …), que sí salen del
 * estado completo.
 *
 * Uso:
 *   bun scripts/derive-damage-resolution-fixtures.ts            # escribe
 *   bun scripts/derive-damage-resolution-fixtures.ts --check     # compara
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { buildImports } from '../src/lib/engine/wasm-imports.ts';
import { projectDamageWindow, suggestionFits, createDraft } from '../src/lib/game/resolution.ts';
import type { EngineSnapshot, GameAction } from '../src/lib/engine/types.ts';

const OP_E2E_SCENARIO = 5;
const OP_ACTION = 2;

const SCENARIOS = 'static/e2e-scenarios';
const OUT = '.cache/combat-resolution';
const WASM = 'static/wasm-e2e/mtg_engine_wasm_e2e.wasm';
const check = process.argv.includes('--check');

interface Recipe {
  id: string;
  base: string;
  /** Acciones reales que llevan la partida hasta la ventana de daño. */
  play: (snapshot: EngineSnapshot) => GameAction[];
  expect: {
    kind: 'AssignCombatDamage' | 'AssignBlockerDamage';
    actor: number;
    total: number;
    destinations: number[];
    trample: string | null;
    modes: string[];
  };
}

const RECIPES: Recipe[] = [
  {
    // Un atacante 6/6 contra dos bloqueadoras 3/3: CR 510.1c obliga a repartir y
    // Phase abre la ventana. Aquí se certifica el reparto **libre** (sin orden
    // letal) con la sugerencia real del motor.
    id: 'resolution-multi-block',
    base: 'combat-decl-two-blockers',
    play: () => [{ type: 'DeclareBlockers', data: { assignments: [[2, 1], [101, 1]] } } as unknown as GameAction],
    expect: {
      kind: 'AssignCombatDamage',
      actor: 0,
      total: 2,
      destinations: [2, 101],
      trample: null,
      modes: ['Normal']
    }
  }
];

/* --------------------------- motor real --------------------------- */

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

const wasmBytes = readFileSync(WASM);
let memory: WebAssembly.Memory | null = null;
const module = await WebAssembly.compile(wasmBytes);
const imports = buildImports(WebAssembly.Module.imports(module), {
  now: () => performance.now(),
  random: (dest: Uint8Array) => {
    for (let offset = 0; offset < dest.length; offset += 65_536) {
      crypto.getRandomValues(dest.subarray(offset, Math.min(offset + 65_536, dest.length)));
    }
    return 0;
  },
  memory: () => {
    if (!memory) throw new Error('memoria WASM sin inicializar');
    return memory.buffer;
  }
});
const instance = (await WebAssembly.instantiate(module, imports)) as unknown as WebAssembly.Instance;
const exports_ = instance.exports as unknown as {
  memory: WebAssembly.Memory;
  mtg_alloc(len: number): number;
  mtg_free(ptr: number, len: number): void;
  mtg_request(op: number, ptr: number, len: number): bigint;
};
memory = exports_.memory;

function call(op: number, payload: unknown): EngineSnapshot {
  const input = new TextEncoder().encode(JSON.stringify(payload));
  const ptr = exports_.mtg_alloc(input.length);
  if (!ptr) throw new Error('asignación WASM inválida');
  new Uint8Array(memory!.buffer, ptr, input.length).set(input);
  let packed = 0n;
  try {
    packed = exports_.mtg_request(op, ptr, input.length);
  } finally {
    exports_.mtg_free(ptr, input.length);
  }
  const outPtr = Number(packed >> 32n);
  const outLen = Number(packed & 0xffffffffn);
  const bytes = new Uint8Array(memory!.buffer, outPtr, outLen).slice();
  exports_.mtg_free(outPtr, outLen);
  return JSON.parse(new TextDecoder().decode(bytes)) as EngineSnapshot;
}

/* --------------------------- utilidades --------------------------- */

const failures: string[] = [];
function assert(condition: boolean, message: string) {
  if (!condition) failures.push(message);
}

function scenarioOf(id: string) {
  const path = join(SCENARIOS, `${id}.json`);
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, 'utf8')) as { id: string; seed: number; state: unknown };
}

function digestOf(value: unknown): string {
  return sha(new TextEncoder().encode(JSON.stringify(value)));
}

/* --------------------------- recetas --------------------------- */

interface Derived {
  id: string;
  base: string;
  provenance: {
    generator: string;
    wasm_sha256: string;
    base_fixture: string;
    base_state_sha256: string;
    actions: string[];
    asserted: string[];
  };
  seed: number;
  state: unknown;
  viewers: number[];
  expectations: {
    kind: string;
    identity: string;
    actor: number;
    revision: number;
    total: number | null;
    published_power: number | null;
    trample: string | null;
    modes: string[];
    destinations: { id: number; role: string; lethal_minimum: number | null }[];
    suggestion: unknown;
    legal_modes: string[];
  };
}

const derived: Derived[] = [];

for (const recipe of RECIPES) {
  const base = scenarioOf(recipe.base);
  if (!base) {
    console.error(`· ${recipe.id}: falta la fixture base ${recipe.base}; no se deriva nada.`);
    continue;
  }
  let snapshot = call(OP_E2E_SCENARIO, { id: base.id, seed: base.seed, state: base.state });
  assert(snapshot.ok === true, `${recipe.id}: la fixture base no arranca (${snapshot.error ?? 'sin detalle'})`);
  const played: GameAction[] = recipe.play(snapshot);
  for (const action of played) {
    snapshot = call(OP_ACTION, {
      actor: snapshot.viewer,
      action,
      expected_revision: snapshot.revision
    });
    assert(
      snapshot.ok === true,
      `${recipe.id}: la acción ${action.type} no fue aceptada (${(snapshot as { error?: string }).error ?? 'sin detalle'})`
    );
    if (snapshot.ok !== true) break;
  }
  if (!snapshot.ok) break;

  // Pasar prioridad es juego real: la ventana de daño llega cuando ambos
  // asientos han cedido la prioridad, no porque el generador la invoque.
  const passed: GameAction[] = [];
  for (let step = 0; step < 8 && snapshot.state.waiting_for.type === 'Priority'; step += 1) {
    const action = { type: 'PassPriority' } as unknown as GameAction;
    snapshot = call(OP_ACTION, { actor: snapshot.derived.unique_authorized_submitter ?? snapshot.viewer, action, expected_revision: snapshot.revision });
    assert(snapshot.ok === true, `${recipe.id}: no se pudo pasar prioridad (${(snapshot as { error?: string }).error ?? 'sin detalle'})`);
    if (!snapshot.ok) break;
    passed.push(action);
  }
  played.push(...passed);

  const window = projectDamageWindow(snapshot);
  if (!window) {
    failures.push(`${recipe.id}: Phase no abrió una ventana de daño (waiting_for=${snapshot.state.waiting_for.type})`);
    break;
  }

  // 1–6: contrato publicado.
  assert(window.kind === recipe.expect.kind, `${recipe.id}: ventana ${window.kind} ≠ ${recipe.expect.kind}`);
  assert(window.identity.length > 0, `${recipe.id}: sin identidad de ventana`);
  assert(window.actor === recipe.expect.actor, `${recipe.id}: actor ${window.actor} ≠ ${recipe.expect.actor}`);
  const published = window.destinations.map((row) => row.id).sort((a, b) => a - b);
  assertWrapped(recipe.id, 'destinos', published, [...recipe.expect.destinations].sort((a, b) => a - b));
  assert(window.normalTotal === recipe.expect.total, `${recipe.id}: total ${window.normalTotal} ≠ ${recipe.expect.total}`);
  assert(window.normalTotal !== null, `${recipe.id}: el pin no publicó el total del modo normal`);
  assert(window.trample === recipe.expect.trample, `${recipe.id}: trample ${window.trample} ≠ ${recipe.expect.trample}`);
  assertWrapped(recipe.id, 'modos', window.modes, recipe.expect.modes);

  const candidates = (snapshot.legal?.actions ?? []).filter(
    (action) => action.type === 'AssignCombatDamage' || action.type === 'AssignBlockerDamage'
  );
  assert(candidates.length > 0, `${recipe.id}: la ventana no publica ninguna acción de daño legal`);
  for (const mode of window.modes) {
    const offered = candidates.some((action) => {
      if (action.type !== window.kind) return false;
      const payload = (action.data ?? {}) as { mode?: string };
      return mode === 'Normal' ? (payload.mode ?? 'Normal') === 'Normal' : payload.mode === mode;
    });
    assert(offered, `${recipe.id}: ningún candidato legal cubre el modo ${mode}`);
  }
  for (const action of candidates) {
    assert(action.type === window.kind, `${recipe.id}: un candidato ${action.type} contradice la ventana ${window.kind}`);
    const payload = (action.data ?? {}) as {
      assignments?: [number, number][];
      trample_damage?: number;
      controller_damage?: number;
    };
    const sum = (payload.assignments ?? []).reduce((total, [, amount]) => total + amount, 0)
      + (payload.trample_damage ?? 0) + (payload.controller_damage ?? 0);
    assert(
      window.normalTotal === null || sum <= window.normalTotal,
      `${recipe.id}: un candidato legal suma ${sum} sobre un total de ${window.normalTotal}`
    );
    for (const [id] of payload.assignments ?? []) {
      assert(published.includes(id), `${recipe.id}: un candidato legal asigna a ${id}, que no está publicado`);
    }
  }

  // 7: la sugerencia del motor debe encajar tal cual.
  if (window.suggestion) {
    assert(suggestionFits(window, createDraft(window)), `${recipe.id}: la sugerencia del motor no encaja con la ventana`);
  }

  const baseStateSha = digestOf(base.state);
  derived.push({
    id: recipe.id,
    base: recipe.base,
    provenance: {
      generator: 'scripts/derive-damage-resolution-fixtures.ts',
      wasm_sha256: sha(wasmBytes),
      base_fixture: recipe.base,
      base_state_sha256: baseStateSha,
      actions: played.map((action) => JSON.stringify(action)),
      asserted: [
        'kind',
        'waiting_for_identity',
        'actor',
        'destinations',
        'combat_damage_normal_total',
        'trample',
        'assignment_modes',
        'legal-actions-consistent',
        'suggestion-fits'
      ]
    },
    seed: base.seed,
    state: snapshot.state,
    // La misma ventana proyectada a los dos asientos: el que decide y el que no.
    viewers: [snapshot.viewer, 1 - snapshot.viewer],
    expectations: {
      kind: window.kind,
      identity: window.identity,
      actor: window.actor,
      revision: window.revision,
      total: window.normalTotal,
      published_power: window.publishedPower,
      trample: window.trample,
      modes: window.modes,
      destinations: window.destinations,
      suggestion: window.suggestion,
      legal_modes: [...new Set(candidates.map((action) => ((action.data ?? {}) as { mode?: string }).mode ?? 'Normal'))]
    }
  });
}

function assertWrapped(id: string, label: string, actual: unknown, expected: unknown) {
  assert(JSON.stringify(actual) === JSON.stringify(expected), `${id}: ${label} ${JSON.stringify(actual)} ≠ ${JSON.stringify(expected)}`);
}

if (failures.length) {
  console.error('Contrato de la ventana incumplido; no se escribe ninguna fixture:');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

mkdirSync(OUT, { recursive: true });
let written = 0;
for (const entry of derived) {
  // El estado de la fixture es el de la ventana viva; las gemelas cambian sólo
  // el asiento del visor, nunca el estado.
  const files: [string, unknown][] = [[`${entry.id}.json`, { id: entry.id, seed: entry.seed, state: entry.state }]];
  for (const viewer of entry.viewers) {
    if (viewer === entry.viewers[0]) continue;
    files.push([`${entry.id}-away.json`, { id: `${entry.id}-away`, seed: entry.seed, state: entry.state, viewer }]);
  }
  files.push([`${entry.id}.meta.json`, entry]);
  for (const [name, payload] of files) {
    const path = join(OUT, name);
    const text = `${JSON.stringify(payload, null, 2)}\n`;
    if (check) {
      const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
      if (current !== text) {
        console.error(`✗ ${path} no coincide con la re-derivación.`);
        process.exit(1);
      }
      continue;
    }
    writeFileSync(path, text);
    written += 1;
  }
  console.log(`✓ ${entry.id}: ${entry.expectations.kind} · total ${entry.expectations.total} · destinos ${entry.expectations.destinations.length} · modos ${entry.expectations.modes.join('/')}`);
}

if (check) console.log(`✓ ${derived.length} fixtures reproducen byte a byte.`);
else console.log(`✓ ${derived.length} recetas verificadas, ${written} artefactos de evidencia en ${OUT}.`);
