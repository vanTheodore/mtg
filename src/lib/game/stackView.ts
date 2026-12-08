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
  printing?: unknown;
  printed_ref?: unknown;
};
export type StackRow = {
  id: ObjectId;
  name: string;
  controller: number;
  kind: string;
  type: string;
  description: string;
  modes: string[];
  targets: { label: string; target: unknown }[];
  paid: number;
  isPending: boolean;
  source?: GameObject;
  isTop: boolean;
  /** Viewer-filtered names published by Phase for this exact stack entry. */
  revealed: string[];
  /** null means no detail authority; such entries cannot be grouped safely. */
  artIdentity: string | null;
};

export type DisplayStackRow = StackRow & {
  memberIds: ObjectId[];
  choiceId: ObjectId | null;
  groupCount: number;
};

type StackDisplayGroup = { representative: ObjectId; count: number; member_ids: ObjectId[] };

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
export function visibleStackRows<T extends StackRow>(rows: T[], expanded: boolean): T[] {
  return expanded || rows.length <= 3 ? rows : rows.slice(0, 3);
}

/**
 * Text a stack row shows on screen: name, kind and controller. The `rank` badge
 * is decorative (`aria-hidden`), so it is intentionally not part of this run.
 */
export function stackRowVisibleText(row: StackRow): string {
  return `${row.name} ${row.kind} · Jugador ${row.controller + 1}`;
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
  // This view still renders every member individually. An engine group count
  // belongs only on a *collapsed representative*, not on every member; doing
  // so falsely multiplies the visible stack. Preserve individual identities
  // until the new fan has a target-aware representative projection.
  return [...stack].reverse().flatMap((entry, order) => {
    if (typeof entry?.id !== 'number') return [];
    const detail = details[String(entry.id)];
    const rawRevealed = (snapshot.derived.stack_revealed_cards as Record<string, unknown> | undefined)?.[String(entry.id)];
    const revealed = Array.isArray(rawRevealed) ? rawRevealed.filter((name): name is string => typeof name === 'string') : [];
    const rawSource = objects[String(entry.source_id)] as GameObject | undefined;
    const source = rawSource && !isHidden(rawSource) ? rawSource : undefined;
    return [{
      id: entry.id,
      name: detail?.source_name ?? source?.name ?? 'Objeto en la pila',
      controller: detail?.controller ?? entry.controller,
      kind: detail?.kind_label ?? kindLabel(entry.kind?.type),
      type: entry.kind?.type ?? '',
      description: detail?.ability_description ?? '',
      modes: detail?.selected_mode_labels ?? [],
      targets: detail?.targets ?? [],
      paid: detail?.paid?.length ?? 0,
      isPending: detail?.is_pending === true,
      source,
      revealed,
      artIdentity: detail ? JSON.stringify([detail.printing ?? null, detail.printed_ref ?? null]) : null,
      isTop: order === 0
    }];
  });
}

/**
 * Fold only Phase-authored contiguous groups. More than one legal target must
 * remain separate, otherwise a single card would hide a real choice. Missing
 * art authority or differing owner printings also split, as in StackDisplay.
 * Malformed/incomplete grouping is ignored wholesale instead of losing entries.
 */
export function groupStackRows(
  rows: StackRow[],
  rawGroups: unknown,
  isLegal: (id: ObjectId) => boolean
): DisplayStackRow[] {
  const individual = (row: StackRow): DisplayStackRow => ({
    ...row, memberIds: [row.id], choiceId: isLegal(row.id) ? row.id : null, groupCount: 1
  });
  if (!Array.isArray(rawGroups) || rawGroups.length === 0) return rows.map(individual);
  const position = new Map(rows.map((row, index) => [row.id, index]));
  const seen = new Set<ObjectId>();
  const groups: { representative: StackRow; members: StackRow[] }[] = [];
  for (const raw of rawGroups as StackDisplayGroup[]) {
    if (!raw || !Array.isArray(raw.member_ids) || raw.member_ids.length !== raw.count || raw.count < 1 ||
        !raw.member_ids.includes(raw.representative)) return rows.map(individual);
    const members: StackRow[] = [];
    for (const id of raw.member_ids) {
      const index = position.get(id);
      if (index === undefined || seen.has(id)) return rows.map(individual);
      seen.add(id);
      members.push(rows[index]!);
    }
    members.sort((a, b) => position.get(a.id)! - position.get(b.id)!);
    if (members.some((row, index) => position.get(row.id)! !== position.get(members[0]!.id)! + index)) return rows.map(individual);
    groups.push({ representative: rows[position.get(raw.representative)!]!, members });
  }
  if (seen.size !== rows.length) return rows.map(individual);
  groups.sort((a, b) => position.get(a.members[0]!.id)! - position.get(b.members[0]!.id)!);
  return groups.flatMap(({ representative, members }) => {
    const legal = members.filter((row) => isLegal(row.id));
    const first = members[0]!;
    const split = legal.length >= 2 || members.some((row) => row.artIdentity === null || row.artIdentity !== first.artIdentity ||
      JSON.stringify(row.revealed) !== JSON.stringify(first.revealed));
    if (split) return members.map(individual);
    return [{ ...representative, isTop: members.some((row) => row.isTop),
      memberIds: members.map((row) => row.id), choiceId: legal[0]?.id ?? null, groupCount: members.length }];
  });
}
