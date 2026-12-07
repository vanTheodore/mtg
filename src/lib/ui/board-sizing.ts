/**
 * Continuous battlefield permanent sizing & grouping for Phase-Svelte 1.0.
 *
 * Ported from Phase upstream `client/src/components/board/boardSizing.ts` and
 * `groupRenderMode.ts` (`48da1400`, MIT OR Apache-2.0). Battlefield permanents
 * use Phase's compact `4:3` `ArtCropCard` ratio so two players' front and back
 * rows fit inside `100dvh` with zero document scroll and zero horizontal clip.
 */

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
