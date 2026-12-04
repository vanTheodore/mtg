import { expect, test, describe } from 'bun:test';
import {
  applyLethalMinimums,
  applySuggestion,
  assignedOnDestinations,
  assignRemainder,
  bumpAmount,
  canConfirm,
  clearAll,
  clearRow,
  controllerRoute,
  createDraft,
  damageAssignmentGuard,
  damageAuthority,
  damageBoundaryRefusal,
  damageWindowAnchor,
  damageWindowStatus,
  describeDraft,
  draftFromSuggestion,
  draftIssues,
  draftTotal,
  excessRoute,
  overAssigned,
  projectDamageWindow,
  remainingTotal,
  setAmount,
  setMode,
  suggestionFits,
  toGameAction,
  type DamageDraft,
  type DamageWindowAnchor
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
      battlefield: [1, 2, 3, 101, 30],
      stack: [],
      exile: [],
      objects: {
        '1': { id: 1, card_id: 1, owner: 0, controller: 0, zone: 'Battlefield', name: 'Oso 6/6' },
        '2': { id: 2, card_id: 2, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora A' },
        '101': { id: 101, card_id: 101, owner: 1, controller: 1, zone: 'Battlefield', name: 'Bloqueadora B' },
        '30': { id: 30, card_id: 30, owner: 1, controller: 1, zone: 'Battlefield', name: 'Planeswalker' },
        '40': { id: 40, card_id: 40, owner: 1, controller: 1, zone: 'Battlefield', name: 'Batalla' }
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

/** `derived.attack_targets` como lo publica el pin: sólo atacantes con destino vivo. */
const liveTarget = (id: number, target: { type: string; data: number }) => ({ attack_targets: { [String(id)]: target } });

const published = (total: number, extra: Record<string, unknown> = {}) => ({
  combat_damage_normal_total: total,
  ...extra
});

function windowOf(snapshot: EngineSnapshot) {
  const window = projectDamageWindow(snapshot);
  if (!window) throw new Error('ventana de daño esperada');
  return window;
}

/**
 * RESOLUTION 1.2 §1: el ancla pertenece al borrador. En el modelo se construye
 * desde la ventana; en producción la crea la sesión (`beginDamageDraft`) y es
 * inmutable.
 */
function anchorFor(window: ReturnType<typeof windowOf>): DamageWindowAnchor {
  return Object.freeze({
    game: 1,
    viewer: 0,
    actor: window.actor,
    revision: window.revision,
    window: window.kind,
    identity: window.identity
  });
}

describe('A · proyección del total', () => {
  test('total normal publicado positivo', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    expect(window.totalState).toBe('published');
    expect(window.normalTotal).toBe(6);
    expect(window.publishedPower).toBe(6);
    expect(window.blockerTotal).toBeNull();
  });

  test('total normal publicado cero se distingue de ausente', () => {
    const zero = windowOf(snap('AssignCombatDamage', { ...multiBlock, total_damage: 6 }, published(0)));
    expect(zero.totalState).toBe('published');
    expect(zero.normalTotal).toBe(0);
    expect(zero.publishedPower).toBe(6);
    const draft = createDraft(zero, anchorFor(zero));
    expect(draftTotal(zero, draft)).toBe(0);
    expect(canConfirm(zero, draft)).toBe(true);
    expect(toGameAction(zero, draft)).toEqual({
      type: 'AssignCombatDamage',
      data: { mode: 'Normal', assignments: [], trample_damage: 0, controller_damage: 0 }
    });
  });

  test('AssignCombatDamage sin el campo derivado: total ausente, no la fuerza', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, {}));
    expect(window.totalState).toBe('absent');
    expect(window.normalTotal).toBeNull();
    expect(window.publishedPower).toBe(6);
    const draft = createDraft(window, anchorFor(window));
    expect(draftTotal(window, draft)).toBeNull();
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('no-total');
    expect(canConfirm(window, draft)).toBe(false);
    expect(toGameAction(window, draft)).toBeNull();
  });

  test('AssignBlockerDamage publica su propio total, no un total normal', () => {
    const window = windowOf(
      snap('AssignBlockerDamage', { player: 1, blocker_id: 2, total_damage: 4, attackers: [1, 3] }, published(99), 1)
    );
    expect(window.normalTotal).toBeNull();
    expect(window.blockerTotal).toBe(4);
    expect(draftTotal(window, createDraft(window, anchorFor(window)))).toBe(4);
  });

  test('un total derivado que no es número no se interpreta', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, { combat_damage_normal_total: '6' }));
    expect(window.normalTotal).toBeNull();
    expect(window.totalState).toBe('absent');
  });
});

describe('B · arrollar, planeswalker y destino efectivo', () => {
  const trampleStandard = {
    ...multiBlock,
    total_damage: 6,
    blockers: [{ blocker_id: 2, lethal_minimum: 2 }],
    trample: 'Standard',
    attack_target: { type: 'Planeswalker', data: 30 },
    pw_loyalty: null,
    pw_controller: null
  };

  test('el tipo de arrollar se conserva (Standard ≠ OverPlaneswalkers)', () => {
    const window = windowOf(snap('AssignCombatDamage', trampleStandard, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }));
    expect(window.trampleKind).toBe('Standard');
    expect(window.effectiveTarget).toEqual({ kind: 'Planeswalker', id: 30 });
    expect(excessRoute(window)).toEqual({ to: 'planeswalker', id: 30 });
    // Arrollar normal sobre un planeswalker no derrama al controlador.
    expect(controllerRoute(window)).toBeNull();
  });

  test('«attack_target es Planeswalker» no basta para ofrecer daño al controlador', () => {
    const window = windowOf(snap('AssignCombatDamage', trampleStandard, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 2);
    draft = { ...draft, trampleDamage: 4, controllerDamage: 1 };
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('controller-not-allowed');
    expect(canConfirm(window, draft)).toBe(false);
  });

  const overPw = {
    ...trampleStandard,
    trample: 'OverPlaneswalkers',
    pw_loyalty: 3,
    pw_controller: 1
  };

  test('OverPlaneswalkers publica lealtad y controlador y permite el derrame', () => {
    const window = windowOf(snap('AssignCombatDamage', overPw, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }));
    expect(window.pwLoyalty).toBe(3);
    expect(window.pwController).toBe(1);
    expect(controllerRoute(window)).toEqual({ to: 'controller', player: 1, loyalty: 3 });
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 2);
    draft = { ...draft, trampleDamage: 3, controllerDamage: 1 };
    expect(draftIssues(window, draft)).toEqual([]);
    expect(toGameAction(window, draft)).toMatchObject({
      data: { assignments: [[2, 2]], trample_damage: 3, controller_damage: 1 }
    });
  });

  test('el controlador exige cubrir antes la lealtad publicada', () => {
    const window = windowOf(snap('AssignCombatDamage', overPw, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 2);
    draft = { ...draft, trampleDamage: 1, controllerDamage: 3 };
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('controller-before-loyalty');
    expect(canConfirm(window, draft)).toBe(false);
  });

  test('sin lealtad o sin controlador publicados no se ofrece el derrame', () => {
    const noLoyalty = windowOf(
      snap('AssignCombatDamage', { ...overPw, pw_loyalty: null }, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) })
    );
    expect(controllerRoute(noLoyalty)).toBeNull();
    const noController = windowOf(
      snap('AssignCombatDamage', { ...overPw, pw_controller: null }, { ...published(6), ...liveTarget(1, { type: 'Planeswalker', data: 30 }) })
    );
    expect(controllerRoute(noController)).toBeNull();
  });

  test('un Battle es un permanente, nunca el jugador defensor', () => {
    const battle = windowOf(
      snap('AssignCombatDamage', { ...trampleStandard, attack_target: { type: 'Battle', data: 40 } }, {
        ...published(6),
        ...liveTarget(1, { type: 'Battle', data: 40 })
      })
    );
    expect(excessRoute(battle)).toEqual({ to: 'battle', id: 40 });
    expect(battle.effectiveTarget).toEqual({ kind: 'Battle', id: 40 });
  });

  test('destino que abandonó el combate: sin exceso, salvo la excepción 702.19e', () => {
    // `attack_targets` no lista al atacante: la relación terminó.
    const ended = windowOf(snap('AssignCombatDamage', trampleStandard, published(6)));
    expect(ended.effectiveTarget).toBeNull();
    expect(excessRoute(ended)).toBeNull();
    let draft = setAmount(ended, createDraft(ended, anchorFor(ended)), 2, 2);
    draft = { ...draft, trampleDamage: 4 };
    expect(draftIssues(ended, draft).map((issue) => issue.code)).toContain('excess-without-destination');

    // Con OverPlaneswalkers la excepción manda el exceso al jugador defensor.
    const endedOverPw = windowOf(snap('AssignCombatDamage', overPw, published(6)));
    expect(excessRoute(endedOverPw)).toEqual({ to: 'player', player: 1 });
  });

  test('sin arrollar no hay exceso que asignar', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    const draft = { ...setAmount(window, createDraft(window, anchorFor(window)), 2, 6), trampleDamage: 1 };
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('trample-without-keyword');
  });
});

describe('reparto libre', () => {
  test('no exige orden letal: 1 a la segunda y 5 a la primera es válido', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = createDraft(window, anchorFor(window));
    draft = setAmount(window, draft, 101, 1);
    draft = setAmount(window, draft, 2, 5);
    expect(draftIssues(window, draft)).toEqual([]);
    expect(remainingTotal(window, draft)).toBe(0);
  });

  test('un reparto no letal es legal cuando suma el total', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 2);
    draft = setAmount(window, draft, 101, 4);
    expect(draftIssues(window, draft)).toEqual([]);
    expect(canConfirm(window, draft)).toBe(true);
    expect(remainingTotal(window, draft)).toBe(0);
  });

  test('dejar daño sin repartir impide confirmar', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 2);
    draft = setAmount(window, draft, 101, 2);
    expect(remainingTotal(window, draft)).toBe(2);
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('under-total');
    expect(canConfirm(window, draft)).toBe(false);
  });

  test('± respeta el total publicado y no baja de cero', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = bumpAmount(window, createDraft(window, anchorFor(window)), 2, 9);
    expect(draft.amounts['2']).toBe(6);
    draft = bumpAmount(window, draft, 2, -100);
    expect(draft.amounts['2']).toBe(0);
  });

  test('no se puede añadir una fila que Phase no publicó', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    const draft = setAmount(window, createDraft(window, anchorFor(window)), 99, 3);
    expect(draft.amounts['99']).toBeUndefined();
  });

  test('el exceso de la suma se informa y bloquea la confirmación', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 6);
    draft = setAmount(window, draft, 101, 2);
    expect(overAssigned(window, draft)).toBe(2);
    expect(draftIssues(window, draft).map((issue) => issue.code)).toContain('over-total');
    expect(draftIssues(window, draft).some((issue) => issue.message.includes('Faltan -'))).toBe(false);
  });

  test('limpiar fila, limpiar reparto, mínimo letal y resto', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft = setAmount(window, createDraft(window, anchorFor(window)), 2, 4);
    draft = clearRow(window, draft, 2);
    expect(draft.amounts['2']).toBe(0);
    draft = applyLethalMinimums(window, setAmount(window, draft, 101, 2));
    expect(draft.amounts).toEqual({ '2': 3, '101': 3 });
    draft = clearAll(window, draft);
    expect(assignedOnDestinations(window, draft)).toBe(0);
    draft = assignRemainder(window, draft, 2);
    expect(draft.amounts['2']).toBe(6);
  });
});

describe('modos', () => {
  test('AsThoughUnblocked se responde vacío', () => {
    const window = windowOf(
      snap('AssignCombatDamage', { ...multiBlock, blockers: [], assignment_modes: ['Normal', 'AsThoughUnblocked'] }, {
        ...published(6),
        ...liveTarget(1, { type: 'Player', data: 1 })
      })
    );
    const draft = setMode(window, createDraft(window, anchorFor(window)), 'AsThoughUnblocked');
    expect(draft.amounts).toEqual({});
    expect(toGameAction(window, draft)).toEqual({
      type: 'AssignCombatDamage',
      data: { mode: 'AsThoughUnblocked', assignments: [], trample_damage: 0, controller_damage: 0 }
    });
  });

  test('un modo no publicado se ignora y el modo no cambia el estado', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    expect(setMode(window, createDraft(window, anchorFor(window)), 'AsThoughUnblocked').mode).toBe('Normal');
  });
});

describe('D · la sugerencia pasa por el mismo predicado', () => {
  const withSuggestion = (suggestion: unknown) =>
    windowOf(snap('AssignCombatDamage', multiBlock, published(6, { combat_damage_suggestion: suggestion })));

  test('una sugerencia válida produce un borrador confirmable', () => {
    const window = withSuggestion({ assignments: [[2, 3], [101, 3]], trample_damage: 0, controller_damage: 0 });
    expect(suggestionFits(window, anchorFor(window))).toBe(true);
    const draft = applySuggestion(window, anchorFor(window));
    expect(draft?.amounts).toEqual({ '2': 3, '101': 3 });
    expect(draft && canConfirm(window, draft)).toBe(true);
    // Idempotente: aplicarla dos veces da el mismo borrador.
    expect(applySuggestion(window, anchorFor(window))).toEqual(draft);
  });

  test('destinos duplicados, desconocidos o importes inválidos no se aceptan', () => {
    const reference = withSuggestion({ assignments: [[2, 3], [2, 3]], trample_damage: 0, controller_damage: 0 });
    expect(draftFromSuggestion(reference, anchorFor(reference))).toBeNull();
    const unknown = withSuggestion({ assignments: [[99, 6]], trample_damage: 0, controller_damage: 0 });
    expect(draftFromSuggestion(unknown, anchorFor(unknown))).toBeNull();
    const negative = withSuggestion({ assignments: [[2, -1]], trample_damage: 0, controller_damage: 0 });
    expect(draftFromSuggestion(negative, anchorFor(negative))).toBeNull();
    const fractional = withSuggestion({ assignments: [[2, 1.5]], trample_damage: 0, controller_damage: 0 });
    expect(draftFromSuggestion(fractional, anchorFor(fractional))).toBeNull();
    const badExcess = withSuggestion({ assignments: [[2, 6]], trample_damage: -1, controller_damage: 0 });
    expect(draftFromSuggestion(badExcess, anchorFor(badExcess))).toBeNull();
  });

  test('una sugerencia de otra ventana (suma o destinos) no se ofrece', () => {
    const wrongSum = withSuggestion({ assignments: [[2, 3]], trample_damage: 0, controller_damage: 0 });
    expect(suggestionFits(wrongSum, anchorFor(wrongSum))).toBe(false);
    const overTotal = withSuggestion({ assignments: [[2, 6], [101, 6]], trample_damage: 0, controller_damage: 0 });
    expect(suggestionFits(overTotal, anchorFor(overTotal))).toBe(false);
  });

  test('exceso sin arrollar o controlador no permitido se rechazan igual que a mano', () => {
    const noTrample = withSuggestion({ assignments: [[2, 3]], trample_damage: 3, controller_damage: 0 });
    expect(draftIssues(noTrample, draftFromSuggestion(noTrample, anchorFor(noTrample))!).map((issue) => issue.code)).toContain('trample-without-keyword');
    expect(suggestionFits(noTrample, anchorFor(noTrample))).toBe(false);

    const trample = windowOf(
      snap('AssignCombatDamage', {
        ...multiBlock,
        trample: 'Standard',
        blockers: [{ blocker_id: 2, lethal_minimum: 2 }],
        total_damage: 6,
        attack_target: { type: 'Planeswalker', data: 30 }
      }, published(6, { combat_damage_suggestion: { assignments: [[2, 2]], trample_damage: 4, controller_damage: 0 }, ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }))
    );
    expect(suggestionFits(trample, anchorFor(trample))).toBe(true);
    const badController = windowOf(
      snap('AssignCombatDamage', {
        ...multiBlock,
        trample: 'Standard',
        blockers: [{ blocker_id: 2, lethal_minimum: 2 }],
        total_damage: 6,
        attack_target: { type: 'Planeswalker', data: 30 }
      }, published(6, { combat_damage_suggestion: { assignments: [[2, 2]], trample_damage: 3, controller_damage: 1 }, ...liveTarget(1, { type: 'Planeswalker', data: 30 }) }))
    );
    expect(suggestionFits(badController, anchorFor(badController))).toBe(false);
  });

  test('sin sugerencia válida el editor manual sigue disponible', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    expect(suggestionFits(window, anchorFor(window))).toBe(false);
    expect(applySuggestion(window, anchorFor(window))).toBeNull();
    const manual = setAmount(window, createDraft(window, anchorFor(window)), 2, 6);
    expect(canConfirm(window, manual)).toBe(true);
  });

  test('la sugerencia nunca confirma: sólo escribe el borrador', () => {
    const window = withSuggestion({ assignments: [[2, 3], [101, 3]], trample_damage: 0, controller_damage: 0 });
    const draft = applySuggestion(window, anchorFor(window))!;
    expect(draft.mode).toBe('Normal');
    expect(toGameAction(window, draft)).not.toBeNull();
  });
});

describe('C · ancla del borrador y rechazos', () => {
  const base = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', ...published(6) });

  test('el ancla captura partida, asiento, actor, revisión, tipo e identidad', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    expect(anchor).toEqual({ game: 3, viewer: 0, actor: 0, revision: 12, window: 'AssignCombatDamage', identity: 'id-1' });
  });

  test('la autoridad exige el asiento publicado', () => {
    const window = windowOf(base);
    expect(damageAuthority(window, 0)).toBeNull();
    expect(damageAuthority(window, 1)?.code).toBe('not_your_window');
    expect(damageAuthority(window, null)?.code).toBe('not_your_window');
  });

  test('sin actor publicado la ventana es inerte', () => {
    const inert = windowOf(snap('AssignCombatDamage', { ...multiBlock, player: undefined }, published(6)));
    expect(damageAuthority(inert, 0)?.message).toContain('no publicó el asiento');
  });

  test('otra partida invalida el ancla aunque la identidad coincida', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    const sameIdentityOtherGame = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', ...published(6) });
    const refusal = damageAssignmentGuard({ snapshot: sameIdentityOtherGame, game: 4, anchor });
    expect(refusal?.kind).toBe('stale');
    expect(refusal?.code).toBe('game_changed');
    expect(refusal?.clearDraft).toBe(true);
  });

  test('RESOLUTION 1.3 · subir la revisión sin cambiar la ventana no invalida el borrador', () => {
    // Regresión del fallo de Chromium: el ancla nacía en la revisión 0 y la
    // sincronización de preferencias del asiento subía `actions_applied` a 2 sin
    // tocar `waiting_for`. Con la revisión como parte del ancla, la confirmación
    // se rechazaba como `stale_window` y el motor nunca recibía el reparto.
    const anchor = damageWindowAnchor(base, 3)!;
    const laterRevision = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', ...published(6) }, 0, 13);
    expect(damageWindowStatus(anchor, laterRevision, 3)).toBe('ok');
    expect(damageAssignmentGuard({ snapshot: laterRevision, game: 3, anchor })).toBeNull();
  });

  test('otra identidad en la misma revisión se rechaza', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    const otherIdentity = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-2', ...published(6) });
    expect(damageWindowStatus(anchor, otherIdentity, 3)).toBe('identity-changed');
    expect(damageAssignmentGuard({ snapshot: otherIdentity, game: 3, anchor })?.clearDraft).toBe(true);
  });

  test('cambio de asiento: rechazo sin borrar el borrador', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    const otherSeat = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', ...published(6) }, 1);
    const refusal = damageAssignmentGuard({ snapshot: otherSeat, game: 3, anchor });
    expect(refusal?.code).toBe('not_your_window');
    expect(refusal?.clearDraft).toBe(false);
  });

  test('una segunda confirmación de la misma identidad se rechaza', () => {
    const refusal = damageAssignmentGuard({
      snapshot: base,
      game: 3,
      anchor: damageWindowAnchor(base, 3),
      confirmedIdentity: 'id-1'
    });
    expect(refusal?.kind).toBe('duplicate');
    expect(refusal?.clearDraft).toBe(false);
  });

  test('el ancla de otra ventana no se legitima con el snapshot nuevo en el límite de envío', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    const otherWindow = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-2', ...published(6) }, 0, 13);
    const refusal = damageBoundaryRefusal({
      snapshot: otherWindow,
      game: 3,
      anchor,
      expected: { viewer: 0, revision: 13, window: 'AssignCombatDamage', game: 3 }
    });
    expect(refusal?.kind).toBe('stale');
  });

  test('RESOLUTION 1.3 · el límite de envío acepta que la revisión haya subido sin cambiar la ventana', () => {
    const anchor = damageWindowAnchor(base, 3)!;
    const laterRevision = snap('AssignCombatDamage', multiBlock, { waiting_for_identity: 'id-1', ...published(6) }, 0, 13);
    expect(damageBoundaryRefusal({
      snapshot: laterRevision,
      game: 3,
      anchor,
      expected: { viewer: 0, revision: 13, window: 'AssignCombatDamage', game: 3 }
    })).toBeNull();
  });

  test('la expectativa vigente pasa el límite de envío', () => {
    expect(damageBoundaryRefusal({
      snapshot: base,
      game: 3,
      anchor: damageWindowAnchor(base, 3),
      expected: { viewer: 0, revision: 12, window: 'AssignCombatDamage', game: 3 }
    })).toBeNull();
  });
});

describe('resumen', () => {
  test('describe el reparto con importes y excesos', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    let draft: DamageDraft = setAmount(window, createDraft(window, anchorFor(window)), 2, 5);
    draft = setAmount(window, draft, 101, 1);
    expect(describeDraft(window, draft)).toBe('5 a 2 · 1 a 101');
    expect(describeDraft(window, createDraft(window, anchorFor(window)))).toBe('Reparto vacío');
  });
});

describe('E · decodificación y destinos', () => {
  const target = (type: string, data: number) => ({ type, data });

  test('los tres destinos etiquetados del pin se decodifican y se conservan', () => {
    for (const [type, id] of [['Player', 1], ['Planeswalker', 30], ['Battle', 40]] as const) {
      const window = windowOf(snap('AssignCombatDamage', { ...multiBlock, attack_target: target(type, id) }, {
        ...published(6),
        ...liveTarget(1, target(type, id))
      }));
      expect(window.declaredTarget).toEqual({ kind: type, id });
      expect(window.effectiveTarget).toEqual({ kind: type, id });
    }
  });

  test('una forma antigua (número suelto) no inventa destino', () => {
    const window = windowOf(snap('AssignCombatDamage', { ...multiBlock, attack_target: 1 }, published(6)));
    expect(window.declaredTarget).toBeNull();
    expect(window.effectiveTarget).toBeNull();
  });

  test('sin mapa de destinos vivos no hay exceso al jugador', () => {
    const window = windowOf(snap('AssignCombatDamage', { ...multiBlock, trample: 'Standard' }, published(6)));
    expect(window.effectiveTarget).toBeNull();
    expect(excessRoute(window)).toBeNull();
    const draft = { ...createDraft(window, anchorFor(window)), trampleDamage: 2 };
    expect(toGameAction(window, draft)).toBeNull();
  });

  test('AssignBlockerDamage publica los atacantes como destinos, en su orden', () => {
    const window = windowOf(snap('AssignBlockerDamage', {
      player: 1, blocker_id: 2, total_damage: 3, attackers: [101, 1]
    }, published(0), 1));
    expect(window.destinations).toEqual([
      { id: 101, role: 'attacker', lethalMinimum: null },
      { id: 1, role: 'attacker', lethalMinimum: null }
    ]);
    const draft = { ...createDraft(window, anchorFor(window)), amounts: { '101': 2, '1': 1 } };
    expect(toGameAction(window, draft)).toEqual({
      type: 'AssignBlockerDamage',
      data: { assignments: [[101, 2], [1, 1]] }
    });
  });

  test('un destino que no es número no se publica', () => {
    const window = windowOf(snap('AssignCombatDamage', {
      ...multiBlock,
      blockers: [{ blocker_id: '2', lethal_minimum: 3 }, { blocker_id: 101, lethal_minimum: 3 }]
    }, published(6)));
    expect(window.destinations.map((destination) => destination.id)).toEqual([101]);
  });

  test('las filas con cero no viajan y el orden sigue el publicado', () => {
    const window = windowOf(snap('AssignCombatDamage', multiBlock, published(6)));
    const draft = { ...createDraft(window, anchorFor(window)), amounts: { '2': 0, '101': 6 } };
    expect(toGameAction(window, draft)).toEqual({
      type: 'AssignCombatDamage',
      data: { mode: 'Normal', assignments: [[101, 6]], trample_damage: 0, controller_damage: 0 }
    });
  });
});
