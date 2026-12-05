/**
 * Parabolic hand fan geometry for Phase-Svelte 1.0.
 *
 * Ported from Phase upstream `client/src/components/card/fanGeometry.ts`
 * (`48da1400`, MIT OR Apache-2.0). Computes each card's horizontal step,
 * parabolic vertical drop, and fan rotation so 1–30+ cards fit inside the
 * viewport width without horizontal page overflow while lifting cleanly on
 * hover/focus.
 */
export interface HandCardPose {
  index: number;
  xPx: number;
  yArcPx: number;
  angleDeg: number;
}

export interface HandFanLayout {
  cardWidth: number;
  cardHeight: number;
  totalWidth: number;
  stepPx: number;
  poses: HandCardPose[];
}

export function computeHandFanGeometry(input: {
  count: number;
  containerWidth: number;
  compactViewport?: boolean;
  userScale?: number;
}): HandFanLayout {
  const { count, containerWidth, compactViewport = false, userScale = 1 } = input;
  const scale = Math.min(1.2, Math.max(0.8, userScale));
  const maxBaseW = compactViewport ? 80 : 112;
  const safeWidth = Math.max(120, containerWidth - (compactViewport ? 20 : 32));
  // Shrink cardWidth smoothly on narrow screens or large hands so stepPx > 0.53 * cardWidth
  // where possible, and never exceed safeWidth even with 30+ cards in hand.
  const fitW = count > 1 ? Math.floor(safeWidth / (1 + 0.56 * (count - 1))) : maxBaseW;
  const cardWidth = Math.min(Math.max(28, safeWidth - 8), Math.max(36, Math.min(Math.round(maxBaseW * scale), Math.max(40, fitW))));
  const cardHeight = Math.round(cardWidth * (7 / 5));

  if (count <= 0) {
    return { cardWidth, cardHeight, totalWidth: 0, stepPx: 0, poses: [] };
  }
  if (count === 1) {
    return {
      cardWidth,
      cardHeight,
      totalWidth: cardWidth,
      stepPx: cardWidth,
      poses: [{ index: 0, xPx: 0, yArcPx: 0, angleDeg: 0 }]
    };
  }

  const idealStep = Math.round(cardWidth * (compactViewport ? 0.68 : 0.74));
  const maxAllowedStep = Math.max(2, (safeWidth - cardWidth) / (count - 1));
  const stepPx = Math.min(idealStep, maxAllowedStep);
  const totalWidth = Math.round(cardWidth + stepPx * (count - 1));

  // Subtle Phase parabolic arc: stronger for 4-10 cards, flattens gracefully at 18+ cards or on narrow phones.
  const densityDamping = count > 12 ? Math.max(0.25, 12 / count) : 1;
  const maxAngle = (compactViewport ? 5 : 9) * densityDamping;
  const maxArcDrop = (compactViewport ? 6 : 14) * densityDamping;

  const mid = (count - 1) / 2;
  const poses: HandCardPose[] = [];
  for (let i = 0; i < count; i++) {
    const t = mid === 0 ? 0 : (i - mid) / mid; // [-1, +1]
    const angleDeg = Number((t * maxAngle).toFixed(2));
    const yArcPx = Number((t * t * maxArcDrop).toFixed(2));
    const xPx = Number((i * stepPx - (totalWidth - cardWidth) / 2).toFixed(2));
    poses.push({ index: i, xPx, yArcPx, angleDeg });
  }

  return { cardWidth, cardHeight, totalWidth, stepPx, poses };
}
