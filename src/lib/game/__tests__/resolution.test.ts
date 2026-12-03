import { expect, test, describe } from 'bun:test';
import {
  applyLethalMinimums,
  applySuggestion,
  assignRemainder,
  assignedOnDestinations,
  bumpAmount,
  canConfirm,
  clearAll,
  clearRow,
  createDraft,
  damageAssignmentGuard,
  damageAuthority,
  damageBoundaryRefusal,
  damageWindowAnchor,
  damageWindowStatus,
  describeDraft,
  draftIssues,
  draftTotal,
  overAssigned,
  projectDamageWindow,
  remainingTotal,
  setAmount,
  setMode,
  suggestionFits,
  toGameAction,
  type DamageDraft
} from '../resolution';
import type { EngineSnapshot } from '../../engine/types';

/**
 * Estas ventanas reproducen, campo a campo, lo que Phase 0.139.0 publica en
 * `WaitingFor::AssignCombatDamage` / `AssignBlockerDamage` (comprobado contra el
 * motor en `docs/UX-COMBAT-RESOLUTION.md` §2). No son fixtures canónicas: las
 * canónicas se generan ejecutando el motor. Aquí se prueba **el módulo**.
 */

function snap(
  type: string,
  data: Record<string, unknown>,
  derived: Record<string, unknown> = {},
  viewer = 0,
  revision = 12
): EngineSnapshot {
  return {
    ok: true,
    viewer,
    seed: 7,
    revision,
    actions_applied: revision,
    metrics: {},
    state: {
      turn_number: 4,
      active_player: 0,
      priority_player: 0,
      phase: 'CombatDamage',
      players: [],
      battlefield: [1, 2, 3, 101],
      stack: [],
      exile: [],
      objects: {
        '1': { id: 1, card_id: 1, owner: 0, controller: 0, zone: 'Battlefield', name: 'Oso 6/6' },
        '2': { id: 2, card_id: 2, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora A' },
        '101': { id: 101, card_id: 101, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora B' }
      },
      waiting_for: { type, data } as never,
      combat: { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} } as never
    },
    derived,
    legal: { actions: [], spell_costs: {}, by_object: {} }
  } as unknown as EngineSnapshot;
}

const multiBlock = {
  player: 0,
  attacker_id: 1,
  total_damage: 6,
  blockers: [
    { blocker_id: 2, lethal_minimum: 3 },
    { blocker_id: 101, lethal_minimum: 3 }
  ],
  trample: null,
  defending_player: 1,
  attack_target: { type: 'Player', data: 1 },
  assignment_modes: ['Normal']
};

function windowOf(snapshot: EngineSnapshot) {
  const window = projectDamageWindow(snapshot);
  if (!window) throw new Error('ventana de daño esperada');
  return window;
}

describe('proyección de la ventana', () => {
  test('lee identidad, actor, fuente, destinos y modos publicados', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'abc', combat_damage_normal_total: 6 }));
    expect(window.kind).toBe('AssignCombatDamage');
    expect(window.identity).toBe('abc');
    expect(window.actor).toBe(0);
    expect(window.sourceId).toBe(1);
    expect(window.modes).toEqual(['Normal']);
    expect(window.destinations.map((row) => [row.id, row.role, row.lethalMinimum])).toEqual([
      [2, 'blocker', 3],
      [101, 'blocker', 3]
    ]);
    expect(window.normalTotal).toBe(6);
    expect(window.trample).toBeNull();
  });

  test('distingue total ausente de cero explícito', () => {
    const absent = windowOf(snap('AssignBlockerDamage', { player: 0, blocker_id: 2, total_damage: 4, attackers: [1] }));
    expect(absent.normalTotal).toBe(4);
    const explicitZero = windowOf(
      snap('AssignCombatDamage', { ...multiBlock, total_damage: 6 }, { combat_damage_normal_total: 0 })
    );
    expect(explicitZero.normalTotal).toBe(0);
    expect(explicitZero.publishedPower).toBe(6);
  });

  test('no inventa destinos que la ventana no publica', () => {
    const window = windowOf(
      snap('AssignCombatDamage', { ...multiBlock, blockers: [] }, { combat_damage_normal_total: 0 })
    );
    expect(window.destinations).toEqual([]);
    expect(canConfirm(window, createDraft(window))).toBe(true);
  });

  test('un atacante sin bloquear no abre ventana de daño', () => {
    expect(projectDamageWindow(snap('Priority', {}))).toBeNull();
    expect(projectDamageWindow(null)).toBeNull();
  });

  test('los modos salen del prompt; sin publicar sólo queda Normal', () => {
    const withoutModes = windowOf(snap('AssignCombatDamage', { ...multiBlock, assignment_modes: undefined }));
    expect(withoutModes.modes).toEqual(['Normal']);
    const both = windowOf(
      snap('AssignCombatDamage', {
        ...multiBlock,
        blockers: [],
        assignment_modes: ['Normal', 'AsThoughUnblocked']
      })
    );
    expect(both.modes).toEqual(['Normal', 'AsThoughUnblocked']);
  });

  test('la sugerencia del motor se lee del derivado, no se calcula', () => {
    const window = windowOf(
      snap('AssignCombatDamage', multiBlock, {
        combat_damage_normal_total: 6,
        combat_damage_suggestion: { assignments: [[2, 3], [101, 3]], trample_damage: 0, controller_damage: 0 }
      })
    );
    expect(window.suggestion).toEqual({ assignments: [[2, 3], [101, 3]], trampleDamage: 0, controllerDamage: 0 });
  });
});

describe('borrador: reparto libre', () => {
  test('no exige orden letal: 1 a la segunda y 5 a la primera es válido', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = createDraft(window);
    draft = setAmount(window, draft, 101, 1);
    draft = setAmount(window, draft, 2, 5);
    expect(draftIssues(window, draft)).toEqual([]);
    expect(remainingTotal(window, draft)).toBe(0);
  });

  test('un reparto no letal es legal cuando suma el total', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = createDraft(window);
    draft = setAmount(window, draft, 2, 2);
    draft = setAmount(window, draft, 101, 4);
    // 2 sobre una bloqueadora de resistencia 3 no es letal, y es válido: no hay
    // orden letal obligatorio ni mínimo que cumplir sin arrollar.
    expect(draftIssues(window, draft)).toEqual([]);
    expect(canConfirm(window, draft)).toBe(true);
    expect(remainingTotal(window, draft)).toBe(0);
  });

  test('dejar daño sin repartir impide confirmar', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 2);
    draft = setAmount(window, draft, 101, 2);
    expect(remainingTotal(window, draft)).toBe(2);
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('under-total');
    expect(canConfirm(window, draft)).toBe(false);
    expect(toGameAction(window, draft)).toBeNull();
  });

  test('± respeta el total publicado y no baja de cero', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = createDraft(window);
    draft = bumpAmount(window, draft, 2, 9);
    expect(draft.amounts['2']).toBe(6);
    draft = bumpAmount(window, draft, 2, -100);
    expect(draft.amounts['2']).toBe(0);
  });

  test('no se puede añadir una fila que Phase no publicó', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    const draft = setAmount(window, createDraft(window), 99, 3);
    expect(draft.amounts['99']).toBeUndefined();
  });

  test('el exceso de la suma se informa y bloquea la confirmación', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 6);
    draft = setAmount(window, draft, 101, 2);
    expect(overAssigned(window, draft)).toBe(2);
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('over-total');
    expect(canConfirm(window, draft)).toBe(false);
  });

  test('limpiar fila y limpiar reparto', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 4);
    draft = clearRow(window, draft, 2);
    expect(draft.amounts['2']).toBe(0);
    draft = setAmount(window, draft, 101, 2);
    draft = clearAll(window, draft);
    expect(assignedOnDestinations(window, draft)).toBe(0);
  });

  test('mínimo letal y asignar resto son atajos de edición', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = applyLethalMinimums(window, createDraft(window));
    expect(draft.amounts).toEqual({ '2': 3, '101': 3 });
    draft = clearAll(window, draft);
    draft = assignRemainder(window, draft, 2);
    expect(draft.amounts['2']).toBe(6);
    expect(remainingTotal(window, draft)).toBe(0);
  });
});

describe('sugerencia y modos', () => {
  test('la sugerencia sólo se acepta si encaja con la ventana', () => {
    const fits = windowOf(
      snap('AssignCombatDamage', multiBlock, {
        combat_damage_normal_total: 6,
        combat_damage_suggestion: { assignments: [[2, 3], [101, 3]], trample_damage: 0, controller_damage: 0 }
      })
    );
    expect(suggestionFits(fits, createDraft(fits))).toBe(true);
    const wrongSum = windowOf(
      snap('AssignCombatDamage', multiBlock, {
        combat_damage_normal_total: 6,
        combat_damage_suggestion: { assignments: [[2, 3]], trample_damage: 0, controller_damage: 0 }
      })
    );
    expect(suggestionFits(wrongSum, createDraft(wrongSum))).toBe(false);
    const unknownDestination = windowOf(
      snap('AssignCombatDamage', multiBlock, {
        combat_damage_normal_total: 6,
        combat_damage_suggestion: { assignments: [[99, 6]], trample_damage: 0, controller_damage: 0 }
      })
    );
    expect(suggestionFits(unknownDestination, createDraft(unknownDestination))).toBe(false);
  });

  test('aplicar la sugerencia no confirma: sólo escribe el borrador', () => {
    const window = windowOf(
      snap('AssignCombatDamage', multiBlock, {
        combat_damage_normal_total: 6,
        combat_damage_suggestion: { assignments: [[2, 3], [101, 3]], trample_damage: 0, controller_damage: 0 }
      })
    );
    const draft = applySuggestion(window, createDraft(window));
    expect(draft.amounts).toEqual({ '2': 3, '101': 3 });
    // Idempotente: aplicarla dos veces da el mismo borrador.
    expect(applySuggestion(window, draft)).toEqual(draft);
  });

  test('AsThoughUnblocked se responde vacío y no admite filas', () => {
    const window = windowOf(
      snap('AssignCombatDamage', {
        ...multiBlock,
        blockers: [],
        assignment_modes: ['Normal', 'AsThoughUnblocked']
      })
    );
    const draft = setMode(window, createDraft(window), 'AsThoughUnblocked');
    const action = toGameAction(window, draft);
    expect(action).toEqual({
      type: 'AssignCombatDamage',
      data: { mode: 'AsThoughUnblocked', assignments: [], trample_damage: 0, controller_damage: 0 }
    });
    expect(draft.amounts).toEqual({});
  });

  test('un modo no publicado se ignora', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    expect(setMode(window, createDraft(window), 'AsThoughUnblocked').mode).toBe('Normal');
  });
});

describe('arrollar', () => {
  const trample = {
    player: 0,
    attacker_id: 1,
    total_damage: 6,
    blockers: [{ blocker_id: 2, lethal_minimum: 3 }],
    trample: 'Trample',
    defending_player: 1,
    attack_target: { type: 'Player', data: 1 },
    assignment_modes: ['Normal']
  };

  test('el exceso exige cubrir el mínimo letal de cada bloqueadora', () => {
    const window = windowOf(snap('AssignCombatDamage', trample, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 2);
    draft = assignRemainder(window, draft, 'trample');
    expect(draft.trampleDamage).toBe(4);
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('trample-over-lethal');
    expect(canConfirm(window, draft)).toBe(false);
  });

  test('con el mínimo cubierto el exceso es legal', () => {
    const window = windowOf(snap('AssignCombatDamage', trample, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 3);
    draft = assignRemainder(window, draft, 'trample');
    expect(draft.trampleDamage).toBe(3);
    expect(draftIssues(window, draft)).toEqual([]);
    expect(toGameAction(window, draft)).toEqual({
      type: 'AssignCombatDamage',
      data: { mode: 'Normal', assignments: [[2, 3]], trample_damage: 3, controller_damage: 0 }
    });
  });

  test('sin arrollar publicado no hay exceso que asignar', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 6);
    draft = { ...draft, trampleDamage: 1 };
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('trample-without-keyword');
  });

  test('daño al controlador sólo con un planeswalker atacado', () => {
    const planeswalker = {
      ...trample,
      attack_target: { type: 'Planeswalker', data: 30 }
    };
    const window = windowOf(snap('AssignCombatDamage', planeswalker, { combat_damage_normal_total: 6 }));
    let draft = setAmount(window, createDraft(window), 2, 3);
    draft = { ...draft, trampleDamage: 2, controllerDamage: 1 };
    expect(draftIssues(window, draft)).toEqual([]);
    const noTarget = windowOf(snap('AssignCombatDamage', trample, { combat_damage_normal_total: 6 }));
    let wrong = setAmount(noTarget, createDraft(noTarget), 2, 5);
    wrong = { ...wrong, controllerDamage: 1 };
    expect(draftIssues(noTarget, wrong).map((issue) => issue.code)).toContain('controller-without-target');
  });
});

describe('bloqueadora que asigna daño', () => {
  const blockerWindow = {
    player: 1,
    blocker_id: 2,
    total_damage: 4,
    attackers: [1, 3]
  };

  test('no publica mínimo letal ni arrollar', () => {
    const window = windowOf(snap('AssignBlockerDamage', blockerWindow, {}, 1));
    expect(window.kind).toBe('AssignBlockerDamage');
    expect(window.trample).toBeNull();
    expect(window.destinations.every((row) => row.lethalMinimum === null)).toBe(true);
    expect(window.modes).toEqual(['Normal']);
  });

  test('la acción es AssignBlockerDamage y suma la fuerza publicada', () => {
    const window = windowOf(snap('AssignBlockerDamage', blockerWindow, {}, 1));
    let draft = createDraft(window);
    draft = setAmount(window, draft, 1, 3);
    draft = setAmount(window, draft, 3, 1);
    expect(canConfirm(window, draft)).toBe(true);
    expect(toGameAction(window, draft)).toEqual({
      type: 'AssignBlockerDamage',
      data: { assignments: [[1, 3], [3, 1]] }
    });
  });

  test('un total cero se confirma con un reparto vacío', () => {
    const window = windowOf(snap('AssignBlockerDamage', { ...blockerWindow, total_damage: 0 }, {}, 1));
    const draft = createDraft(window);
    expect(draftTotal(window, draft)).toBe(0);
    expect(canConfirm(window, draft)).toBe(true);
    expect(toGameAction(window, draft)).toEqual({ type: 'AssignBlockerDamage', data: { assignments: [] } });
  });
});

describe('identidad, asiento y duplicados', () => {
  const snapshot = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', combat_damage_normal_total: 6 });

  test('la autoridad exige el asiento publicado', () => {
    const window = windowOf(snapshot);
    expect(damageAuthority(window, 0)).toBeNull();
    expect(damageAuthority(window, 1)?.code).toBe('not_your_window');
    expect(damageAuthority(window, null)?.code).toBe('not_your_window');
  });

  test('sin actor publicado la ventana es inerte', () => {
    const inert = windowOf(snap('AssignCombatDamage', { ...multiBlock, player: undefined }, { combat_damage_normal_total: 6 }));
    expect(damageAuthority(inert, 0)?.message).toContain('no publicó el asiento');
  });

  test('cambiar de asiento o de identidad invalida el ancla', () => {
    const anchor = damageWindowAnchor(snapshot, 3)!;
    expect(damageWindowStatus(anchor, snapshot, 3)).toBe('ok');
    const otherSeat = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', combat_damage_normal_total: 6 }, 1);
    expect(damageWindowStatus(anchor, otherSeat, 3)).toBe('seat-changed');
    const otherIdentity = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-2', combat_damage_normal_total: 6 });
    expect(damageWindowStatus(anchor, otherIdentity, 3)).toBe('identity-changed');
    expect(damageWindowStatus(anchor, snapshot, 4)).toBe('game-changed');
    expect(damageWindowStatus(anchor, snap('Priority', {}), 3)).toBe('no-window');
  });

  test('un reparto antiguo no viaja a una ventana posterior del mismo tipo', () => {
    const anchor = damageWindowAnchor(snapshot, 3)!;
    const later = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-9', combat_damage_normal_total: 6 });
    const refusal = damageAssignmentGuard({ snapshot: later, game: 3, anchor });
    expect(refusal?.kind).toBe('stale');
    expect(refusal?.clearDraft).toBe(true);
  });

  test('el asiento ajeno no envía y conserva el borrador', () => {
    const otherSeat = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', combat_damage_normal_total: 6 }, 1);
    const refusal = damageAssignmentGuard({
      snapshot: otherSeat,
      game: 3,
      anchor: damageWindowAnchor(otherSeat, 3)
    });
    expect(refusal?.code).toBe('not_your_window');
    expect(refusal?.clearDraft).toBe(false);
  });

  test('una segunda confirmación de la misma identidad se rechaza', () => {
    const refusal = damageAssignmentGuard({
      snapshot,
      game: 3,
      anchor: damageWindowAnchor(snapshot, 3),
      confirmedIdentity: 'id-1'
    });
    expect(refusal?.kind).toBe('duplicate');
    expect(refusal?.clearDraft).toBe(false);
  });

  test('en el límite de envío la expectativa vieja no pasa', () => {
    const refusal = damageBoundaryRefusal({
      snapshot,
      game: 3,
      expected: { viewer: 0, revision: 5, window: 'AssignCombatDamage', game: 3 }
    });
    expect(refusal?.kind).toBe('stale');
    expect(damageBoundaryRefusal({
      snapshot,
      game: 3,
      expected: { viewer: 0, revision: 12, window: 'AssignCombatDamage', game: 3 }
    })).toBeNull();
  });
});

describe('resumen', () => {
  test('describe el reparto con importes y excesos', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: 6 }));
    let draft: DamageDraft = setAmount(window, createDraft(window), 2, 5);
    draft = setAmount(window, draft, 101, 1);
    expect(describeDraft(window, draft)).toBe('5 a 2 · 1 a 101');
    expect(describeDraft(window, createDraft(window))).toBe('Reparto vacío');
  });
});
