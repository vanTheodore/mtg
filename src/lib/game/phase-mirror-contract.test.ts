import { describe, expect, test } from 'bun:test';
import { differences, observe } from '../../../scripts/phase-mirror/compare.mjs';

const input = () => ({
  viewer: 0,
  state: { active_player: 0, priority_player: 0, phase: 'PreCombatMain', waiting_for: { type: 'Priority', data: { player: 0 } },
    players: [{ id: 0, life: 20, hand: [7] }, { id: 1, life: 20, hand: [99] }],
    objects: { '7': { id: 7, name: 'A', zone: 'Hand', controller: 0 }, '99': { id: 99, name: 'SECRET', zone: 'Hand' } }, battlefield: [], stack: [] },
  legalActions: [{ type: 'PassPriority' }], byObject: { '7': [{ type: 'CastSpell', data: { object_id: 7 } }] }
});
describe('Phase Mirror observable contract', () => {
  test('does not export the opponent hand identity', () => {
    const value = observe(input());
    expect(JSON.stringify(value)).not.toContain('SECRET');
    expect(JSON.stringify(value)).not.toContain('99');
    expect(value.opponentHandCount).toBe(1);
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
