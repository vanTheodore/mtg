import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot } from '#lib/engine/types.ts';
import { stackRows, visibleStackRows } from '../stackView.ts';

function fixture(count = 1): EngineSnapshot {
  const stack = Array.from({ length: count }, (_, index) => ({
    id: 100 + index,
    source_id: 500 + index,
    controller: index % 2,
    kind: { type: index === 1 ? 'TriggeredAbility' : 'Spell' }
  }));
  const stack_entry_details = Object.fromEntries(stack.map((entry, index) => [String(entry.id), {
    source_name: index === 1 ? 'Habilidad de origen' : `Hechizo ${index + 1}`,
    kind_label: index === 1 ? 'Triggered ability' : 'Spell',
    controller: entry.controller,
    targets: index === count - 1 ? [{ label: 'Jugador 2', target: { Player: 1 } }] : []
  }]));
  return {
    state: {
      stack,
      objects: Object.fromEntries(stack.map((entry, index) => [String(entry.source_id), {
        id: entry.source_id, card_id: index, name: `Fuente ${index + 1}`, owner: 0,
        controller: entry.controller, zone: 'Stack'
      }]))
    },
    derived: { stack_entry_details, stack_display_groups: [] }
  } as unknown as EngineSnapshot;
}

describe('Phase stack display projection', () => {
  test('puts Phase top-of-stack first while retaining the stable object id and controller', () => {
    const [top, next] = stackRows(fixture(2));
    expect(top).toMatchObject({ id: 101, name: 'Habilidad de origen', controller: 1, kind: 'Triggered ability', isTop: true });
    expect(next).toMatchObject({ id: 100, name: 'Hechizo 1', controller: 0, isTop: false });
  });

  test('uses Phase target, detail, and coalescing contracts; text/name does not classify copies', () => {
    const snapshot = fixture(3);
    (snapshot.derived as Record<string, unknown>).stack_entry_details = {
      '102': {
        source_name: 'Lightning Bolt copy',
        kind_label: 'Spell',
        targets: [{ label: 'Jugador 2', target: { Player: 1 } }],
        ability_description: 'Daño publicado por Phase',
        is_pending: true
      }
    };
    (snapshot.derived as Record<string, unknown>).stack_display_groups = [
      { representative: 102, count: 3, member_ids: [100, 101, 102] }
    ];
    expect(stackRows(snapshot)[0]).toMatchObject({
      id: 102, name: 'Lightning Bolt copy', kind: 'Spell', groupCount: 3,
      targets: [{ label: 'Jugador 2', target: { Player: 1 } }],
      description: 'Daño publicado por Phase', isPending: true
    });
  });

  test('a long stack exposes every Phase id for compact, expandable UI without positional identities', () => {
    const rows = stackRows(fixture(24));
    expect(rows).toHaveLength(24);
    expect(rows[0].id).toBe(123);
    expect(rows[23].id).toBe(100);
    expect(new Set(rows.map((row) => row.id)).size).toBe(24);
    expect(rows.filter((row) => row.isTop)).toHaveLength(1);
    expect(visibleStackRows(rows, false).map((row) => row.id)).toEqual([123, 122, 121]);
    expect(visibleStackRows(rows, true)).toHaveLength(24);
  });

  test('does not fall back to a hidden face-down source name', () => {
    const snapshot = fixture(1);
    snapshot.state.objects['500'].name = 'Opponent private card';
    snapshot.state.objects['500'].face_down = true;
    (snapshot.derived as Record<string, unknown>).stack_entry_details = {};
    expect(stackRows(snapshot)[0].name).toBe('Objeto en la pila');
  });

  test('an empty stack stays empty', () => {
    expect(stackRows(fixture(0))).toEqual([]);
  });
});
