/** Geometry of Phase's stack fan, in CSS pixels. Semantic order stays with the engine. */
export function stackFanLayout(count: number, viewportWidth: number, viewportHeight: number) {
  const n = Math.max(1, count);
  const widthScale = viewportWidth < 640 ? .58 : viewportWidth < 1024 ? .72 : viewportWidth < 1440 ? .86 : 1;
  const heightScale = viewportHeight < 820 ? .9 : 1;
  const shrink = n <= 1 ? 1 : Math.max(140 / 240, 1.2 / Math.sqrt(n));
  const preferred = Math.round((n <= 1 ? 240 : Math.round(240 * shrink)) * widthScale * heightScale);
  const cardWidth = Math.max(112, Math.min(preferred, Math.max(112, viewportWidth - 52)));
  const cardHeight = Math.max(156, Math.round(cardWidth * 88 / 63));
  const nameFont = Math.min(17, Math.max(11, Math.round(cardHeight * .036)));
  const nameTop = Math.max(9 + Math.ceil((nameFont + 1) * 1.25) + 1, Math.ceil(cardHeight * .125) + 1);
  const nameHeight = Math.max(18, Math.round(nameFont * 1.6));
  const step = Math.ceil(Math.max(nameTop + nameHeight + 4, 48));
  const gap = viewportWidth < 768 ? 5 : 10;
  const padding = viewportWidth < 768 ? 12 : 16;
  const panelWidth = Math.min(Math.max(200, cardWidth + gap * (n - 1) + padding * 2 + 2), Math.max(150, viewportWidth - 24));
  const stagger = n === 1 ? 0 : Math.min(gap, Math.max(0, (panelWidth - padding * 2 - cardWidth - 2) / (n - 1)));
  return { cardWidth, cardHeight, nameFont, step, stagger, padding, panelWidth, pileHeight: cardHeight + step * (n - 1) };
}
