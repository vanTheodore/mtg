/**
 * Phase `battlefieldProps.ts::groupByName` and `groupRenderMode.ts`, pin
 * 4aafdda3 (MIT OR Apache-2.0). Grouping is presentation only: members keep
 * their engine IDs and order. Do not use a representative to infer legality.
 * The original defaults to owner printings, so its printing comparison is
 * included by default; callers can explicitly choose the original legacy branch.
 */
import type { GameObject } from '#lib/engine/types.ts';

type CounterRow = { counter: unknown; count: unknown; magnitude?: unknown };
export type CounterDisplays = Record<string, { pills?: CounterRow[]; loyalty?: CounterRow | null }>;
export type BattlefieldRow = 'creatures' | 'lands' | 'support' | 'planeswalkers' | 'other';
export type GroupMode = 'single' | 'staggered' | 'expanded' | 'collapsed';
export interface PhaseGroup { key: string; primary: GameObject; members: GameObject[]; unbounded: boolean }

/** Phase partitionByType: preserve first-seen order within each distinct row. */
export function phasePartitionByType(objects: readonly GameObject[]): Record<BattlefieldRow, GameObject[]> {
  const rows: Record<BattlefieldRow, GameObject[]> = { creatures: [], lands: [], support: [], planeswalkers: [], other: [] };
  for (const obj of objects) {
    const subtypes = obj.card_types?.subtypes ?? [];
    if (obj.attached_to != null && subtypes.some(t => t === 'Aura' || t === 'Equipment' || t === 'Fortification')) continue;
    const types = obj.card_types?.core_types ?? [];
    const row: BattlefieldRow = types.includes('Creature') ? 'creatures'
      : types.includes('Land') ? 'lands'
      : types.includes('Planeswalker') ? 'planeswalkers'
      : types.includes('Artifact') || types.includes('Enchantment') || obj.card_id === 0 ? 'support' : 'other';
    rows[row].push(obj);
  }
  return rows;
}

export function phaseGroupKey(obj: GameObject, displays?: CounterDisplays, showOwnerPrintings = true): string {
  const keywords = (obj.keywords ?? []).map(k => typeof k === 'string' ? k : JSON.stringify(k)).sort().join(',');
  const colors = [...(obj.color ?? [])].sort().join('');
  const display = displays?.[String(obj.id)];
  const counters = [...(display?.pills ?? []), ...(display?.loyalty ? [display.loyalty] : [])]
    .map(r => `${r.counter}:${r.count}:${r.magnitude ?? 'Finite'}`).join(',');
  const publicName = obj.face_down && obj.display_visible_to_viewer !== true ? 'Face-down card' : obj.name;
  const legacyKey = `${publicName}|${obj.tapped}|${obj.face_down}|${obj.flipped}|${obj.transformed}|${obj.power}|${obj.toughness}|${obj.loyalty}|${obj.damage_marked}|${obj.has_summoning_sickness}|${obj.class_level ?? ''}|${colors}|${keywords}|${counters}|${obj.token_rules_text ?? ''}|${obj.token_image_ref?.preset_id ?? ''}|${obj.is_token ?? false}|${obj.is_commander ?? false}`;
  if (!showOwnerPrintings) return legacyKey;
  const source = obj.printed_ref ? obj : obj.is_emblem && obj.emblem_source ? obj.emblem_source : obj;
  const ref = source.printed_ref;
  const printing = (source as { printing?: {set_code?: string; collector_number?: string; automatic_art_catalog_version?: number; resolved_finish?: string | {foil?: unknown} } | null }).printing;
  const version = printing?.automatic_art_catalog_version;
  const validVersion = typeof version === 'number' && Number.isInteger(version) && version >= 1 && version <= 255 ? version : null;
  const finish = printing?.resolved_finish;
  const displayFinish = finish === 'etched' ? 'etched' : finish && typeof finish === 'object' ? finish.foil : undefined;
  const comparison = printing && ref?.oracle_id && ref.face_name
    ? [printing.set_code, printing.collector_number, ref.oracle_id, ref.face_name, validVersion, displayFinish] : null;
  return JSON.stringify([legacyKey, comparison]);
}

export function phaseGroupByName(
  objects: readonly GameObject[],
  options: { ringBearers?: ReadonlySet<number>; unbounded?: ReadonlySet<number>; counterDisplay?: CounterDisplays; showOwnerPrintings?: boolean } = {}
): PhaseGroup[] {
  const groups = new Map<string, GameObject[]>();
  for (const obj of objects) {
    const canGroup = (obj.attachments?.length ?? 0) === 0 && !options.ringBearers?.has(obj.id) && !obj.face_down && obj.merge_kind !== 'Meld';
    const key = canGroup ? phaseGroupKey(obj, options.counterDisplay, options.showOwnerPrintings ?? true) : `__solo_${obj.id}`;
    const group = groups.get(key);
    if (group) group.push(obj); else groups.set(key, [obj]);
  }
  return [...groups].map(([key, members]) => ({ key, primary: members[0]!, members,
    unbounded: members.every(m => options.unbounded?.has(m.id) === true) }));
}

export function phaseGroupMode(count: number, manualExpanded: boolean, containsBlockableAttackerDuringBlockers: boolean): GroupMode {
  if (count <= 1) return 'single';
  if (manualExpanded) return 'expanded';
  if (count >= 5) return 'collapsed';
  if (containsBlockableAttackerDuringBlockers) return 'expanded';
  return 'staggered';
}
export function phaseGroupStagger(row: BattlefieldRow): number {
  return row === 'creatures' ? 20 : row === 'lands' ? 10 : 14;
}
