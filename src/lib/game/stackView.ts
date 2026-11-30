import type { EngineSnapshot, GameObject, ObjectId } from '#lib/engine/types.ts';
import { isHidden } from './cards.ts';

export type StackEntry = { id: ObjectId; source_id: ObjectId; controller: number; kind: { type: string } };
export type StackEntryDetail = {
  source_name?: string;
  kind_label?: string;
  ability_kind?: { type?: string };
  ability_description?: string;
  selected_mode_labels?: string[];
  targets?: { label: string; target: unknown }[];
  paid?: unknown[];
  controller?: number;
  is_pending?: boolean;
};
export type StackDisplayGroup = { representative: ObjectId; count: number; member_ids: ObjectId[] };
export type StackRow = {
  id: ObjectId;
  name: string;
  controller: number;
  kind: string;
  description: string;
  modes: string[];
  targets: { label: string; target: unknown }[];
  paid: number;
  groupCount: number;
  isPending: boolean;
  source?: GameObject;
  isTop: boolean;
};

function kindLabel(type: string | undefined): string {
  switch (type) {
    case 'Spell': return 'Hechizo';
    case 'ActivatedAbility': return 'Habilidad activada';
    case 'TriggeredAbility': return 'Habilidad disparada';
    case 'KeywordAction': return 'Acción de palabra clave';
    case 'CombatDamage': return 'Daño de combate';
    default: return 'Objeto en la pila';
  }
}

/**
 * Read-only display projection of Phase stack DTOs. Phase owns the order,
 * stable ids, targets, controller, labels and grouping; the client only reverses
 * the published oldest-first collection so the resolving object is shown first.
 */
export function visibleStackRows(rows: StackRow[], expanded: boolean): StackRow[] {
  return expanded || rows.length <= 3 ? rows : rows.slice(0, 3);
}

/**
 * Text a stack row shows on screen: name, kind and controller. The `rank` badge
 * is decorative (`aria-hidden`), so it is intentionally not part of this run.
 */
export function stackRowVisibleText(row: StackRow): string {
  const group = row.groupCount > 1 ? ` · ×${row.groupCount}` : '';
  return `${row.name} ${row.kind} · Jugador ${row.controller + 1}${group}`;
}

/**
 * Accessible name of a stack row. It starts with `stackRowVisibleText` so the
 * visible label is a contiguous run of the name (WCAG 2.5.3 / axe
 * `label-content-name-mismatch`); the resolution position is only a prefix.
 */
export function stackRowLabel(row: StackRow, index: number): string {
  const position = row.isTop ? 'Se resolverá primero' : `Posición ${index + 1}`;
  return `${position}: ${stackRowVisibleText(row)}`;
}

export function stackRows(snapshot: EngineSnapshot | null): StackRow[] {
  if (!snapshot) return [];
  const stack = snapshot.state.stack as StackEntry[];
  if (stack.length === 0) return [];
  const objects = snapshot.state.objects;
  const details = (snapshot.derived.stack_entry_details ?? {}) as Record<string, StackEntryDetail>;
  const groups = (snapshot.derived.stack_display_groups ?? []) as StackDisplayGroup[];
  const groupByMember = groups.length ? new Map<ObjectId, StackDisplayGroup>() : null;
  if (groupByMember) for (const group of groups) for (const id of group.member_ids) groupByMember.set(id, group);
  return [...stack].reverse().flatMap((entry, order) => {
    if (typeof entry?.id !== 'number') return [];
    const detail = details[String(entry.id)];
    const rawSource = objects[String(entry.source_id)] as GameObject | undefined;
    const source = rawSource && !isHidden(rawSource) ? rawSource : undefined;
    const group = groupByMember?.get(entry.id);
    return [{
      id: entry.id,
      name: detail?.source_name ?? source?.name ?? 'Objeto en la pila',
      controller: detail?.controller ?? entry.controller,
      kind: detail?.kind_label ?? kindLabel(entry.kind?.type),
      description: detail?.ability_description ?? '',
      modes: detail?.selected_mode_labels ?? [],
      targets: detail?.targets ?? [],
      paid: detail?.paid?.length ?? 0,
      groupCount: group?.count ?? 1,
      isPending: detail?.is_pending === true,
      source,
      isTop: order === 0
    }];
  });
}
