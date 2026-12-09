import { describe, expect, it } from 'vitest';
import {
  cardColourVar,
  nextCardColour,
  withColours,
} from '../../src/lib/cardColour';

describe('nextCardColour', () => {
  it('goes 0, 1, 2, 3 for a fresh import, then starts again', () => {
    expect(nextCardColour([])).toBe(0);
    expect(nextCardColour([{ colour: 0 }])).toBe(1);
    expect(nextCardColour([{ colour: 0 }, { colour: 1 }, { colour: 2 }])).toBe(
      3,
    );
    expect(
      nextCardColour([
        { colour: 0 },
        { colour: 1 },
        { colour: 2 },
        { colour: 3 },
      ]),
    ).toBe(0);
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
});

describe('cardColourVar', () => {
  it('names the brand token, 1-based, and wraps', () => {
    expect(cardColourVar({ colour: 0 })).toBe('var(--card-1)');
    expect(cardColourVar({ colour: 3 })).toBe('var(--card-4)');
    expect(cardColourVar({ colour: 5 })).toBe('var(--card-2)');
    expect(cardColourVar({})).toBe('var(--card-1)');
  });
});
