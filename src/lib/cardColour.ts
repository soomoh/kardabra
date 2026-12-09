/**
 * Each card has one colour everywhere (swatch, chart line, credit meter):
 * an index into the brand's --card-1..4, stored on the card so deleting
 * another card never repaints it. Assigned at creation (the least-used
 * colour, lowest first, so a fresh import goes 1, 2, 3, 4) and, for cards
 * stored before colours existed, in creation order (db.ts v5 upgrade and
 * restore).
 */

import type { CardRecord } from '../db/schema';

export const CARD_COLOURS = 4;

/** The colour a new card gets, given the cards already stored. */
export function nextCardColour(cards: readonly { colour?: number }[]): number {
  const used = new Array<number>(CARD_COLOURS).fill(0);
  for (const card of cards) {
    if (card.colour !== undefined) used[card.colour % CARD_COLOURS]++;
  }
  return used.indexOf(Math.min(...used));
}

/** Cards without a colour get one, oldest first; others keep theirs. */
export function withColours<
  T extends Pick<CardRecord, 'createdAt'> & { colour?: number },
>(cards: readonly T[]): T[] {
  const placed: { colour?: number }[] = cards.filter(
    (c) => c.colour !== undefined,
  );
  const byAge = [...cards].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const assigned = new Map<T, number>();
  for (const card of byAge) {
    if (card.colour !== undefined) continue;
    const colour = nextCardColour(placed);
    assigned.set(card, colour);
    placed.push({ colour });
  }
  return cards.map((c) =>
    assigned.has(c) ? { ...c, colour: assigned.get(c) } : c,
  );
}

/** The CSS colour for a card: `var(--card-N)`. */
export function cardColourVar(card: { colour?: number }): string {
  return `var(--card-${((card.colour ?? 0) % CARD_COLOURS) + 1})`;
}
