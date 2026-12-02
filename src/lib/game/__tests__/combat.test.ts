import { expect, test, describe } from 'bun:test';
import {
  attackTargetLabel,
  blockAssignmentCheck,
  blockCapacity,
  blockersOf,
  blockPairsOf,
  combatAuthority,
  combatRefusal,
  combatWindowActor,
  declarationModel,
  isAssigned,
  isCombatDeclarationAction,
  isCombatWindow,
  legalBlockTargets,
  requiredBlockers,
  type BlockDraft
} from '../combat';
import type { EngineSnapshot } from '../../engine/types';

const names: Record<string, string> = {
  '10': 'Savannah Lions',
  '20': 'Serra Angel',
  '21': 'Grizzly Bears',
  '22': 'Youthful Knight',
  '11': 'Silver Knight',
  '30': 'Ajani, Caller of the Pride'
};

const objects = Object.fromEntries(
  Object.entries(names).map(([id, name]) => [id, { id: Number(id), card_id: Number(id), owner: 0, controller: 0, zone: 'Battlefield', name }])
);

function snap(type: string, data: Record<string, unknown>, viewer = 0, combat?: Record<string, unknown>): EngineSnapshot {
  return {
    ok: true, viewer, seed: 7, revision: 12, actions_applied: 12, metrics: {},
    state: {
      turn_number: 3, active_player: 0, priority_player: 0, phase: type, players: [], battlefield: [10, 20, 21, 22],
      stack: [], exile: [], objects,
      waiting_for: { type, data },
      combat: combat ?? { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} }
    },
    derived: {}, legal: { actions: [], spell_costs: {}, by_object: {} }
  } as unknown as EngineSnapshot;
}

describe('autoridad de la ventana de combate', () => {
  test('el asiento sale de `data.player`, no del jugador activo', () => {
    const blockers = snap('DeclareBlockers', { player: 1, valid_blocker_ids: [20] });
    expect(combatWindowActor(blockers)).toBe(1);
    expect(combatAuthority(blockers).canAct).toBe(false); // el visor es 0
    expect(combatAuthority({ ...blockers, viewer: 1 } as EngineSnapshot).canAct).toBe(true);
  });

  test('las cuatro ventanas están cubiertas y una ventana ajena a combate no lo está', () => {
    for (const type of ['DeclareAttackers', 'DeclareBlockers', 'AssignCombatDamage', 'AssignBlockerDamage']) {
      expect(isCombatWindow(snap(type, { player: 0 }))).toBe(true);
    }
    expect(isCombatWindow(snap('Priority', { player: 0 }))).toBe(false);
    expect(combatAuthority(snap('Priority', { player: 0 })).reason).toBe('not-combat');
    expect(combatAuthority(null).canAct).toBe(false);
  });

  test('sin actor publicado no se inventa una restricción', () => {
    const anonymous = snap('DeclareAttackers', { valid_attacker_ids: [10] });
    expect(combatWindowActor(anonymous)).toBeNull();
    expect(combatAuthority(anonymous)).toMatchObject({ canAct: true, reason: 'unknown-actor' });
  });

  test('el asiento que no decide conserva la ventana para mirar, no para actuar', () => {
    const other = snap('DeclareAttackers', { player: 1 }, 0);
    expect(combatAuthority(other)).toMatchObject({ window: 'DeclareAttackers', actor: 1, viewer: 0, canAct: false, reason: 'other-seat' });
  });
});

describe('la declaración ajena no se envía', () => {
  test('se explica de quién es la ventana, con los dos asientos', () => {
    const other = snap('DeclareAttackers', { player: 1 }, 0);
    expect(combatRefusal(combatAuthority(other))).toBe(
      'Esta ventana de combate es del jugador 2: tu asiento (1) no puede declarar aquí.'
    );
  });

  test('quien decide no recibe negativa, y una ventana que no es de combate tampoco', () => {
    expect(combatRefusal(combatAuthority(snap('DeclareAttackers', { player: 0 }, 0)))).toBeNull();
    expect(combatRefusal(combatAuthority(snap('Priority', { player: 0 }, 0)))).toBeNull();
  });

  test('sin actor publicado no se inventa una negativa', () => {
    expect(combatRefusal(combatAuthority(snap('DeclareBlockers', {}, 0)))).toBeNull();
  });

  test('las cuatro acciones de combate se identifican como declaración', () => {
    for (const type of ['DeclareAttackers', 'DeclareBlockers', 'AssignCombatDamage', 'AssignBlockerDamage']) {
      expect(isCombatDeclarationAction({ type, data: {} } as never)).toBe(true);
    }
    expect(isCombatDeclarationAction({ type: 'PassPriority', data: {} } as never)).toBe(false);
  });
});

describe('borrador relacional de bloqueos (sin supuestos 1:1)', () => {
  test('un par por asignación, en orden estable, y una bloqueadora con dos atacantes', () => {
    const draft: BlockDraft = { '20': [10, 11], '21': [10] };
    expect(blockPairsOf(draft)).toEqual([[20, 10], [20, 11], [21, 10]]);
    expect(blockersOf(draft, 10)).toEqual([20, 21]);
    expect(blockersOf(draft, 11)).toEqual([20]);
    expect(isAssigned(draft, 20, 11)).toBe(true);
    expect(isAssigned(draft, 21, 11)).toBe(false);
    expect(blockPairsOf({})).toEqual([]);
  });

  test('`block_capacities` se lee tal cual: `null` es «cualquiera», ausente es 1', () => {
    const s = snap('DeclareBlockers', { player: 0, block_capacities: { '20': 2, '21': null } });
    expect(blockCapacity(s, 20)).toBe(2);
    expect(blockCapacity(s, 21)).toBe(Infinity);
    expect(blockCapacity(s, 22)).toBe(1);
    expect(blockCapacity(null, 20)).toBe(1);
  });

  test('una asignación se acepta sólo si es legal y cabe en el cupo', () => {
    const s = snap('DeclareBlockers', {
      player: 0,
      valid_block_targets: { '20': [10, 11], '21': [10] },
      block_capacities: { '20': 1, '21': null }
    });
    expect(blockAssignmentCheck(s, {}, 20, 10)).toEqual({ ok: true });
    expect(blockAssignmentCheck(s, { '20': [10] }, 20, 11)).toEqual({ ok: false, reason: 'not-a-blocker' });
    expect(blockAssignmentCheck(s, { '20': [10] }, 20, 10)).toEqual({ ok: true });
    // `null` es «cualquier número»: el segundo par sigue siendo legal.
    expect(blockAssignmentCheck(s, { '21': [10] }, 21, 10)).toEqual({ ok: true });
    // Un atacante que no está en el conjunto publicado nunca entra.
    expect(blockAssignmentCheck(s, {}, 21, 11)).toEqual({ ok: false, reason: 'not-a-blocker' });
  });

  test('los conjuntos legales y los requisitos son los del motor', () => {
    const s = snap('DeclareBlockers', {
      player: 0,
      valid_block_targets: { '20': [10], '21': [10, 11] },
      block_requirements: { '10': { count: 2, sources: [10] } },
      must_be_blocked_targets: { '10': [20] },
      blocker_constraints: { '22': { kind: 'CantBlock' } }
    });
    expect(legalBlockTargets(s, 21)).toEqual([10, 11]);
    expect(legalBlockTargets(s, 22)).toEqual([]);
    expect(requiredBlockers(s, 10)).toEqual({ count: 2, sources: [10] });
    expect(requiredBlockers(s, 11)).toBeNull();
  });
});

describe('modelo de la declaración', () => {
  const state = snap(
    'DeclareBlockers',
    {
      player: 0,
      valid_blocker_ids: [20, 21],
      valid_block_targets: { '20': [10, 11], '21': [10] },
      block_capacities: { '20': 2, '21': 1 },
      block_requirements: { '10': { count: 2, sources: [10] } },
      must_be_blocked_targets: { '10': [21] }
    },
    0,
    {
      attackers: [
        { object_id: 10, defending_player: 1, attack_target: { type: 'Player', data: 1 }, blocked: false },
        { object_id: 11, defending_player: 1, attack_target: { type: 'Planeswalker', data: 30 }, blocked: false }
      ],
      blocker_assignments: {},
      blocker_to_attacker: {}
    }
  );

  test('agrupa atacantes y bloqueadoras con la aritmética del borrador', () => {
    const model = declarationModel(state, { '20': [10], '21': [10] });
    expect(model.window).toBe('DeclareBlockers');
    expect(model.attackers.map((a) => [a.id, a.blockers, a.required])).toEqual([[10, [20, 21], 2], [11, [], 0]]);
    expect(model.attackers[0].mustBeBlockedBy).toEqual([21]);
    expect(model.blockers.map((b) => [b.id, b.attackers, b.capacity])).toEqual([[20, [10], 2], [21, [10], 1]]);
    expect(model.unblocked).toEqual([11]);
    expect(model.idle).toEqual([]);
    expect(model.ready).toBe(true);
    expect(model.notes).toEqual([]);
  });

  test('un mínimo sin cubrir no está listo y se explica con el nombre de la carta', () => {
    const model = declarationModel(state, { '21': [10] });
    expect(model.ready).toBe(false);
    expect(model.unmet.map((row) => row.id)).toEqual([10]);
    expect(model.notes).toEqual(['Savannah Lions necesita 2 bloqueadoras y tiene 1.']);
    expect(model.idle).toEqual([20]);
  });

  test('un par fuera de los conjuntos legales y una capacidad excedida se nombran, no se envían', () => {
    const model = declarationModel(state, { '21': [10, 11] });
    expect(model.illegalPairs).toEqual([[21, 11]]);
    expect(model.overCapacity).toEqual([21]);
    expect(model.ready).toBe(false);
    expect(model.notes).toContain('Grizzly Bears no puede bloquear a Silver Knight.');
    expect(model.notes.some((note) => note.startsWith('Grizzly Bears no puede bloquear a 2 criaturas'))).toBe(true);
  });

  test('sin ventana de combate no hay filas inventadas', () => {
    const priority = declarationModel(snap('Priority', { player: 0 }), {});
    expect(priority.window).toBeNull();
    expect(priority.attackers).toEqual([]);
    expect(priority.blockers).toEqual([]);
  });

  test('los destinos se nombran con el nombre de la carta o con el asiento', () => {
    expect(attackTargetLabel({ type: 'Player', data: 1 }, objects)).toBe('jugador 2');
    expect(attackTargetLabel({ type: 'Planeswalker', data: 30 }, objects)).toBe('Ajani, Caller of the Pride');
    expect(attackTargetLabel({ type: 'Battle', data: 99 }, objects)).toBe('Objeto 99');
    expect(attackTargetLabel(undefined, objects)).toBe('sin destino');
  });
});
