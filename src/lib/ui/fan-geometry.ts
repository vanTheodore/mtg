/**
 * Phase's wide hand geometry, from client/src/components/card/fanGeometry.ts,
 * hand/handFanPresentation.ts and index.css at the pinned upstream commit
 * (MIT OR Apache-2.0). This is presentation only: the engine owns card identity
 * and legal actions. The Svelte hand now composes wings in the same row, but
 * still has an independent accessible scrolling fallback instead of Phase's
 * mobile drawer; visual and interaction parity remain unverified.
 */
export interface HandCardPose { index: number; xPx: number; yArcPx: number; angleDeg: number }
export interface HandFanLayout { cardWidth: number; cardHeight: number; totalWidth: number; stepPx: number; poses: HandCardPose[] }

export function phaseWideOverlap(count: number): number {
  if (count <= 3) return -0.1;
  if (count <= 5) return -0.15;
  if (count <= 7) return -0.25;
  return Math.max(-0.86, Math.min(-0.35, 4.5 / (count - 1) - 1));
}
export function phaseWideSpread(count: number): number {
  return count <= 1 ? 1 : 1 + (count - 1) * (1 + phaseWideOverlap(count));
}

/** Pixel equivalent of Phase's root CSS card-base and viewport rules. */
export function phaseHandCardBase(viewportWidth: number, viewportHeight: number): number {
  const w = viewportWidth, h = viewportHeight;
  const clamp = (min: number, value: number, max: number) => Math.max(min, Math.min(value, max));
  let base = w >= 1200 ? Math.max(clamp(72, (0.059 * w + 0.12 * h) / 2, 116), Math.min(.1074 * h, .0604 * w))
    : w >= 768 ? clamp(68, (.064 * w + .115 * h) / 2, 112)
    : clamp(64, (.07 * w + .11 * h) / 2, 108);
  let viewportScale = h <= 820 && w / h >= 1.1 ? .95 : 1;
  if (h <= 500) viewportScale = .75;
  if (w / h <= 10 / 11) {
    base = w >= 900 ? clamp(56, .06 * w, 84) : clamp(56, .0825 * w, 88);
    viewportScale = 1;
  }
  const handScale = w >= 768 ? 1.4 : w >= 640 ? 1.34 : 1.14;
  return base * viewportScale * handScale;
}

export function computeHandFanGeometry(input: {
  count: number; containerWidth: number; viewportWidth?: number; viewportHeight?: number;
  /** First index in a new non-empty section. Phase removes the negative margin
   * at these boundaries (exile → hand, hand → graveyard, companion). */
  seamIndices?: readonly number[]; userScale?: number;
}): HandFanLayout {
  const count = Math.max(0, Math.trunc(input.count));
  const viewportWidth = input.viewportWidth ?? input.containerWidth;
  const viewportHeight = input.viewportHeight ?? 900;
  const scale = input.userScale ?? 1;
  const spread = phaseWideSpread(count);
  const overlap = phaseWideOverlap(count);
  const seams = [...new Set(input.seamIndices ?? [])].filter(index => Number.isInteger(index) && index > 0 && index < count).sort((a, b) => a - b);
  // Phase's width cap uses the whole row's spreadFactor. The rendered flex row
  // additionally removes overlap at section boundaries. Account for those real
  // seams when fitting the measured Svelte container, not by reserving a
  // separate estimated width for wings.
  const occupiedSpread = spread - overlap * seams.length;
  const capVw = Number((92 / spread).toFixed(2));
  const cardWidth = Math.min(phaseHandCardBase(viewportWidth, viewportHeight) * scale,
    viewportWidth * capVw / 100, Math.max(0, input.containerWidth) / occupiedSpread);
  const cardHeight = cardWidth * 1.4;
  const stepPx = cardWidth * (1 + overlap);
  const totalWidth = count === 0 ? 0 : cardWidth * occupiedSpread;
  const center = (count - 1) / 2;
  const shape = Math.max(2, count);
  const delta = Math.min(4, 24 / (shape - 1));
  const coefficient = shape <= 7 ? 3.5 : 32 / (((shape - 1) / 2) ** 2);
  const verticalScale = viewportHeight < 500 ? .5 : 1;
  const edgeLift = center * center * coefficient;
  const poses = Array.from({length:count}, (_, index) => {
    const distance = index - center;
    const offset = seams.filter(seam => seam <= index).length * -overlap * cardWidth;
    const xPx = index * stepPx + offset - (totalWidth - cardWidth) / 2;
    return { index, xPx, yArcPx: Math.min(distance * distance * coefficient, edgeLift) * verticalScale, angleDeg: distance * delta };
  });
  return {cardWidth, cardHeight, totalWidth, stepPx:count <= 1 ? cardWidth : stepPx, poses};
}

/** The same wide fan mirrored at the opponent's top edge. Phase sizes opponent
 * cards to .78 of the base card and scales the vertical arc by .78 / 1.4. */
export function computeOpponentHandFanGeometry(input: { count: number; viewportWidth: number; viewportHeight: number; userScale?: number }): HandFanLayout {
  const handScale = input.viewportWidth >= 768 ? 1.4 : input.viewportWidth >= 640 ? 1.34 : 1.14;
  const fan = computeHandFanGeometry({ ...input, containerWidth: input.viewportWidth - 16,
    userScale: (input.userScale ?? 1) * .78 / handScale });
  const verticalScale = .78 / 1.4;
  const resting = 48 * verticalScale * (input.viewportHeight < 500 ? .5 : 1);
  return { ...fan, poses: fan.poses.map(pose => ({ ...pose, angleDeg: -pose.angleDeg,
    yArcPx: -resting - pose.yArcPx * verticalScale })) };
}

/** Mesa currently interacts with the inline cards, unlike Phase's mobile drawer.
 * If an edge falls below the available inset, use the accessible scroller until
 * the drawer is implemented. Account for CSS's 50% 115% transform origin. */
export function fanExceedsBottomInset(layout: HandFanLayout, inset: number): boolean {
  return layout.poses.some(pose => {
    const radians = Math.abs(pose.angleDeg) * Math.PI / 180;
    const rotatedDrop = .15 * layout.cardHeight * (1 - Math.cos(radians)) +
      .5 * layout.cardWidth * Math.sin(radians);
    return pose.yArcPx + rotatedDrop > inset;
  });
}
