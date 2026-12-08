import { describe, expect, test } from 'bun:test';
import type { EngineSnapshot } from '#lib/engine/types.ts';
import { groupStackRows, stackRowLabel, stackRowVisibleText, stackRows, visibleStackRows } from '../stackView.ts';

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

  test('keeps each identity and never repeats a group badge while members are rendered separately', () => {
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
      id: 102, name: 'Lightning Bolt copy', kind: 'Spell',
      targets: [{ label: 'Jugador 2', target: { Player: 1 } }],
      description: 'Daño publicado por Phase', isPending: true
    });
    const rows = stackRows(snapshot);
    expect(rows.map(row => row.id)).toEqual([102,101,100]);
    expect(rows.map(stackRowVisibleText).every(text => !text.includes('×3'))).toBe(true);
  });

  test('folds only engine groups, preserves a sole legal target and splits distinct choices', () => {
    const rows = stackRows(fixture(3));
    const groups = [{ representative: 102, count: 3, member_ids: [100, 101, 102] }];
    const folded = groupStackRows(rows, groups, (id) => id === 100);
    expect(folded).toHaveLength(1);
    expect(folded[0]).toMatchObject({ id: 102, memberIds: [102, 101, 100], groupCount: 3, choiceId: 100, isTop: true });
    const split = groupStackRows(rows, groups, (id) => id !== 101);
    expect(split.map((row) => [row.id, row.choiceId, row.groupCount])).toEqual([[102, 102, 1], [101, null, 1], [100, 100, 1]]);
  });

  test('does not lose cards on invalid groups, differing printing or disclosures', () => {
    const rows = stackRows(fixture(3));
    expect(groupStackRows(rows, [{ representative: 102, count: 2, member_ids: [100, 102] }], () => false).map(row => row.id)).toEqual([102, 101, 100]);
    const groups = [{ representative: 102, count: 3, member_ids: [100, 101, 102] }];
    rows[1]!.artIdentity = JSON.stringify(['different', null]);
    expect(groupStackRows(rows, groups, () => false)).toHaveLength(3);
    rows[1]!.artIdentity = rows[0]!.artIdentity;
    rows[1]!.revealed = ['Only viewer-visible'];
    expect(groupStackRows(rows, groups, () => false)).toHaveLength(3);
  });

  test('reads revealed names only from the viewer-filtered engine projection', () => {
    const snapshot = fixture(2);
    (snapshot.derived as Record<string, unknown>).stack_revealed_cards = { '101': ['Forest', 'Mountain'], '100': [] };
    const rows = stackRows(snapshot);
    expect(rows[0]!.revealed).toEqual(['Forest', 'Mountain']);
    expect(rows[1]!.revealed).toEqual([]);
    (snapshot.derived as Record<string, unknown>).stack_revealed_cards = {};
    expect(stackRows(snapshot)[0]!.revealed).toEqual([]);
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

  test('the accessible name contains the visible row text verbatim (WCAG 2.5.3)', () => {
    const rows = stackRows(fixture(2));
    // axe `label-content-name-mismatch` requires the visible text tokens to be a
    // contiguous run of the accessible name: no extra word may sit in between.
    for (const [index, row] of rows.entries()) {
      const visible = stackRowVisibleText(row);
      const label = stackRowLabel(row, index);
      const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
      const visibleWords = words(visible);
      const labelWords = words(label);
      const start = labelWords.findIndex((_, i) => visibleWords.every((word, j) => labelWords[i + j] === word));
      expect(start, `${label} debe contener ${visible} de forma contigua`).toBeGreaterThanOrEqual(0);
      expect(label.endsWith(visible)).toBe(true);
    }
    expect(stackRowLabel(rows[0], 0)).toBe(`Se resolverá primero: ${stackRowVisibleText(rows[0])}`);
    expect(stackRowLabel(rows[1], 1)).toStartWith('Posición 2: ');
  });
});
