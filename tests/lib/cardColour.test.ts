import { describe, expect, it } from 'vitest';
import {
  cardColourVar,
  nextCardColour,
  withColours,
} from '../../src/lib/cardColour';

describe('nextCardColour', () => {
  it('gives each of twelve cards its own colour, then starts again', () => {
    const cards: { colour?: number }[] = [];
    for (let n = 0; n < 12; n++) {
      expect(nextCardColour(cards)).toBe(n);
      cards.push({ colour: n });
    }
    expect(nextCardColour(cards)).toBe(0);
  });

  it('fills the gap a deleted card left before reusing a colour', () => {
    expect(nextCardColour([{ colour: 0 }, { colour: 2 }, { colour: 3 }])).toBe(
      1,
    );
  });
});

describe('withColours', () => {
  const card = (id: string, createdAt: string, colour?: number) => ({
    id,
    createdAt,
    ...(colour === undefined ? {} : { colour }),
  });

  it('colours uncoloured cards oldest first around the ones that have one', () => {
    const result = withColours([
      card('new', '2026-03-01'),
      card('kept', '2026-01-01', 0),
      card('old', '2026-02-01'),
    ]);
    expect(result.map((c) => [c.id, c.colour])).toEqual([
      ['new', 2],
      ['kept', 0],
      ['old', 1],
    ]);
  });

  it('repaints the younger card of a shared colour, never the older', () => {
    const result = withColours([
      card('young-0', '2026-05-01', 0),
      card('young-1', '2026-04-01', 1),
      card('first-0', '2026-01-01', 0),
      card('no-colour', '2026-02-01'),
      card('first-1', '2026-03-01', 1),
    ]);
    // The oldest holder of each colour keeps it; the rest take the free
    // colours oldest first.
    expect(result.map((c) => [c.id, c.colour])).toEqual([
      ['young-0', 4],
      ['young-1', 3],
      ['first-0', 0],
      ['no-colour', 2],
      ['first-1', 1],
    ]);
  });
});

describe('cardColourVar', () => {
  it('names the brand token, 1-based, and wraps', () => {
    expect(cardColourVar({ colour: 0 })).toBe('var(--card-1)');
    expect(cardColourVar({ colour: 3 })).toBe('var(--card-4)');
    expect(cardColourVar({ colour: 11 })).toBe('var(--card-12)');
    expect(cardColourVar({ colour: 13 })).toBe('var(--card-2)');
    expect(cardColourVar({})).toBe('var(--card-1)');
  });
});
