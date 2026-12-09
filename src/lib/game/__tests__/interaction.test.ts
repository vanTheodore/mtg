import { expect, test } from 'bun:test';
import { attackTargets, blockedAttackerIds, blockTargets, canSelectObject, combatRole, isHiddenObject, manaActions, manualCast, nextBlockAssignment, permanentStates, sameTarget, targetAction, undoManaAction, objectSelectLabel } from '../interaction';
import type { EngineSnapshot } from '../../engine/types';

const object = { id: 10, card_id: 10, owner: 0, controller: 0, zone: 'Battlefield', name: 'Savannah Lions' };
const snapshot = {
  ok: true, viewer: 0, seed: 42, revision: 3, actions_applied: 3, metrics: {},
  state: {
    turn_number: 2, active_player: 0, priority_player: 0, phase: 'DeclareAttackers', players: [], battlefield: [10], stack: [], exile: [], objects: { '10': object },
    waiting_for: { type: 'DeclareAttackers', data: { player: 0, valid_attacker_ids: [10], valid_attack_targets_by_attacker: { '10': [{ type: 'Player', data: 1 }] } } },
    combat: { attackers: [{ object_id: 10, defending_player: 1, attack_target: { type: 'Player', data: 1 }, blocked: false }], blocker_assignments: {}, blocker_to_attacker: {} }
  },
  derived: {}, legal: { actions: [{ type: 'DeclareAttackers', data: { attacks: [[10, { type: 'Player', data: 1 }]] } }], spell_costs: {}, by_object: {} }
} as unknown as EngineSnapshot;

test('undo de maná sigue únicamente la proyección filtrada, incluso en un efecto opcional', () => {
  const state = { ...snapshot, state: { ...snapshot.state, waiting_for: { type: 'OptionalEffectChoice', data: { player: 0 } } }, derived: { undoable_mana_taps: [10, 99] }, legal: { actions: [], spell_costs: {}, by_object: {} } } as unknown as EngineSnapshot;
  expect(undoManaAction(state, 10)).toEqual({ type: 'UntapLandForMana', data: { object_id: 10 } });
  expect(canSelectObject(state, 10)).toBe(true);
  expect(objectSelectLabel(state, 10)).toBe('Deshacer giro para maná');
  expect(undoManaAction(state, 99)).toBeUndefined(); // no está en el campo
  expect(undoManaAction({ ...state, derived: {} }, 10)).toBeUndefined();
  expect(undoManaAction({ ...state, derived: { undoable_mana_taps: '10' } }, 10)).toBeUndefined();
});

test('efecto opcional ofrece sólo maná publicado en el mapa agrupado', () => {
  const activation = { type: 'ActivateAbility', data: { source_id: 10, ability_index: 0 } };
  const optional = { ...snapshot, state: { ...snapshot.state, waiting_for: { type: 'OptionalEffectChoice', data: { player: 0 } } }, legal: { actions: [], spell_costs: {}, by_object: { '10': [activation] } } } as unknown as EngineSnapshot;
  expect(manaActions(optional, 10)).toEqual([activation]);
  expect(canSelectObject(optional, 10)).toBe(true);
  const noMana = { ...optional, legal: { ...optional.legal, by_object: {} } };
  expect(manaActions(noMana, 10)).toEqual([]);
  expect(canSelectObject(noMana, 10)).toBe(false);
});

test('attack destinations come from the engine prompt', () => {
  expect(attackTargets(snapshot, 10)).toEqual([{ type: 'Player', data: 1 }]);
  expect(attackTargets(snapshot, 99)).toEqual([]);
  expect(combatRole(snapshot, 10)).toBe('Atacando');
  expect(canSelectObject(snapshot, 10)).toBe(true);
});
test('targets are matched through the externally tagged Phase wire shape', () => {
  const target = { ...snapshot, legal: { ...snapshot.legal, actions: [{ type: 'ChooseTarget', data: { target: { Player: 1 } } }] }, state: { ...snapshot.state, waiting_for: { type: 'TargetSelection', data: { selection: { current_slot: 0, current_legal_targets: [{ Player: 1 }] } } } } } as unknown as EngineSnapshot;
  expect(targetAction(target, { Player: 1 })?.type).toBe('ChooseTarget');
  expect(targetAction(target, { Player: 0 })).toBeUndefined();
  const blockers = { ...snapshot, state: { ...snapshot.state, waiting_for: { type: 'DeclareBlockers', data: { player: 0, valid_blocker_ids: [20], valid_block_targets: { '20': [10] } } } } } as unknown as EngineSnapshot;
  expect(blockTargets(blockers, 20)).toEqual([10]);
  expect(blockTargets({ ...blockers, state: { ...blockers.state, waiting_for: { type: 'DeclareBlockers', data: {} } } } as EngineSnapshot, 20)).toEqual([]);
  // Fail-closed: una ventana de combate sin actor publicado no ofrece nada.
  expect(
    blockTargets({ ...blockers, state: { ...blockers.state, waiting_for: { type: 'DeclareBlockers', data: { valid_blocker_ids: [20], valid_block_targets: { '20': [10] } } } } } as EngineSnapshot, 20)
  ).toEqual([]);
});
test('una ventana de otro asiento no deja seleccionar nada (CR 601.2c)', () => {
  // The seat that looks is 0; Phase named 1. `legal.actions` still carries the
  // other seat's `ChooseTarget` because the DTO is the engine's, not ours — the
  // surface must not turn it into a click.
  const slot = { legal_targets: [{ Object: 10 }], effect_kind: 'Destroy' };
  const away = {
    ...snapshot,
    viewer: 0,
    legal: { ...snapshot.legal, actions: [{ type: 'ChooseTarget', data: { target: { Object: 10 } } }] },
    state: {
      ...snapshot.state,
      battlefield: [10],
      objects: { '10': object },
      waiting_for: { type: 'TargetSelection', data: { player: 1, target_slots: [slot] } }
    }
  } as unknown as EngineSnapshot;
  expect(targetAction(away, { Object: 10 })).toBeUndefined();
  expect(canSelectObject(away, 10)).toBe(false);
  // The same window, seen by the seat Phase named, answers normally.
  const mine = {
    ...away,
    state: { ...away.state, waiting_for: { type: 'TargetSelection', data: { player: 0, target_slots: [slot] } } }
  } as unknown as EngineSnapshot;
  expect(targetAction(mine, { Object: 10 })?.type).toBe('ChooseTarget');
  expect(canSelectObject(mine, 10)).toBe(true);
});

test('manual payment preserves the engine-authored action and only changes preference', () => {
  const action = { type: 'CastSpell', data: { object_id: 10, card_id: 10, targets: [], payment_mode: { type: 'Auto' } } };
  expect(manualCast(action).data).toMatchObject({ object_id: 10, payment_mode: { type: 'Manual' } });
  expect(action.data.payment_mode).toEqual({ type: 'Auto' });
});
test('permanent states include counters and hidden objects expose no name', () => {
  expect(permanentStates({ ...object, tapped: true, counters: { PlusOnePlusOne: 2 } })).toEqual(['Girada', '2 +1/+1']);
  expect(isHiddenObject({ ...object, face_down: true })).toBe(true);
  expect(permanentStates({ ...object, face_down: true })).toEqual([]);
  expect(isHiddenObject({ ...object, face_down: true, display_visible_to_viewer: true })).toBe(true);
  expect(isHiddenObject({ ...object, zone: 'Exile', face_down: true, display_visible_to_viewer: true })).toBe(false);
  expect(isHiddenObject({ ...object, face_down: true, display_visible_to_viewer: false })).toBe(true);
});
test('mana actions are filtered from engine buckets only', () => {
  const s = { ...snapshot, legal: { ...snapshot.legal, actions: [{ type: 'TapLandForMana', data: { selection: { source: { object_id: 5 }, mana_type: 'Green' } } }], by_object: { '5': [{ type: 'ActivateManaSource', data: { selection: { source: { object_id: 5 }, mana_type: 'Green' } } }] } } } as unknown as EngineSnapshot;
  expect(manaActions(s, 5)).toHaveLength(2);
  expect(manaActions(s, 6)).toHaveLength(0);
});

test('block assignment accepts attacker-first and blocker-first clicks only from engine pairs', () => {
  const attackers = [10];
  const valid = (id: number) => (id === 20 ? [10] : []);
  expect(nextBlockAssignment(null, 20, attackers, valid)).toEqual({ selected: 20 });
  expect(nextBlockAssignment(20, 10, attackers, valid)).toEqual({ selected: null, assignment: [20, 10] });
  expect(nextBlockAssignment(10, 20, attackers, valid)).toEqual({ selected: null, assignment: [20, 10] });
  // A creature the engine did not offer as a blocker gives no assignment.
  expect(nextBlockAssignment(20, 99, attackers, valid)).toEqual({ selected: 99 });
  expect(nextBlockAssignment(20, 20, attackers, valid)).toEqual({ selected: null });
});

test('a blocking creature is labelled from the map Phase actually sends', () => {
  // Shape taken from `CombatState` (phase-engine/game/combat.rs): the bridge
  // forwards the struct unchanged, so there is `blocker_to_attacker`, never
  // `blockers`. Reading the wrong key meant a blocker was never marked.
  const withBlock = {
    ...snapshot,
    state: {
      ...snapshot.state,
      combat: {
        attackers: [{ object_id: 10, defending_player: 1, attack_target: { type: 'Player', data: 1 }, blocked: true }],
        blocker_assignments: { '10': [20] },
        blocker_to_attacker: { '20': [10] }
      }
    }
  } as unknown as EngineSnapshot;
  expect(combatRole(withBlock, 20)).toBe('Bloqueando');
  expect(combatRole(withBlock, 10)).toBe('Atacando');
  expect([...blockedAttackerIds(withBlock)]).toEqual([10]);
  // A creature that blocked and whose attacker left combat keeps the role: the
  // key stays with an empty list (CR 509.1g).
  const emptied = { ...withBlock, state: { ...withBlock.state, combat: { ...withBlock.state.combat!, blocker_to_attacker: { '20': [] } } } } as unknown as EngineSnapshot;
  expect(combatRole(emptied, 20)).toBe('Bloqueando');
  // The field that never existed must not be treated as truth either.
  const legacy = { ...withBlock, state: { ...withBlock.state, combat: { attackers: [], blockers: { '10': [20] } } } } as unknown as EngineSnapshot;
  expect(combatRole(legacy, 20)).toBeUndefined();
});


test('a face-down battlefield permanent remains selectable only when Phase offers it', () => {
  const slot = { current_slot: 0, current_legal_targets: [{ Object: 10 }] };
  const hidden = { ...object, face_down: true, display_visible_to_viewer: false };
  const target = { ...snapshot, state: { ...snapshot.state, objects: { '10': hidden }, waiting_for: { type: 'TargetSelection', data: { player: 0, selection: slot } } }, legal: { ...snapshot.legal, actions: [{ type: 'ChooseTarget', data: { target: { Object: 10 } } }] } } as unknown as EngineSnapshot;
  expect(canSelectObject(target, 10)).toBe(true);
  expect(isHiddenObject(hidden)).toBe(true);
  const notOffered = { ...target, legal: { ...target.legal, actions: [] }, state: { ...target.state, waiting_for: { type: 'TargetSelection', data: { player: 0, selection: { current_slot: 0, current_legal_targets: [] } } } } } as EngineSnapshot;
  expect(canSelectObject(notOffered, 10)).toBe(false);
});
