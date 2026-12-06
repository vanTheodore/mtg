/**
 * Continuous battlefield permanent sizing & grouping for Phase-Svelte 1.0.
 *
 * Ported from Phase upstream `client/src/components/board/boardSizing.ts` and
 * `groupRenderMode.ts` (`48da1400`, MIT OR Apache-2.0). Battlefield permanents
 * use Phase's compact `4:3` `ArtCropCard` ratio so two players' front and back
 * rows fit inside `100dvh` with zero document scroll and zero horizontal clip.
 */
import type { GameObject } from '#lib/engine/types.ts';
import { isHidden } from '#lib/game/cards.ts';

/**
 * Phase's battlefield permanent card (`PermanentCard.tsx` + `boardSizing.ts`)
 * uses width:height ≈ 1.18 (landscape-ish compact art crop) or 0.86 compact tile.
 * Using `TILE_ASPECT = 1.12` (width = height * 1.12, close to 4:3 art crop with
 * compact header) gives wide, readable art crops while fitting 8–10 permanents
 * side by side on a 1440px table and 4–5 per row on a 390px phone!
 */
export const BATTLEFIELD_TILE_ASPECT = 1.12;

export interface RowSizingInput {
  containerWidth: number;
  containerHeight: number;
  itemCount: number;
  attachmentCount?: number;
  zoneScale?: number;
  userScale?: number;
  compactViewport?: boolean;
}

export interface RowSizingResult {
  tileHeight: number;
  tileWidth: number;
  gap: number;
  rows: number;
  attachmentPeekPx: number;
}

export function computeBattlefieldRowSizing(input: RowSizingInput): RowSizingResult {
  const {
    containerWidth,
    containerHeight,
    itemCount,
    attachmentCount = 0,
    zoneScale = 1,
    userScale = 1,
    compactViewport = false
  } = input;

  const safeW = Math.max(200, containerWidth - 12);
  const safeH = Math.max(46, containerHeight - 6);
  const gap = compactViewport ? 5 : 8;
  const peek = compactViewport ? 14 : 20;

  // Sparse desktop boards have abundant field space. The former 106px cap
  // left permanents small even at 1920×1080; width and actual lane height
  // still constrain dense boards independently of this ceiling.
  const baseMaxH = compactViewport ? 76 : 140;
  const baseMinH = compactViewport ? 72 : 54;
  const preferredMaxH = Math.round(baseMaxH * zoneScale * Math.min(1.25, Math.max(0.75, userScale)));
  // On compact boards, width determines wrapping; additional rows scroll
  // within the field instead of shrinking every permanent to fit the lane.
  const maxH = compactViewport ? preferredMaxH : Math.min(safeH, preferredMaxH);
  const minH = Math.min(maxH, Math.round(baseMinH * zoneScale));

  if (itemCount <= 0) {
    const h = Math.max(minH, maxH);
    return {
      tileHeight: h,
      tileWidth: Math.round(h * BATTLEFIELD_TILE_ASPECT),
      gap,
      rows: 1,
      attachmentPeekPx: peek
    };
  }

  for (let rows = 1; rows <= 4; rows++) {
    const cols = Math.ceil(itemCount / rows);
    const extraAttachW = rows === 1 ? attachmentCount * peek : Math.ceil(attachmentCount / rows) * peek;
    const availPerRowW = Math.max(80, safeW - extraAttachW - Math.max(0, cols - 1) * gap);
    const maxTileWByWidth = availPerRowW / cols;
    const maxTileHByWidth = Math.floor(maxTileWByWidth / BATTLEFIELD_TILE_ASPECT);
    const maxTileHByHeight = compactViewport ? maxH : Math.floor((safeH - (rows - 1) * gap) / rows);
    const candidateH = Math.min(maxH, maxTileHByWidth, maxTileHByHeight);

    if (candidateH >= minH || rows === 4) {
      // If the available lane cannot hold all rows, retain a usable target
      // size and let the battlefield scroll instead of clipping tiny tiles.
      const clampedH = Math.max(44, Math.min(maxH, candidateH));
      return {
        tileHeight: clampedH,
        tileWidth: Math.max(50, Math.round(clampedH * BATTLEFIELD_TILE_ASPECT)),
        gap,
        rows,
        attachmentPeekPx: peek
      };
    }
  }

  return {
    tileHeight: minH,
    tileWidth: Math.round(minH * BATTLEFIELD_TILE_ASPECT),
    gap,
    rows: 1,
    attachmentPeekPx: peek
  };
}

export interface PermanentGroupItem {
  key: string;
  primary: GameObject;
  members: GameObject[];
  collapsed: boolean;
  /** Signature on the first member of an expanded group, for its collapse control. */
  expandedGroupKey?: string;
}

export function permanentGroupSignature(obj: GameObject): string {
  if (isHidden(obj)) return `hidden:${obj.id}`;
  const isToken = obj.is_token || obj.display_source === 'Token' || Boolean(obj.card_types?.core_types?.includes('Token'));
  const counters = Array.isArray(obj.counters) ? obj.counters : Object.entries(obj.counters ?? {});
  const stableList = (values: unknown[] | undefined) => (values ?? []).map(value => JSON.stringify(value)).sort();
  // A representative must not hide another permanent's visible properties.
  // Include Phase's public grouping dimensions and additional card-face data;
  // JSON avoids collisions from names or rules containing separators.
  return JSON.stringify([
    isToken, obj.controller, obj.name, obj.printed_ref, obj.tapped, obj.face_down,
    obj.flipped, obj.transformed, obj.modal_back_face, obj.is_copy, obj.is_commander,
    obj.power, obj.toughness, obj.loyalty, obj.damage_marked, obj.has_summoning_sickness,
    obj.class_level, stableList(obj.color), stableList(obj.keywords), stableList(obj.abilities),
    counters.filter(([, value]) => value !== 0).sort(([a], [b]) => a.localeCompare(b)),
    obj.card_types, obj.oracle_text, obj.token_rules_text, obj.token_image_ref, obj.token_art
  ]);
}

/**
 * Collapses identical tokens (2+) and identical non-token swarms (4+) unless
 * expanded by the user, carrying attachments, or participating in active
 * combat/selection where individual permanent identity matters.
 */
export function groupBattlefieldItems(
  items: GameObject[],
  options: {
    expandedKeys: ReadonlySet<string>;
    uncollapsibleIds: ReadonlySet<number>;
  }
): PermanentGroupItem[] {
  const buckets = new Map<string, GameObject[]>();
  const order: Array<{ kind: 'single'; obj: GameObject } | { kind: 'bucket'; sig: string }> = [];

  for (const obj of items) {
    const hasAttachments = (obj.attachments?.length ?? 0) > 0;
    if (isHidden(obj) || hasAttachments || options.uncollapsibleIds.has(obj.id)) {
      order.push({ kind: 'single', obj });
      continue;
    }
    const sig = permanentGroupSignature(obj);
    let bucket = buckets.get(sig);
    if (!bucket) {
      bucket = [];
      buckets.set(sig, bucket);
      order.push({ kind: 'bucket', sig });
    }
    bucket.push(obj);
  }

  const out: PermanentGroupItem[] = [];
  for (const slot of order) {
    if (slot.kind === 'single') {
      out.push({ key: `obj:${slot.obj.id}`, primary: slot.obj, members: [slot.obj], collapsed: false });
      continue;
    }
    const members = buckets.get(slot.sig) ?? [];
    if (members.length === 0) continue;
    const isToken = members[0].is_token || members[0].display_source === 'Token' || Boolean(members[0].card_types?.core_types?.includes('Token'));
    const threshold = isToken ? 2 : 4;
    const canCollapse = members.length >= threshold;
    if (!canCollapse) {
      for (const m of members) {
        out.push({ key: `obj:${m.id}`, primary: m, members: [m], collapsed: false });
      }
    } else if (options.expandedKeys.has(slot.sig)) {
      for (const [index, m] of members.entries()) {
        out.push({ key: `${slot.sig}:${m.id}`, primary: m, members: [m], collapsed: false, expandedGroupKey: index === 0 ? slot.sig : undefined });
      }
    } else {
      out.push({ key: slot.sig, primary: members[0], members, collapsed: true });
    }
  }
  return out;
}

/**
 * Phase BattlefieldRow.tsx measured creature fit (pin 4aafdda). The natural
 * one-row height, not the clamped height, decides when to wrap. The readable
 * floor may exceed the available height: the caller must expose overflow.
 */
export function phaseCreatureSizing(input: {
  width: number; height: number; slots: number; attachmentWidth?: number;
  viewportWidth: number; viewportHeight: number; userScale?: number; preferSingleRow?: boolean;
}): RowSizingResult {
  const { width, height, slots, viewportWidth, viewportHeight } = input;
  const count = Math.max(1, slots);
  const gap = 8;
  const rowGap = 12;
  const compactHeight = viewportHeight <= 500;
  const userScale = Math.min(1.6, Math.max(0.7, input.userScale ?? 1));
  const defaultMinH = (compactHeight ? 56 : 80) * userScale;
  // During direct selection every offered identity must remain independently
  // hittable. Prefer a single row when it can still provide 56px targets;
  // larger pools retain the regular measured multi-row layout.
  const oneRowHeight = (width - Math.max(0, count - 1) * gap - Math.max(0, input.attachmentWidth ?? 0)) / count / (4 / 3);
  const minH = input.preferSingleRow && oneRowHeight >= 56 * userScale
    ? Math.min(defaultMinH, oneRowHeight) : defaultMinH;
  const scale = Math.max(1, Math.min(viewportWidth / 1920, viewportHeight / 1080));
  const maxH = (compactHeight ? 90 : Math.round(150 * scale)) * userScale;
  const reserved = Math.max(0, input.attachmentWidth ?? 0);
  const natural = Math.min(height, (width - Math.max(0, count - 1) * gap - reserved) / count / (4 / 3), maxH);
  let best = Math.max(minH, natural);
  let rows = 1;
  if (natural < minH) {
    best = minH;
    rows = Math.min(4, Math.max(2, Math.ceil(count * (minH * 4 / 3 + gap) / Math.max(1, width))));
    for (let r = 2; r <= 4; r++) {
      const perRow = Math.ceil(count / r);
      const byHeight = (height - (r - 1) * rowGap) / r;
      const byWidth = (width - (perRow - 1) * gap - reserved / r) / perRow / (4 / 3);
      const candidate = Math.max(minH, Math.min(byHeight, byWidth, maxH));
      if (candidate > best) { best = candidate; rows = r; }
    }
  }
  return { tileHeight: best, tileWidth: best * 4 / 3, gap, rows, attachmentPeekPx: 20 };
}
