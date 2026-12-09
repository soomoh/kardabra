import { describe, expect, it } from 'vitest';
import { knownRuns, smoothPieces } from '../../src/lib/lineChart';

describe('knownRuns', () => {
  it('breaks the line at an unknown month instead of bridging it', () => {
    expect(knownRuns([true, true, true, false, true, true])).toEqual([
      [0, 1, 2],
      [4, 5],
    ]);
  });

  it('a card that started late has no line before its first month', () => {
    expect(knownRuns([false, false, true, true])).toEqual([[2, 3]]);
  });

  it('a single known month is a run of one, and none known is no runs', () => {
    expect(knownRuns([false, true, false])).toEqual([[1]]);
    expect(knownRuns([false, false])).toEqual([]);
  });
});

describe('smoothPieces', () => {
  const ys = (piece: string) =>
    piece
      .slice(1)
      .split(' ')
      .filter((_, i) => i % 2 === 1)
      .map(Number);

  it('one piece per gap, ending on each next point', () => {
    const pieces = smoothPieces(
      [
        [0, 100],
        [10, 50],
        [20, 80],
      ],
      0,
      200,
    );
    expect(pieces).toHaveLength(2);
    expect(pieces[0].endsWith(' 10 50')).toBe(true);
    expect(pieces[1].endsWith(' 20 80')).toBe(true);
  });

  it('a straight run stays straight', () => {
    expect(
      smoothPieces(
        [
          [0, 40],
          [30, 40],
          [60, 40],
        ],
        0,
        100,
      ),
    ).toEqual(['C5 40 20 40 30 40', 'C40 40 55 40 60 40']);
  });

  it('never swings below the ₹0 line or above the top after a sharp drop', () => {
    // Big, then nothing, then big again: unclamped, the curve dips under 0.
    const pieces = smoothPieces(
      [
        [0, 10],
        [10, 200],
        [20, 10],
        [30, 200],
      ],
      10,
      200,
    );
    for (const y of pieces.flatMap(ys)) {
      expect(y).toBeGreaterThanOrEqual(10);
      expect(y).toBeLessThanOrEqual(200);
    }
  });

  it('a lone point has no pieces', () => {
    expect(smoothPieces([[5, 5]], 0, 10)).toEqual([]);
  });
});
