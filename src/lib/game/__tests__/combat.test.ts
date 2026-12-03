import { expect, test, describe } from 'bun:test';
import {
  attackTargetLabel,
  authorityLabel,
  blockAssignmentCheck,
  blockCapacity,
  blockersOf,
  blockPairsOf,
  combatAuthority,
  combatBoundaryRefusal,
  combatDeclarationGuard,
  combatDispatchRefusal,
  combatRefusal,
  combatWindowAnchor,
  combatWindowStatus,
  combatWindowActor,
  declarationModel,
  eligibleAttackers,
  eligibleBlockers,
  publishedDamageTotal,
  isAssigned,
  isCombatDeclarationAction,
  isCombatWindow,
  legalBlockTargets,
  requiredBlockers,
  sameAttackTarget,
  staleDeclaration,
  type BlockDraft
} from '../combat';
import type { EngineSnapshot } from '../../engine/types';
import type { CombatRequirement } from '../../engine/types';

const names: Record<string, string> = {
  '10': 'Savannah Lions',
  '11': 'Silver Knight',
  '20': 'Serra Angel',
  '21': 'Grizzly Bears',
  '22': 'Youthful Knight',
  '30': 'Ajani, Caller of the Pride'
};

const objects = Object.fromEntries(
  Object.entries(names).map(([id, name]) => [
    id,
    { id: Number(id), card_id: Number(id), owner: 0, controller: 0, zone: 'Battlefield', name }
  ])
);

function snap(type: string, data: Record<string, unknown>, viewer = 0, combat?: Record<string, unknown>): EngineSnapshot {
  return {
    ok: true, viewer, seed: 7, revision: 12, actions_applied: 12, metrics: {},
    state: {
      turn_number: 3, active_player: 0, priority_player: 0, phase: type, players: [], battlefield: [10, 20, 21, 22],
      // Copia del mapa: una prueba que cambia una zona no debe filtrarse a las
      // demás (los fixtures ya comparten el mapa de nombres).
      stack: [], exile: [], objects: { ...objects },
      waiting_for: { type, data } as never,
      combat: (combat ?? { attackers: [], blocker_assignments: {}, blocker_to_attacker: {} }) as never
    },
    derived: {}, legal: { actions: [], spell_costs: {}, by_object: {} }
  } as unknown as EngineSnapshot;
}

const blockersState = (extra: Record<string, unknown> = {}) =>
  snap(
    'DeclareBlockers',
    {
      player: 0,
      valid_blocker_ids: [20, 21],
      valid_block_targets: { '20': [10, 11], '21': [10] },
      block_capacities: { '20': 2, '21': 1 },
      block_requirements: { '10': { count: 2, sources: [10] } },
      must_be_blocked_targets: { '10': [21] },
      ...extra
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

describe('autoridad de la ventana de combate (fail-closed)', () => {
  test('el asiento sale de `data.player`, no del jugador activo', () => {
    const blockers = snap('DeclareBlockers', { player: 1, valid_blocker_ids: [20] });
    expect(combatWindowActor(blockers)).toBe(1);
    expect(combatAuthority(blockers).canAct).toBe(false); // el visor es 0
    expect(combatAuthority(blockers).reason).toBe('other-seat');
    expect(combatAuthority({ ...blockers, viewer: 1 } as EngineSnapshot).canAct).toBe(true);
  });

  test('las cuatro ventanas están cubiertas y una ventana ajena a combate no lo está', () => {
    for (const type of ['DeclareAttackers', 'DeclareBlockers', 'AssignCombatDamage', 'AssignBlockerDamage']) {
      expect(isCombatWindow(snap(type, { player: 0 }))).toBe(true);
    }
    expect(isCombatWindow(snap('Priority', { player: 0 }))).toBe(false);
    expect(combatAuthority(snap('Priority', { player: 0 })).reason).toBe('no-window');
    expect(combatAuthority(null)).toMatchObject({ canAct: false, reason: 'no-window' });
  });

  test('sin actor publicado la ventana queda inerte: no hay asiento sustituto', () => {
    const anonymous = snap('DeclareAttackers', { valid_attacker_ids: [10] });
    expect(combatWindowActor(anonymous)).toBeNull();
    expect(combatAuthority(anonymous)).toMatchObject({ actor: null, canAct: false, reason: 'unknown-actor' });
    expect(combatRefusal(combatAuthority(anonymous))).toContain('no publicó de quién es esta ventana');
    // El mensaje no inventa un número de jugador.
    expect(combatRefusal(combatAuthority(anonymous))).not.toContain('jugador 1');
  });

  test('un visor desconocido también deja la ventana inerte', () => {
    const blind = { ...snap('DeclareAttackers', { player: 0 }), viewer: undefined } as unknown as EngineSnapshot;
    expect(combatAuthority(blind)).toMatchObject({ canAct: false, reason: 'unknown-viewer' });
    expect(authorityLabel(combatAuthority(blind))).toBe('Asiento desconocido');
  });

  test('el asiento que no decide conserva la ventana para mirar, no para actuar', () => {
    const other = snap('DeclareAttackers', { player: 1 }, 0);
    expect(combatAuthority(other)).toMatchObject({
      window: 'DeclareAttackers', actor: 1, viewer: 0, canAct: false, reason: 'other-seat'
    });
    expect(authorityLabel(combatAuthority(other))).toBe('Declara el jugador 2');
  });

  test('el actor autorizado no recibe negativa', () => {
    expect(combatRefusal(combatAuthority(snap('DeclareBlockers', { player: 0 }, 0)))).toBeNull();
    expect(combatRefusal(combatAuthority(snap('Priority', { player: 0 }, 0)))).toBeNull();
  });

  test('una declaración del asiento correcto sigue siendo obsoleta si la ventana cambió', () => {
    const live = snap('DeclareBlockers', { player: 0 });
    const stale = snap('DeclareAttackers', { player: 0 });
    expect(staleDeclaration(live, { type: 'DeclareBlockers', data: {} } as never)).toBe('ok');
    expect(staleDeclaration(live, { type: 'DeclareAttackers', data: {} } as never)).toBe('window-changed');
    expect(staleDeclaration(snap('Priority', { player: 0 }), { type: 'DeclareBlockers', data: {} } as never)).toBe('no-window');
    expect(staleDeclaration(snap('Priority', { player: 0 }), { type: 'PassPriority', data: {} } as never)).toBe('ok');
  });

  test('el despacho rechaza autoridad y obsolescencia, en ese orden', () => {
    const away = snap('DeclareBlockers', { player: 1 }, 0);
    expect(combatDispatchRefusal(away, { type: 'DeclareBlockers', data: {} } as never)).toMatchObject({
      kind: 'rejected', code: 'not_your_window'
    });
    const actor = snap('DeclareBlockers', { player: 0 }, 0);
    expect(combatDispatchRefusal(actor, { type: 'DeclareBlockers', data: {} } as never)).toBeNull();
    expect(combatDispatchRefusal(actor, { type: 'DeclareAttackers', data: {} } as never)).toMatchObject({
      kind: 'stale', code: 'stale_window'
    });
    // Ventana desaparecida: tampoco se envía.
    expect(combatDispatchRefusal(snap('Priority', { player: 0 }, 0), { type: 'DeclareBlockers', data: {} } as never)).toMatchObject({
      code: 'stale_window'
    });
    // Una acción que no es de combate nunca se toca aquí.
    expect(combatDispatchRefusal(away, { type: 'PassPriority', data: {} } as never)).toBeNull();
  });

  test('las cuatro acciones de combate se identifican como declaración', () => {
    for (const type of ['DeclareAttackers', 'DeclareBlockers', 'AssignCombatDamage', 'AssignBlockerDamage']) {
      expect(isCombatDeclarationAction({ type, data: {} } as never)).toBe(true);
    }
    expect(isCombatDeclarationAction({ type: 'PassPriority', data: {} } as never)).toBe(false);
  });
});

describe('atacantes elegibles (segunda vía completa)', () => {
  const attackState = (extra: Record<string, unknown> = {}) =>
    snap('DeclareAttackers', {
      player: 0,
      valid_attacker_ids: [10, 11],
      valid_attack_targets_by_attacker: {
        '10': [{ type: 'Player', data: 1 }, { type: 'Planeswalker', data: 30 }],
        '11': [{ type: 'Player', data: 1 }]
      },
      attacker_constraints: { '11': { kind: 'CantAttack' } as CombatRequirement },
      ...extra
    });

  test('la lista sale de Phase, en su orden, con sus destinos y restricciones', () => {
    const rows = eligibleAttackers(attackState(), {});
    expect(rows.map((row) => row.id)).toEqual([10, 11]);
    expect(rows[0].targets).toEqual([{ type: 'Player', data: 1 }, { type: 'Planeswalker', data: 30 }]);
    expect(rows[1].targets).toEqual([{ type: 'Player', data: 1 }]);
    expect(rows[1].cantAttack).toBe(true);
    expect(rows[0].cantAttack).toBe(false);
    expect(rows.every((row) => row.selected === false)).toBe(true);
  });

  test('el borrador marca lo elegido y conserva un atacante que el prompt ya no publica', () => {
    const rows = eligibleAttackers(attackState(), { '10': { type: 'Player', data: 1 }, '22': { type: 'Player', data: 1 } });
    expect(rows.map((row) => row.id)).toEqual([10, 11, 22]);
    expect(rows[0]).toMatchObject({ selected: true, target: { type: 'Player', data: 1 } });
    expect(rows[2]).toMatchObject({ selected: true, targets: [] });
  });

  test('una criatura fuera del campo no se ofrece', () => {
    const state = attackState();
    (state.state.objects as Record<string, { zone: string }>)['10'] = { zone: 'Graveyard' };
    expect(eligibleAttackers(state, {}).map((row) => row.id)).toEqual([11]);
  });

  test('sin ventana de ataque no hay lista', () => {
    expect(eligibleAttackers(snap('DeclareBlockers', { player: 0 }), {})).toEqual([]);
    expect(eligibleAttackers(null, {})).toEqual([]);
  });

  test('los destinos se comparan por tipo y número, no por identidad', () => {
    expect(sameAttackTarget({ type: 'Player', data: 1 }, { type: 'Player', data: 1 })).toBe(true);
    expect(sameAttackTarget({ type: 'Player', data: 1 }, { type: 'Planeswalker', data: 1 })).toBe(false);
    expect(sameAttackTarget(null, undefined)).toBe(false);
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
    expect(blockAssignmentCheck(s, { '20': [10] }, 20, 11)).toEqual({ ok: false, reason: 'over-capacity' });
    expect(blockAssignmentCheck(s, { '20': [10] }, 20, 10)).toEqual({ ok: true });
    expect(blockAssignmentCheck(s, { '21': [10] }, 21, 10)).toEqual({ ok: true });
    expect(blockAssignmentCheck(s, {}, 21, 11)).toEqual({ ok: false, reason: 'illegal-pair' });
  });

  test('los conjuntos legales y los requisitos son los del motor', () => {
    const s = blockersState();
    expect(legalBlockTargets(s, 20)).toEqual([10, 11]);
    expect(legalBlockTargets(s, 22)).toEqual([]);
    expect(eligibleBlockers(s)).toEqual([20, 21]);
    expect(requiredBlockers(s, 10)).toEqual({ count: 2, sources: [10] });
    expect(requiredBlockers(s, 11)).toBeNull();
  });
});

describe('modelo de la declaración', () => {
  test('agrupa atacantes y bloqueadoras con la aritmética del borrador', () => {
    const model = declarationModel(blockersState(), { '20': [10], '21': [10] });
    expect(model.window).toBe('DeclareBlockers');
    expect(model.attackers.map((row) => [row.id, row.blockers, row.required])).toEqual([[10, [20, 21], 2], [11, [], 0]]);
    expect(model.attackers[0].mustBeBlockedBy).toEqual([21]);
    expect(model.blockers.map((row) => [row.id, row.attackers, row.capacity])).toEqual([[20, [10], 2], [21, [10], 1]]);
    expect(model.unblocked).toEqual([11]);
    expect(model.idle).toEqual([]);
    expect(model.conditions[0]).toMatchObject({ attacker: 10, minimum: 2, assigned: 2, applies: true, satisfied: true });
    expect(model.ready).toBe(true);
    expect(model.errors).toEqual([]);
  });

  test('el mínimo de un atacante sin bloquear es una condición latente, no un incumplimiento', () => {
    // Sin obligación independiente: `menace` no exige que el atacante sea
    // bloqueado, sólo restringe cómo puede serlo.
    const model = declarationModel(blockersState({ must_be_blocked_targets: {} }), {});
    expect(model.conditions[0]).toMatchObject({ attacker: 10, minimum: 2, assigned: 0, applies: false, satisfied: false });
    expect(model.conditionsText[0]).toContain('mientras no se bloquee, la condición no se aplica');
    expect(model.errors).toEqual([]);
    // Con el atacante sin bloquear no hay error local: Phase decide.
    expect(model.ready).toBe(true);
    expect(model.conditions[0].obligatory).toBe(false);
  });

  test('si se bloquea por debajo del mínimo, la condición sí se incumple — sin bloquear la confirmación', () => {
    const model = declarationModel(blockersState(), { '21': [10] });
    expect(model.conditions[0]).toMatchObject({ applies: true, satisfied: false, assigned: 1 });
    expect(model.conditionsText[0]).toContain('necesita 2 bloqueadoras si se bloquea; hay 1');
    // La hoja no reescribe la regla: informa y deja que Phase juzgue.
    expect(model.errors).toEqual([]);
    expect(model.ready).toBe(false);
  });

  test('`must_be_blocked_targets` se presenta como obligación de la bloqueadora', () => {
    const model = declarationModel(blockersState(), {});
    expect(model.conditionsText.some((note) => note.includes('Grizzly Bears debe bloquear a Savannah Lions si puede'))).toBe(true);
    // La condición «mínimo» se vuelve exigible porque la obligación existe.
    expect(model.conditions[0].obligatory).toBe(true);
    expect(model.conditions[0].applies).toBe(true);
  });

  test('un par fuera de los conjuntos legales y una capacidad excedida son errores locales', () => {
    const model = declarationModel(blockersState(), { '21': [10, 11] });
    expect(model.illegalPairs).toEqual([[21, 11]]);
    expect(model.overCapacity).toEqual([21]);
    expect(model.ready).toBe(false);
    expect(model.errors).toContain('Grizzly Bears no puede bloquear a Silver Knight.');
    expect(model.errors.some((note) => note.startsWith('Grizzly Bears no puede bloquear a 2 criaturas'))).toBe(true);
  });

  test('las obligaciones de atacar y bloquear son avisos, no errores', () => {
    const model = declarationModel(
      blockersState({ blocker_constraints: { '20': { kind: 'MustBlock' }, '21': { kind: 'CantBlock' } } }),
      {}
    );
    expect(model.warnings).toContain('Serra Angel debe bloquear si puede.');
    expect(model.warnings).toContain('Grizzly Bears no puede bloquear.');
    expect(model.errors).toEqual([]);
  });

  test('sin ventana de combate no hay filas inventadas', () => {
    const priority = declarationModel(snap('Priority', { player: 0 }), {});
    expect(priority.window).toBeNull();
    expect(priority.attackers).toEqual([]);
    expect(priority.blockers).toEqual([]);
    expect(priority.attackMode).toBe(false);
  });

  test('los destinos se nombran con el nombre de la carta o con el asiento', () => {
    expect(attackTargetLabel({ type: 'Player', data: 1 }, objects)).toBe('jugador 2');
    expect(attackTargetLabel({ type: 'Planeswalker', data: 30 }, objects)).toBe('Ajani, Caller of the Pride');
    expect(attackTargetLabel({ type: 'Battle', data: 99 }, objects)).toBe('Objeto 99');
    expect(attackTargetLabel(undefined, objects)).toBe('sin destino');
  });
});

/* ------------------------------------------------------------------ */
/* 1.2 · la declaración queda atada a su ventana                      */
/* ------------------------------------------------------------------ */

describe('identidad de la ventana y límite de despacho', () => {
  const declaration = { type: 'DeclareBlockers', data: {} } as never;

  test('la ventana es partida + asiento + revisión + tipo, no sólo el tipo', () => {
    const original = blockersState();
    const anchor = combatWindowAnchor(original, 1);
    expect(anchor).toMatchObject({ game: 1, viewer: 0, revision: 12, window: 'DeclareBlockers', actor: 0 });
    expect(combatWindowStatus(anchor!, original, 1)).toBe('ok');
    // Mismo tipo, otra revisión: es otra ventana.
    const later = { ...original, revision: 13 } as EngineSnapshot;
    expect(combatWindowStatus(anchor!, later, 1)).toBe('revision-changed');
    // Otra partida.
    expect(combatWindowStatus(anchor!, original, 2)).toBe('game-changed');
    // Otro asiento.
    const away = { ...original, viewer: 1 } as EngineSnapshot;
    expect(combatWindowStatus(anchor!, away, 1)).toBe('seat-changed');
    // Otra ventana.
    const attack = snap('DeclareAttackers', { player: 0, valid_attacker_ids: [10] }, 0);
    expect(combatWindowStatus(anchor!, attack, 1)).toBe('window-changed');
    // Ventana desaparecida.
    const priority = snap('Priority', { player: 0 }, 0);
    expect(combatWindowStatus(anchor!, priority, 1)).toBe('no-window');
  });

  test('cambio de ventana, de asiento y de revisión se rechazan al despachar', () => {
    const original = blockersState();
    const anchor = combatWindowAnchor(original, 1)!;

    // Cambio de ventana: el borrador de bloqueos en una ventana de ataque.
    const attack = snap('DeclareAttackers', { player: 0, valid_attacker_ids: [10] }, 0);
    expect(combatDeclarationGuard({ snapshot: attack, game: 1, action: declaration, anchor })).toMatchObject({
      kind: 'stale', code: 'window_changed', clearDraft: true
    });

    // Cambio de asiento: la mesa ahora la ve el otro y la autoridad cae primero.
    const away = { ...original, viewer: 1 } as EngineSnapshot;
    expect(combatDeclarationGuard({ snapshot: away, game: 1, action: declaration, anchor })).toMatchObject({
      kind: 'rejected', code: 'not_your_window', clearDraft: false
    });

    // Cambio de revisión **conservando el mismo tipo de ventana**.
    const later = { ...original, revision: 13 } as EngineSnapshot;
    expect(combatDeclarationGuard({ snapshot: later, game: 1, action: declaration, anchor })).toMatchObject({
      kind: 'stale', code: 'stale_window', clearDraft: true
    });

    // Misma ventana intacta: la declaración pasa.
    expect(combatDeclarationGuard({ snapshot: original, game: 1, action: declaration, anchor })).toBeNull();
  });

  test('una acción antigua no entra en una ventana posterior del mismo tipo', () => {
    const first = blockersState();
    const anchor = combatWindowAnchor(first, 1)!;
    // El borrador nació en la revisión 12. El combate siguiente vuelve a abrir
    // `DeclareBlockers`, pero en la revisión 40: es una ventana nueva.
    const second = { ...blockersState(), revision: 40 } as EngineSnapshot;
    expect(combatWindowStatus(anchor, second, 1)).toBe('revision-changed');
    expect(combatDeclarationGuard({ snapshot: second, game: 1, action: declaration, anchor })?.code).toBe('stale_window');
  });

  test('dos confirmaciones encoladas: la segunda ya no es de esta ventana', () => {
    const made = blockersState();
    const anchor = combatWindowAnchor(made, 1)!;
    const expected = { viewer: anchor.viewer, revision: anchor.revision, window: anchor.window, game: anchor.game };
    // Primera: sale con el estado intacto.
    expect(combatBoundaryRefusal({ snapshot: made, game: 1, action: declaration, expected })).toBeNull();
    // La primera fue aceptada y Phase avanzó a prioridad del activo: la segunda,
    // que ya estaba en la cola, encuentra otra ventana.
    const afterFirst = snap('Priority', { player: 0 }, 0);
    expect(combatBoundaryRefusal({ snapshot: afterFirst, game: 1, action: declaration, expected })).toMatchObject({
      kind: 'stale', code: 'obsolete_window', clearDraft: true
    });
  });

  test('el límite de envío vuelve a comprobar la autoridad, no sólo la revisión', () => {
    const made = blockersState();
    const expected = { viewer: 0, revision: 12, window: 'DeclareBlockers', game: 1 };
    const away = { ...made, viewer: 1 } as EngineSnapshot;
    expect(combatBoundaryRefusal({ snapshot: away, game: 1, action: declaration, expected })).toMatchObject({
      kind: 'rejected', code: 'not_your_window', clearDraft: false
    });
    // Una acción que no es de combate no pasa por esta puerta.
    expect(combatBoundaryRefusal({ snapshot: away, game: 1, action: { type: 'PassPriority' } as never, expected })).toBeNull();
  });

  test('un rechazo legítimo de Phase no pasa por la guardia: conserva el borrador', () => {
    const made = blockersState();
    const anchor = combatWindowAnchor(made, 1)!;
    // La guardia sólo conoce autoridad y vigencia; el veredicto de legalidad es
    // del motor, y esta función no lo emite.
    expect(combatDeclarationGuard({ snapshot: made, game: 1, action: declaration, anchor })).toBeNull();
    expect(combatBoundaryRefusal({ snapshot: made, game: 1, action: declaration, expected: {
      viewer: 0, revision: 12, window: 'DeclareBlockers', game: 1
    } })).toBeNull();
  });
});

describe('UP-140 / RESOLUTION 1.1 · total publicado del reparto de daño', () => {
  test('el número de Phase manda, incluso cuando es 0', () => {
    // Atacante bloqueado sin bloqueadoras publicadas y sin arrollar: el prompt
    // conserva 6 y Phase publica 0 (CR 510.1c + 702.19b).
    expect(publishedDamageTotal({ combat_damage_normal_total: 0 })).toBe(0);
    expect(publishedDamageTotal({ combat_damage_normal_total: 4 })).toBe(4);
  });

  test('sin número publicado el total está ausente, nunca es la fuerza', () => {
    // RESOLUTION 1.1 §A: la fuerza del atacante **no** sustituye al total normal.
    expect(publishedDamageTotal({})).toBeNull();
    expect(publishedDamageTotal(null)).toBeNull();
    expect(publishedDamageTotal(undefined)).toBeNull();
    // Un valor que no es número no se interpreta: no se inventan totales.
    expect(publishedDamageTotal({ combat_damage_normal_total: '4' })).toBeNull();
    expect(publishedDamageTotal({ combat_damage_normal_total: Number.NaN })).toBeNull();
    expect(publishedDamageTotal({ combat_damage_normal_total: Infinity })).toBeNull();
  });
});
