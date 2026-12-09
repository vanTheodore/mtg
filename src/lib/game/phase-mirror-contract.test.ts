import { describe, expect, test } from 'bun:test';
import { differences, observe } from '../../../scripts/phase-mirror/compare.mjs';

const input = () => ({
  viewer: 0,
  state: { turn_number: 3, active_player: 0, priority_player: 0, phase: 'PreCombatMain', waiting_for: { type: 'Priority', data: { player: 0 } },
    players: [{ id: 0, life: 20, hand: [7], graveyard: [], library_count: 20 }, { id: 1, life: 20, hand: [99], graveyard: [], library_count: 20 }],
    objects: { '7': { id: 7, name: 'A', zone: 'Hand', controller: 0 }, '99': { id: 99, name: 'SECRET', zone: 'Hand' } }, battlefield: [], exile: [], stack: [] },
  legalActions: [{ type: 'PassPriority' }], byObject: { '7': [{ type: 'CastSpell', data: { object_id: 7 } }] }
});
describe('Phase Mirror observable contract', () => {
  test('does not export the opponent hand identity', () => {
    const value = observe(input());
    expect(JSON.stringify(value)).not.toContain('SECRET');
    expect(JSON.stringify(value)).not.toContain('99');
    expect(value.opponentHandCount).toBe(1);
  });
  test('conceals face-down characteristics in exported observations', () => {
    const x = input();
    x.state.objects['7'] = { ...x.state.objects['7'], face_down: true, power: 99, toughness: 98, oracle_text: 'SECRET' } as any;
    const visible = observe(x).visible[0];
    expect(visible.name).toBe('<hidden>');
    expect(visible.power).toBeNull();
    expect(visible.toughness).toBeNull();
    expect(JSON.stringify(visible)).not.toContain('SECRET');
  });
  test('identifies missing or additional actions, state and perspective', () => {
    const a = observe(input());
    const b = input(); b.legalActions.push({ type: 'Undo' });
    const diffs = differences(a, observe(b));
    expect(diffs.map((d: { path: string }) => d.path)).toContain('$.legal');
    expect(differences(a, { ...a, viewer: 1 })[0].path).toBe('$.viewer');
  });
  test('does not accept a missing observable as equivalence', () => {
    const x = input(); delete (x.state as { phase?: string }).phase;
    expect(() => observe(x)).toThrow('missing phase');
  });
  test('ignores only installation-specific action identities, never payloads or duplicate offers', () => {
    const a = input(); const b = input();
    b.byObject['7'][0] = { ...b.byObject['7'][0], interactionActionId: 'ephemeral' } as any;
    expect(differences(observe(a), observe(b))).toEqual([]);
    b.byObject['7'].push(b.byObject['7'][0]);
    expect(differences(observe(a), observe(b)).length).toBeGreaterThan(0);
  });
});

import { compareFeedback, compareInteraction, detectSecretExposure, zoneRelations } from '../../../scripts/phase-mirror/compare.mjs';
describe('Phase Mirror controlled mutations', () => {
  test('a missing legal action and a duplicated action are both detected', () => {
    const original = input();
    original.legalActions.push({ type: 'Undo' });
    const missing = input();
    expect(differences(observe(original), observe(missing)).some((d: {path: string}) => d.path === '$.legal')).toBe(true);
    const duplicate = input(); duplicate.legalActions.push({ type: 'PassPriority' });
    expect(differences(observe(input()), observe(duplicate)).some((d: {path: string}) => d.path === '$.legal')).toBe(true);
  });
  test('wrong selection and a capture of the wrong position fail independently', () => {
    const phase = { selected: [7], position: { viewer: 0, turn: 3, phase: 'DeclareAttackers' } };
    expect(compareInteraction(phase, { ...phase, selected: [8] }).map((x: {path: string}) => x.path)).toContain('$.selected[0]');
    expect(compareInteraction(phase, { ...phase, position: { ...phase.position, turn: 4 } }).map((x: {path: string}) => x.path)).toContain('$.position.turn');
  });
  test('a rendered secret is detected without reporting its identity', () => {
    expect(detectSecretExposure('Opponent: two cards', ['Unique secret name'])).toBe(0);
    expect(detectSecretExposure('Opponent: Unique secret name', ['Unique secret name'])).toBe(1);
  });
  test('moving the own zone above the opponent reverses the measured relation', () => {
    const a = { opponent: { x: 0, y: 0, width: 100, height: 40 }, own: { x: 0, y: 100, width: 100, height: 40 } };
    const b = { ...a, own: { ...a.own, y: -100 } };
    expect(differences(zoneRelations(a), zoneRelations(b)).length).toBeGreaterThan(0);
  });
  test('a missing visual transition is detected against two reference frames', () => {
    const before = Buffer.from('frame-before'), after = Buffer.from('frame-after');
    expect(compareFeedback(before, after, before, before)).toEqual({ phaseChanged: true, mesaChanged: false });
    expect(() => compareFeedback(before, after, before, Buffer.alloc(0))).toThrow('missing visual frame');
  });
});

test('same legal action multiset in a different order is still a divergence', () => {
  const phase = input();
  phase.legalActions = [{type:'PassPriority'}, {type:'ChooseOption', data:{index:1}}] as any;
  phase.byObject['7'] = [{type:'CastSpell', data:{object_id:7}}, {type:'ActivateAbility', data:{object_id:7}}] as any;
  const mesa = structuredClone(phase);
  mesa.legalActions.reverse();
  mesa.byObject['7'].reverse();
  const left = observe(phase), right = observe(mesa);
  expect(left.legal).toEqual(right.legal);
  expect(left.byObject).toEqual(right.byObject);
  const paths = differences(left, right).map((d: {path:string}) => d.path);
  expect(paths.some((p: string) => p.startsWith('$.legalOrder'))).toBe(true);
  expect(paths.some((p: string) => p.startsWith('$.byObjectOrder.7'))).toBe(true);
});
