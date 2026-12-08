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

describe('combat history feedback', () => {
  const objects = {
    '10': { id: 10, name: '2/2 Vanilla', zone: 'Battlefield', owner: 0, controller: 0, card_id: 1 },
    '11': { id: 11, name: '3/3 Vanilla', zone: 'Battlefield', owner: 0, controller: 0, card_id: 2 },
    '30': { id: 30, name: 'Jace Beleren', zone: 'Battlefield', owner: 1, controller: 1, card_id: 3 },
    '21': { id: 21, name: '2/3 Vanilla', zone: 'Battlefield', owner: 1, controller: 1, card_id: 4 }
  };

  test('names the published destination when an attacker goes to a planeswalker', () => {
    let id = 0;
    const entries = summarizeEvents([
      {
        type: 'AttackersDeclared',
        data: {
          attacker_ids: [10, 11],
          defending_player: 1,
          attacks: [
            [10, { type: 'Planeswalker', data: 30 }],
            [11, { type: 'Player', data: 1 }]
          ]
        }
      }
    ], objects, 5, () => ++id);
    expect(entries.map((entry) => entry.text)).toEqual([
      'Atacan 2/2 Vanilla, 3/3 Vanilla (Jugador 2).',
      '2/2 Vanilla ataca a Jace Beleren.'
    ]);
  });

  test('a player destination is already named by the declaration line', () => {
    let id = 0;
    const entries = summarizeEvents([
      { type: 'AttackersDeclared', data: { attacker_ids: [11], defending_player: 1, attacks: [[11, { type: 'Player', data: 1 }]] } }
    ], objects, 6, () => ++id);
    expect(entries.map((entry) => entry.text)).toEqual(['Atacan 3/3 Vanilla (Jugador 2).']);
  });

  test('stamped blockers use the matching incarnation, never a returned or hidden object', () => {
    const state = {
      ...objects,
      '21': { ...objects['21'], incarnation: 8 },
      '22': { ...objects['21'], id: 22, name: 'Reemplazo', incarnation: 2 },
      '23': { ...objects['21'], id: 23, name: 'Secreto', incarnation: 4, display_visible_to_viewer: false }
    };
    let id = 0;
    const entries = summarizeEvents([{ type:'BlockersDeclared', data:{
      assignments:[[21,10],[22,11],[23,10],[21,11],[21,10]],
      blocker_incarnations:[8,1,4,null,Number.MAX_SAFE_INTEGER + 1]
    }}], state, 9, ()=>++id);
    expect(entries.map(e=>e.text)).toEqual([
      '2/3 Vanilla bloquea a 2/2 Vanilla.',
      'una criatura bloquea a 3/3 Vanilla.',
      'una criatura bloquea a 2/2 Vanilla.',
      '2/3 Vanilla bloquea a 3/3 Vanilla.',
      'una criatura bloquea a 2/2 Vanilla.'
    ]);
    const absent = {...state, '21':{...state['21'], incarnation:undefined}};
    expect(summarizeEvents([{type:'BlockersDeclared',data:{assignments:[[21,10]],blocker_incarnations:[8]}}], absent, 9, ()=>++id)[0].text)
      .toBe('una criatura bloquea a 2/2 Vanilla.');
    // Phase omits a default-zero incarnation from the serialized object even
    // though it emits the exact zero stamp in BlockersDeclared.
    expect(summarizeEvents([{type:'BlockersDeclared',data:{assignments:[[21,10]],blocker_incarnations:[0]}}], absent, 9, ()=>++id)[0].text)
      .toBe('2/3 Vanilla bloquea a 2/2 Vanilla.');
    expect(summarizeEvents([{type:'BlockersDeclared',data:{assignments:[[21,10]],blocker_incarnations:[-1]}}], absent, 9, ()=>++id)[0].text)
      .toBe('una criatura bloquea a 2/2 Vanilla.');
  });

  test('blockers are published as (blocker, attacker) pairs, one line each', () => {
    let id = 0;
    const entries = summarizeEvents([
      { type: 'BlockersDeclared', data: { assignments: [[21, 10], [21, 11]] } }
    ], objects, 7, () => ++id);
    expect(entries.map((entry) => entry.text)).toEqual([
      '2/3 Vanilla bloquea a 2/2 Vanilla.',
      '2/3 Vanilla bloquea a 3/3 Vanilla.'
    ]);
  });
});
