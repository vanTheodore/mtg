/**
 * Measured creature row from Phase `BattlefieldRow.tsx`, pin 4aafdda3.
 * The readable floor can be larger than the available band; it does not imply
 * that all cards are reachable in the viewport. Preserve that distinction in
 * differential tests rather than silently replacing the original layout.
 */
export interface CreatureSizingInput {
  width: number;
  height: number;
  slots: number;
  /** Sum of visible card widths in ordinary card slots (melds use 1.4). */
  slotWidth?: number;
  tallestScale?: number;
  /** Width reserved for staggered members, not attached cards. */
  staggerWidth?: number;
  viewportWidth: number;
  viewportHeight: number;
}

export interface CreatureSizingResult {
  tileHeight: number;
  tileWidth: number;
  gap: number;
  wrap: boolean;
  attachmentPeekPx: number;
}

export function phaseCreatureSizing(input: CreatureSizingInput): CreatureSizingResult {
  const { width, height, slots, viewportWidth, viewportHeight } = input;
  const count = Math.max(1, slots);
  const slotWidth = input.slotWidth ?? count;
  const tallest = input.tallestScale ?? 1;
  const stagger = input.staggerWidth ?? 0;
  const gap = 8, rowGap = 12, aspect = 4 / 3;
  const compact = viewportHeight < 500;
  const minH = compact ? 56 : 80;
  const screenScale = Math.max(1, Math.min(viewportWidth / 1920, viewportHeight / 1080));
  const maxH = compact ? 90 : Math.round(150 * screenScale);
  const natural = Math.min(height / tallest,
    (width - Math.max(0, count - 1) * gap - stagger) / slotWidth / aspect, maxH);
  const wrap = natural < minH;
  let cardH = Math.max(minH, natural);
  if (wrap) {
    cardH = minH;
    for (let rows = 2; rows <= 4; rows++) {
      const heightPerCard = (height - (rows - 1) * rowGap) / rows / tallest;
      const groupsPerRow = Math.ceil(count / rows);
      const slotsPerRow = groupsPerRow + (slotWidth - count);
      const widthPerCard = (width - (groupsPerRow - 1) * gap - stagger / rows) / slotsPerRow;
      const candidate = Math.max(minH, Math.min(heightPerCard, widthPerCard / aspect, maxH));
      if (candidate > cardH) cardH = candidate;
    }
  }
  return { tileHeight: cardH, tileWidth: cardH * aspect, gap, wrap, attachmentPeekPx: 20 };
}
