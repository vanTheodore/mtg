import { describe, expect, test } from 'bun:test';

/**
 * UP-CLIENT-AUDIT 1.0 — prueba **diagnóstica**, no de conducta.
 *
 * `fixtures/adapter-contract/combat_damage_submissions.json` es el banco canónico
 * del reparto de daño: cuatro tableros impresos que el cliente oficial de Phase
 * usa para exigir que **cada modo ofrecido** funcione en **cada** tablero. El
 * fichero lo comparte el motor (lo lee `adapter_contract_fixtures.rs`), así que si
 * el pin cambia su forma, este test lo dice antes que nadie y sin depender de una
 * corrida de Rust.
 *
 * Lo que **no** es: no prueba que `DamageAssignment.svelte` sepa editar esos
 * tableros. Hoy sólo nombra las distribuciones que publica el motor; la
 * certificación de la hoja es de UX-COMBAT-RESOLUTION (ver
 * `docs/UX-COMBAT-RESOLUTION-PROPOSAL.md` §2.7 y §4).
 */

type Mode = 'Normal' | 'AsThoughUnblocked';

interface Prompt {
  type: string;
  data: {
    player?: number;
    attacker_id?: number;
    blocker_id?: number;
    total_damage?: number;
    blockers?: { blocker_id: number; lethal_minimum: number }[];
    attackers?: number[];
    assignment_modes?: Mode[];
    trample?: string | null;
    defending_player?: number;
    attack_target?: { type: string; data?: number };
    pw_loyalty?: number | null;
  };
}

interface Board {
  board: string;
  prompt: Prompt;
  responseSpec?: unknown;
  candidateIds?: number[];
  cases?: unknown[];
}

const boards = (await Bun.file(
  new URL('../../../../fixtures/adapter-contract/combat_damage_submissions.json', import.meta.url)
).json()) as Board[];

const byName = (name: string): Board => {
  const board = boards.find((entry) => entry.board === name);
  if (!board) throw new Error(`falta el tablero ${name} en la fixture canónica`);
  return board;
};

describe('contrato de la fixture canónica de reparto de daño', () => {
  test('publica los cuatro tableros impresos, con nombre único', () => {
    const names = boards.map((entry) => entry.board);
    expect([...names].sort()).toEqual(
      ['bandingBlocker', 'bearsDoubleBlocked', 'lastBlockerGone', 'loneWolfBlocked']
    );
    expect(new Set(names).size).toBe(names.length);
  });

  test('cada tablero abre una ventana de reparto con un único tipo del pin', () => {
    for (const board of boards) {
      expect(['AssignCombatDamage', 'AssignBlockerDamage']).toContain(board.prompt.type);
    }
  });

  test('loneWolfBlocked: 2 de daño y un mínimo letal de 4 (reparto no letal posible)', () => {
    const { prompt } = byName('loneWolfBlocked');
    expect(prompt.type).toBe('AssignCombatDamage');
    expect(prompt.data.total_damage).toBe(2);
    expect(prompt.data.blockers).toEqual([{ blocker_id: expect.any(Number), lethal_minimum: 4 }]);
    // El motor ofrece el modo neutral: sin él, este tablero no tendría forma de
    // colocar el exceso en ningún sitio.
    expect(prompt.data.assignment_modes).toEqual(['Normal', 'AsThoughUnblocked']);
    expect(prompt.data.trample).toBeNull();
  });

  test('bearsDoubleBlocked: dos bloqueadoras y **sólo** el modo normal', () => {
    const { prompt } = byName('bearsDoubleBlocked');
    expect(prompt.data.blockers).toHaveLength(2);
    expect(prompt.data.assignment_modes).toEqual(['Normal']);
  });

  test('lastBlockerGone: sin bloqueadoras, dos modos (la vía neutral)', () => {
    const { prompt } = byName('lastBlockerGone');
    expect(prompt.data.blockers).toEqual([]);
    expect(prompt.data.assignment_modes).toContain('AsThoughUnblocked');
  });

  test('bandingBlocker: la división de bloqueadora también lista sus modos', () => {
    const { prompt } = byName('bandingBlocker');
    expect(prompt.data.assignment_modes).toEqual(['Normal', 'AsThoughUnblocked']);
    expect(prompt.data.blockers?.[0]?.lethal_minimum).toBe(1);
  });

  test('todo modo ofrecido en un tablero tiene su caso declarado', () => {
    // El test de referencia del cliente oficial exige cobertura por modo y tablero.
    // Aquí sólo se comprueba que la fixture lo declara: si un modo se ofrece sin
    // caso, el banco de pruebas de la hoja no podría exigirlo.
    for (const board of boards) {
      const modes = board.prompt.data.assignment_modes ?? ['Normal'];
      const declared = JSON.stringify(board.cases ?? []);
      for (const mode of modes) {
        expect(declared).toContain(mode);
      }
    }
  });
});
