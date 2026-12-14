/**
 * Each card has one colour everywhere (swatch, chart pill, credit meter):
 * an index into the brand's --card-1..12, stored on the card so deleting
 * another card never repaints it. No two cards share one while there are
 * colours left (user, 2026-12-15): a new card takes the least-used colour,
 * lowest first, so a fresh import goes 1, 2, 3 …; only a 13th card repeats.
 */

import type { CardRecord } from '../db/schema';

export const CARD_COLOURS = 12;

/** The colour a new card gets, given the cards already stored. */
export function nextCardColour(cards: readonly { colour?: number }[]): number {
  const used = new Array<number>(CARD_COLOURS).fill(0);
  for (const card of cards) {
    if (card.colour !== undefined) used[card.colour % CARD_COLOURS]++;
  }
  return used.indexOf(Math.min(...used));
}

/**
 * Every card with a colour of its own: the oldest card holding a colour
 * keeps it; a card without one, or sharing one with an older card (stored
 * when there were only four), gets the next free colour, oldest first.
 * Run at the DB upgrade and on restore.
 */
export function withColours<
  T extends Pick<CardRecord, 'createdAt'> & { colour?: number },
>(cards: readonly T[]): T[] {
  const byAge = [...cards].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  // Keepers first, so a younger card's colour is never taken from it by
  // an older duplicate being repainted.
  const taken = new Set<number>();
  const keepers = new Set<T>();
  for (const card of byAge) {
    if (card.colour === undefined || card.colour >= CARD_COLOURS) continue;
    if (taken.has(card.colour)) continue;
    taken.add(card.colour);
    keepers.add(card);
  }
  const placed: { colour?: number }[] = [...keepers];
  const assigned = new Map<T, number>();
  for (const card of byAge) {
    if (keepers.has(card)) continue;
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
