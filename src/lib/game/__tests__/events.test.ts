import { describe, expect, test } from 'bun:test';
import { summarizeEvents } from '../events.ts';

describe('stack history feedback', () => {
  test('uses confirmed push, resolution, and counter events without guessing from disappearance', () => {
    let id = 0;
    const entries = summarizeEvents([
      { type: 'StackPushed', data: { object_id: 22 } },
      { type: 'SpellCountered', data: { object_id: 22, countered_by: 30 } },
      { type: 'StackResolved', data: { object_id: 30 } }
    ], {
      '22': { id: 22, name: 'Rayo', zone: 'Stack', owner: 0, controller: 0, card_id: 1 },
      '30': { id: 30, name: 'Contrarrestar', zone: 'Stack', owner: 1, controller: 1, card_id: 2 }
    }, 9, () => ++id);

    expect(entries.map((entry) => entry.text)).toEqual([
      'Rayo entra en la pila.',
      'Rayo fue contrarrestado.',
      'Se resuelve: Contrarrestar.'
    ]);
    expect(entries.every((entry) => entry.revision === 9 && entry.kind === 'stack')).toBe(true);
    expect(entries.map((entry) => entry.id)).toEqual([1, 2, 3]);
  });

  test('does not duplicate a spell cast with its correlated stack push', () => {
    let id = 0;
    const entries = summarizeEvents([
      { type: 'SpellCast', data: { object_id: 22, controller: 0 } },
      { type: 'StackPushed', data: { object_id: 22 } }
    ], {
      '22': { id: 22, name: 'Rayo', zone: 'Stack', owner: 0, controller: 0, card_id: 1 }
    }, 11, () => ++id);
    expect(entries.map((entry) => entry.text)).toEqual(['Jugador 1 lanza Rayo.']);
  });

  test('does not report a confirmed resolution when the only observation is a missing row', () => {
    let id = 0;
    const entries = summarizeEvents([], {}, 10, () => ++id);
    expect(entries).toEqual([]);
  });
});
