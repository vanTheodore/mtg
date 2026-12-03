import { describe, expect, test } from 'bun:test';

/**
 * UP-CLIENT-AUDIT 1.0 — prueba **diagnóstica sobre los datos**, no de conducta.
 *
 * `fixtures/adapter-contract/combat_damage_submissions.json` es el banco canónico
 * del reparto de daño: cuatro tableros impresos con la ventana que el motor abre y
 * los casos que declara. El fichero lo comparte el motor (lo lee
 * `adapter_contract_fixtures.rs`), así que si el pin cambia su forma, este test lo
 * dice sin depender de una corrida de Rust.
 *
 * Alcance exacto, para no venderlo de más:
 *
 * - **Comprueba** que la fixture declara los cuatro tableros, de qué tipo es cada
 *   ventana, qué modos ofrece cada una y qué casos declara por modo.
 * - **No comprueba** que un caso se ejecute bien: que una lista de casos *nombre*
 *   un modo no demuestra que el motor acepte ese envío ni que la hoja sepa
 *   componerlo. La certificación funcional es de **UX-COMBAT-RESOLUTION**
 *   (`docs/UX-COMBAT-RESOLUTION-PROPOSAL.md` §4) y hoy **no existe**.
 * - **No cubre** `AssignBlockerDamage`: los cuatro tableros son
 *   `AssignCombatDamage` —incluido el que se llama `bandingBlocker`, cuyo nombre
 *   alude a banding pero cuya ventana es la del atacante—, así que la división de
 *   bloqueadora sigue **sin escenario canónico propio** (RC-1, §4).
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

interface Case {
  action: { type: string; data: { mode?: Mode; assignments?: [number, number][]; trample_damage?: number; controller_damage?: number } };
  submission?: { interactionId?: string; response?: { type: string; data?: Record<string, unknown> } };
}

interface Board {
  board: string;
  prompt: Prompt;
  responseSpec?: { type: string; data?: { total?: number; modes?: string[]; confirm?: string } };
  candidateIds?: number[];
  cases?: Case[];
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

  test('bandingBlocker: pese al nombre, es una ventana del **atacante** con letal 1', () => {
    const { prompt } = byName('bandingBlocker');
    expect(prompt.type).toBe('AssignCombatDamage');
    expect(prompt.data.assignment_modes).toEqual(['Normal', 'AsThoughUnblocked']);
    expect(prompt.data.blockers?.[0]?.lethal_minimum).toBe(1);
  });

  test('los cuatro tableros son ventanas del atacante: no hay escenario de división de bloqueadora', () => {
    // El nombre `bandingBlocker` alude a banding, no al tipo de ventana. Medido en
    // el pin: los cuatro son `AssignCombatDamage`. Se afirma a propósito, para que
    // nadie lea la fixture como cobertura de `AssignBlockerDamage`: ese escenario
    // canónico sigue pendiente (RC-1).
    expect(boards.map((board) => board.prompt.type)).toEqual([
      'AssignCombatDamage',
      'AssignCombatDamage',
      'AssignCombatDamage',
      'AssignCombatDamage'
    ]);
    expect(boards.some((board) => board.prompt.type === 'AssignBlockerDamage')).toBe(false);
  });

  test('cada modo ofrecido tiene al menos un caso declarado (declaración, no ejecución)', () => {
    // Estructural, no una búsqueda de texto: se leen los `action.data.mode` de los
    // casos y se comparan con los modos que la ventana ofrece. Que el caso exista
    // NO demuestra que el motor lo acepte; sólo que el banco de pruebas lo declara.
    for (const board of boards) {
      const offered = board.prompt.data.assignment_modes ?? ['Normal'];
      const declared = new Set((board.cases ?? []).map((entry) => entry.action.data.mode));
      for (const mode of offered) {
        expect(declared.has(mode)).toBe(true);
      }
      expect(declared.size).toBe(offered.length);
    }
  });

  test('responseSpec declara el total que el modo normal debe sumar, el cero incluido', () => {
    const totals = boards.map((board) => board.responseSpec?.data?.total);
    expect(totals).toEqual([2, 2, 0, 2]);
    const lastBlockerGone = byName('lastBlockerGone');
    expect(lastBlockerGone.responseSpec?.data?.total).toBe(0);
    expect(lastBlockerGone.prompt.data.blockers).toEqual([]);
  });
});
