import type { GameObject } from '#lib/engine/types.ts';

/** Display-only composition corresponding to PlayerHand's exile / hand /
 * graveyard row. The actual objects and legality remain engine-owned; this
 * function neither changes zones nor manufactures an action. The name-only companion is appended by the hand component; Phase's organizer is not implemented by this projection. */
export function composeHandFan(hand: readonly GameObject[], wings: readonly GameObject[]) {
  const exile = wings.filter(object => object.zone === 'Exile');
  const graveyard = wings.filter(object => object.zone === 'Graveyard');
  const sections = [exile, hand, graveyard];
  const cards: GameObject[] = [];
  const seams: number[] = [];
  for (const section of sections) {
    if (!section.length) continue;
    if (cards.length) seams.push(cards.length);
    cards.push(...section);
  }
  return { cards, seams };
}
