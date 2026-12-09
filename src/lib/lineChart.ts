/**
 * Geometry for the spend-trends line chart, kept apart from the component
 * so its failure modes are tested without a DOM: a line must break where a
 * month is unknown (never bridge it or draw it as ₹0), and a smoothed curve
 * must never swing past the plot (below ₹0 or above the top gridline).
 */

export type Point = readonly [x: number, y: number];

/** Index runs of consecutive known months: [[0,1,2],[4,5]] for a gap at 3.
 * A run of one is a lone dot, with no line to its neighbours. */
export function knownRuns(known: readonly boolean[]): number[][] {
  const runs: number[][] = [];
  let current: number[] = [];
  known.forEach((isKnown, index) => {
    if (isKnown) {
      current.push(index);
    } else if (current.length > 0) {
      runs.push(current);
      current = [];
    }
  });
  if (current.length > 0) runs.push(current);
  return runs;
}

/**
 * The cubic Bézier pieces of a smooth line through `points` (Catmull-Rom,
 * tension 1/6), one string per gap between points: "C x1 y1 x2 y2 x y".
 * Control points are held between `yTop` and `yBottom`, so a drop from a
 * big month to an empty one never dips under the ₹0 line.
 */
export function smoothPieces(
  points: readonly Point[],
  yTop: number,
  yBottom: number,
): string[] {
  const clamp = (y: number) => Math.min(yBottom, Math.max(yTop, y));
  const f = (n: number) => Number(n.toFixed(1));
  const pieces: string[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = clamp(p1[1] + (p2[1] - p0[1]) / 6);
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = clamp(p2[1] - (p3[1] - p1[1]) / 6);
    pieces.push(
      `C${f(c1x)} ${f(c1y)} ${f(c2x)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`,
    );
  }
  return pieces;
}
