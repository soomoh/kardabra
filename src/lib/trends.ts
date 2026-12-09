/**
 * The spend-trends chart's data, as plain functions testable without a DOM.
 * Each month's value is the stored cycle.spend, never re-derived here
 * (schema.ts CycleRecord.spend), so the chart agrees with every other view.
 */

// 6, not 12: the latest months must fit a 375px phone without scrolling.
const TRAILING_MONTHS = 6;
const MAX_NAMED_SERIES = 8;

export interface TrendsCard {
  id: string;
  nickname: string;
  createdAt: string; // ISO date-time — the stable ordering key, see below
  /** The card's colour (lib/cardColour.ts). */
  colour?: number;
}

/** The slice of CycleRecord this module needs. */
export interface TrendsCycle {
  cardId: string;
  period: string; // 'YYYY-MM'
  /** Missing for a cycle never computed; charted as 0. */
  spend?: number;
}

/** One series' values, aligned with MonthlyTrends.periods. `cardId: null`
 * is the folded 'Other' bucket (9th card onward). */
export interface TrendSeries {
  cardId: string | null;
  nickname: string;
  /** The card's colour; null for the folded 'Other' line (drawn grey). */
  colour: number | null;
  values: number[];
  /** Per period: the bill for that month is still unpaid (drawn hatched). */
  unpaid: boolean[];
  /** Per period: no statement for a month between the card's first and last
   * ones — its spend is unknown, not zero (the value is 0, so nothing is
   * drawn; the breakdown and table say "no statement"). */
  missing: boolean[];
  /** Per period: a statement exists, so the month has a point on the line.
   * Before a card's first statement there is nothing to draw, not ₹0. */
  known: boolean[];
}

export interface MonthlyTrends {
  /** The trailing TRAILING_MONTHS periods ending at the latest cycle,
   * oldest first; empty when there are no cycles. */
  periods: string[];
  /** Oldest card first, then 'Other'. Each line has its card's own
   * colour, so toggling one card off never repaints the others. */
  series: TrendSeries[];
  /** Sum across every series (including Other), one per period. */
  monthTotals: number[];
}

/** The TRAILING_MONTHS periods ending at `latestPeriod`, oldest first. */
function trailingPeriods(latestPeriod: string): string[] {
  const [yearStr, monthStr] = latestPeriod.split('-');
  let year = Number(yearStr);
  let month = Number(monthStr); // 1-indexed calendar month
  const periods: string[] = [];
  for (let i = 0; i < TRAILING_MONTHS; i++) {
    periods.unshift(
      `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}`,
    );
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return periods;
}

/** A (card, period) map key; neither part can contain a space. */
export function cycleKey(cardId: string, period: string): string {
  return `${cardId} ${period}`;
}

/** Per-card spend for the trailing months, from every card's cycles. */
export function monthlyTrends(
  cards: TrendsCard[],
  cycles: TrendsCycle[],
  /** cycleKey()s of the bills still unpaid. */
  unpaidKeys: ReadonlySet<string> = new Set(),
): MonthlyTrends {
  if (cycles.length === 0) {
    return { periods: [], series: [], monthTotals: [] };
  }

  const latestPeriod = cycles.reduce(
    (max, cycle) => (cycle.period > max ? cycle.period : max),
    cycles[0].period,
  );
  const periods = trailingPeriods(latestPeriod);
  const periodSet = new Set(periods);

  const spendByKey = new Map<string, number>();
  for (const cycle of cycles) {
    if (!periodSet.has(cycle.period)) continue;
    spendByKey.set(cycleKey(cycle.cardId, cycle.period), cycle.spend ?? 0);
  }

  const orderedCards = [...cards].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const namedCards = orderedCards.slice(0, MAX_NAMED_SERIES);
  const foldedCards = orderedCards.slice(MAX_NAMED_SERIES);

  // Each card's first and last month with a statement, across all history.
  const spanByCard = new Map<string, { first: string; last: string }>();
  for (const { cardId, period } of cycles) {
    const span = spanByCard.get(cardId);
    if (span === undefined)
      spanByCard.set(cardId, { first: period, last: period });
    else {
      if (period < span.first) span.first = period;
      if (period > span.last) span.last = period;
    }
  }
  const hasCycle = new Set(cycles.map((c) => cycleKey(c.cardId, c.period)));

  function valuesFor(cardId: string): number[] {
    // No cycle: 0 drawn. Before the first statement or after the last that
    // is truly nothing yet; in between, missingFor says it's unknown.
    return periods.map(
      (period) => spendByKey.get(cycleKey(cardId, period)) ?? 0,
    );
  }

  function missingFor(cardIds: string[]): boolean[] {
    return periods.map((period) =>
      cardIds.some((id) => {
        const span = spanByCard.get(id);
        return (
          span !== undefined &&
          period > span.first &&
          period < span.last &&
          !hasCycle.has(cycleKey(id, period))
        );
      }),
    );
  }

  function knownFor(cardIds: string[]): boolean[] {
    return periods.map((period) =>
      cardIds.some((id) => hasCycle.has(cycleKey(id, period))),
    );
  }

  function unpaidFor(cardIds: string[]): boolean[] {
    return periods.map((period) =>
      cardIds.some((id) => unpaidKeys.has(cycleKey(id, period))),
    );
  }

  const series: TrendSeries[] = namedCards.map((card) => ({
    cardId: card.id,
    nickname: card.nickname,
    colour: card.colour ?? 0,
    values: valuesFor(card.id),
    unpaid: unpaidFor([card.id]),
    missing: missingFor([card.id]),
    known: knownFor([card.id]),
  }));

  if (foldedCards.length > 0) {
    const foldedValues = periods.map((_, periodIndex) =>
      foldedCards.reduce(
        (sum, card) => sum + (valuesFor(card.id)[periodIndex] ?? 0),
        0,
      ),
    );
    series.push({
      cardId: null,
      nickname: 'Other',
      colour: null,
      values: foldedValues,
      unpaid: unpaidFor(foldedCards.map((card) => card.id)),
      missing: missingFor(foldedCards.map((card) => card.id)),
      known: knownFor(foldedCards.map((card) => card.id)),
    });
  }

  const monthTotals = periods.map((_, periodIndex) =>
    series.reduce((sum, s) => sum + s.values[periodIndex], 0),
  );

  return { periods, series, monthTotals };
}

/** Month totals over the series still shown after the legend toggles some
 * cards off. Other cards' values and colours never change. */
export function visibleMonthTotals(
  series: Pick<TrendSeries, 'cardId' | 'values'>[],
  excludedCardIds: ReadonlySet<string>,
): number[] {
  const visible = series.filter(
    (s) => s.cardId === null || !excludedCardIds.has(s.cardId),
  );
  if (visible.length === 0) return series[0]?.values.map(() => 0) ?? [];
  return visible[0].values.map((_, periodIndex) =>
    visible.reduce((sum, s) => sum + s.values[periodIndex], 0),
  );
}
