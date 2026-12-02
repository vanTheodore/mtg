#!/usr/bin/env bun
/**
 * TECH-DEPS · ¿las fixtures derivadas siguen siendo reproducibles por **este**
 * runtime?
 *
 * El bundle `game-scenario-fixtures` se direcciona por contenido (motor Rust +
 * generador + derivador). Ese direccionamiento **no** incluye la versión de Bun,
 * a propósito: los contratos los produce Rust y el derivador es una transformación
 * determinista de JSON. Pero «a propósito» no es evidencia.
 *
 * Este verificador vuelve a ejecutar el derivador con el Bun que esté instalado,
 * sobre una copia de los fixtures base restaurados, y exige que los seis archivos
 * `combat-decl-*` salgan **byte a byte** idénticos a los del bundle. Si un salto de
 * runtime cambiara la transformación, el job de fixtures lo dice aquí en vez de
 * servir un bundle que ya no se puede reconstruir.
 *
 * No genera, no publica y no escribe en el directorio del bundle: trabaja en un
 * directorio temporal y falla con el nombre exacto del archivo que difiere.
 *
 * Usage: bun scripts/verify-derived-fixtures.ts --dir static/e2e-scenarios
 */
import { copyFileSync, mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/** Fixtures que produce `scripts/derive-combat-fixtures.ts`. */
export const DERIVED = [
  'combat-decl-two-attackers',
  'combat-decl-two-blockers',
  'combat-decl-menace',
  'combat-decl-wide-blocker',
  'combat-decl-other-seat',
  'combat-decl-no-actor'
] as const;

/** Bases que el derivador lee; sin ellas no puede reproducir nada. */
export const BASES = ['declare-attackers', 'declare-blockers'] as const;

export function firstDifference(expected: Buffer, actual: Buffer): string | null {
  if (expected.equals(actual)) return null;
  const limit = Math.min(expected.length, actual.length);
  for (let i = 0; i < limit; i += 1) {
    if (expected[i] !== actual[i]) {
      return `byte ${i} (esperado 0x${expected[i]!.toString(16)}, obtenido 0x${actual[i]!.toString(16)})`;
    }
  }
  return `longitud ${expected.length} vs ${actual.length}`;
}

function main(): void {
  const dirIndex = process.argv.indexOf('--dir');
  const dir = resolve(dirIndex >= 0 ? process.argv[dirIndex + 1]! : 'static/e2e-scenarios');

  for (const id of [...BASES, ...DERIVED]) {
    if (!existsSync(join(dir, `${id}.json`))) {
      throw new Error(`falta ${id}.json en ${dir}: el bundle no está completo`);
    }
  }

  const work = mkdtempSync(join(tmpdir(), 'mesa-derived-'));
  try {
    for (const id of BASES) copyFileSync(join(dir, `${id}.json`), join(work, `${id}.json`));
    const child = Bun.spawnSync(['bun', 'scripts/derive-combat-fixtures.ts', work], {
      stdout: 'pipe',
      stderr: 'pipe',
      cwd: resolve(import.meta.dir, '..')
    });
    if (child.exitCode !== 0) {
      throw new Error(`el derivador falló:\n${child.stderr.toString()}`);
    }
    for (const id of DERIVED) {
      const produced = join(work, `${id}.json`);
      if (!existsSync(produced)) throw new Error(`el derivador no escribió ${id}.json`);
      const difference = firstDifference(readFileSync(join(dir, `${id}.json`)), readFileSync(produced));
      if (difference) {
        throw new Error(`${id}.json no se reproduce con este runtime: ${difference}`);
      }
      console.log(`reproducible ${id}.json`);
    }
    console.log(`derivadas verificadas: ${DERIVED.length} archivos byte a byte (Bun ${Bun.version})`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) main();
