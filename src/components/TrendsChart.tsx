import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import type { MonthlyTrends, TrendSeries } from '../lib/trends';
import { allocateSegmentHeights, visibleMonthTotals } from '../lib/trends';
import { cardColourVar } from '../lib/cardColour';
import { formatINR, formatINRCompact } from '../lib/money';
import { formatPeriodLabel, periodAxisLabel } from '../lib/dates';

/**
 * Hand-rolled SVG stacked chart, no charting library: six months and a few
 * cards are small enough that a library would cost more in bundle size and
 * API-learning than it saves. Every number comes pre-computed from
 * lib/trends.ts's monthlyTrends; the geometry with real failure modes
 * (segment heights that stay honest) is lib/trends.ts's
 * allocateSegmentHeights. This file turns numbers into SVG coordinates and
 * handles hover, toggle and table-view state.
 *
 * Look (DESIGN.md): one column per month, a pill per card in the card's
 * colour with gaps between, as Insights' card split; a card whose bill for
 * that month is still unpaid is hatched. Lines tangled as cards grew; a
 * stack keeps each month one shape. Card colours repeat past four, which
 * is one reason the table view is not optional.
 */

interface TrendsChartProps {
  trends: MonthlyTrends;
}

// The drawing is sized from the container's measured width (not scaled by
// a fixed viewBox), so text and strokes stay at their real pixel size on
// every screen; a phone gets a taller plot, nearly square, instead of a
// shrunken desktop chart. 300px is the narrowest; narrower scrolls.
const MIN_CHART_WIDTH = 300;
const PHONE_BELOW = 500;
const CHART_HEIGHT = 300;
const PHONE_CHART_HEIGHT = 320;
const MARGIN_LEFT = 48;
const PHONE_MARGIN_LEFT = 40;
const MARGIN_RIGHT = 16;
const MARGIN_TOP = 20;
const MARGIN_BOTTOM = 44; // month label + the year under it
const GRIDLINE_COUNT = 3; // 4 lines: 0, 1/3, 2/3 and the top value
const BAND_INSET = 6; // px each side of a month's hover band
const BAR_WIDTH_RATIO = 0.5; // of a month's slot
const MAX_BAR_WIDTH = 40; // px: pills, not slabs, on a wide screen
const SEGMENT_GAP = 4; // px between a month's pills
const HATCH_STROKE = 2; // px outline around an unpaid (hatched) pill
// Visibility floors, small so they don't distort sizes: a ₹500 spend must
// not look like a ₹3,000 one. allocateSegmentHeights applies them only
// when the size order survives. A hatched pill needs room for its outline.
const MIN_SEGMENT_PX = 4;
const MIN_HATCHED_PX = 6;

/** The smallest "nice" (1/2/5 * 10^n) ceiling for `max`, used as the top
 * gridline so the four gridlines land on round numbers instead of
 * whatever the largest value happens to be. Returns at least 1 so a chart
 * with every value at 0 still has a scale instead of dividing by zero. */
function niceCeiling(max: number): number {
  if (max <= 0) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(max));
  const residual = max / magnitude;
  const niceResidual =
    residual <= 1 ? 1 : residual <= 2 ? 2 : residual <= 5 ? 5 : 10;
  return niceResidual * magnitude;
}

/** The month whose breakdown is showing, where to anchor it (px, in the
 * section's box), and what opened it: `hover` follows the mouse away,
 * `focus` lasts while the month has keyboard focus, `pin` (a tap, click or
 * Enter) stays until dismissed. */
interface Tooltip {
  periodIndex: number;
  /** The month column's centre and half its width, and the plot's top. */
  x: number;
  half: number;
  y: number;
  mode: 'hover' | 'focus' | 'pin';
}

const HOVER_CLOSE_MS = 300;

function TrendsChart({ trends }: TrendsChartProps) {
  const [excludedCardIds, setExcludedCardIds] = useState<Set<string>>(
    new Set(),
  );
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const [tooltip, setTooltip] = useState<Tooltip | null>(null);
  const containerRef = useRef<HTMLElement | null>(null);
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const hatchPrefix = useId();
  // The breakdown sits beside its month's column, never over it: a box
  // above a tall bar would cover the column's own tap target. Right of
  // the column when it fits in the panel, else left; measured after
  // render, since its width depends on the names.
  useLayoutEffect(() => {
    const box = tooltipRef.current;
    const panel = containerRef.current;
    if (box === null || panel === null || tooltip === null) return;
    const edge = 8;
    const right = tooltip.x + tooltip.half + edge;
    const left =
      right + box.offsetWidth <= panel.clientWidth - edge
        ? right
        : tooltip.x - tooltip.half - edge - box.offsetWidth;
    box.style.left = `${Math.max(edge, left)}px`;
    box.style.top = `${tooltip.y}px`;
  }, [tooltip]);
  // While open: Escape closes it wherever focus is, and a tap or click
  // outside the month columns closes a pinned one (a tap doesn't always
  // move focus, so blur alone can't be relied on).
  useEffect(() => {
    if (tooltip === null) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setTooltip(null);
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Element | null;
      if (!target?.closest?.('.trends-hit, .trends-tooltip')) setTooltip(null);
    }
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown);
    };
  }, [tooltip]);
  // Leaving a month closes its hover breakdown only after a moment, and
  // entering another cancels that, so crossing the gap between months
  // doesn't flicker.
  const hoverClose = useRef<number | null>(null);
  function cancelHoverClose() {
    if (hoverClose.current !== null) clearTimeout(hoverClose.current);
    hoverClose.current = null;
  }
  function closeHoverSoon() {
    cancelHoverClose();
    hoverClose.current = window.setTimeout(() => {
      hoverClose.current = null;
      setTooltip((t) => (t?.mode === 'hover' ? null : t));
    }, HOVER_CLOSE_MS);
  }
  useEffect(() => cancelHoverClose, []);
  const [svgWidth, setChartWidth] = useState(MIN_CHART_WIDTH);
  // Callback ref (re-attached when the table view swaps the chart out);
  // React 19 runs the returned cleanup on detach.
  const measureRef = useCallback((element: HTMLDivElement | null) => {
    if (element === null) return;
    const observer = new ResizeObserver(([entry]) =>
      setChartWidth(
        Math.max(MIN_CHART_WIDTH, Math.floor(entry.contentRect.width)),
      ),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (trends.periods.length === 0) return null;

  function toggleCard(cardId: string) {
    setTooltip(null); // its totals and position change with the stack
    setExcludedCardIds((current) => {
      const next = new Set(current);
      if (next.has(cardId)) {
        next.delete(cardId);
      } else {
        next.add(cardId);
      }
      return next;
    });
  }

  // Recomputed on every toggle, not stored: a card toggled off leaves the
  // chart and the scale, so the remaining bars fill the height.
  const visibleSeries = trends.series.filter(
    (s) => s.cardId === null || !excludedCardIds.has(s.cardId),
  );
  const monthTotals = visibleMonthTotals(trends.series, excludedCardIds);
  const chartMax = niceCeiling(Math.max(0, ...monthTotals));

  const phone = svgWidth < PHONE_BELOW;
  const height = phone ? PHONE_CHART_HEIGHT : CHART_HEIGHT;
  const left = phone ? PHONE_MARGIN_LEFT : MARGIN_LEFT;
  const plotHeight = height - MARGIN_TOP - MARGIN_BOTTOM;
  const chartBottom = MARGIN_TOP + plotHeight;
  const months = trends.periods.length;
  const slot = (svgWidth - left - MARGIN_RIGHT) / months;
  const xFor = (index: number) => left + slot * (index + 0.5);
  const yFor = (value: number) => chartBottom - (value / chartMax) * plotHeight;
  const bandWidth = Math.max(24, slot - 2 * BAND_INSET);
  const barWidth = Math.min(MAX_BAR_WIDTH, slot * BAR_WIDTH_RATIO);

  /** Show a month's breakdown, beside its column. A whole
   * month column is the target, easy to hit with a finger, and one tab
   * stop per month. */
  function showMonth(
    target: SVGElement,
    periodIndex: number,
    mode: Tooltip['mode'],
  ) {
    const containerRect = containerRef.current?.getBoundingClientRect();
    const svgRect = target.ownerSVGElement?.getBoundingClientRect();
    if (containerRect === undefined || svgRect === undefined) return;
    setTooltip({
      periodIndex,
      x: svgRect.left - containerRect.left + xFor(periodIndex),
      half: bandWidth / 2,
      y: svgRect.top - containerRect.top + MARGIN_TOP,
      mode,
    });
  }

  /** A month's cards with spend, biggest first, as the tooltip lists them. */
  function monthBreakdown(periodIndex: number) {
    return visibleSeries
      .map((series) => ({
        series,
        value: series.values[periodIndex],
        unpaid: series.unpaid[periodIndex],
        // No statement that month: unknown, listed last, never as ₹0.
        missing: series.missing[periodIndex],
      }))
      .filter((entry) => entry.value > 0 || entry.missing)
      .sort(
        (a, b) => Number(a.missing) - Number(b.missing) || b.value - a.value,
      );
  }

  const gridlines = Array.from({ length: GRIDLINE_COUNT + 1 }, (_, i) => {
    const value = (chartMax / GRIDLINE_COUNT) * i;
    return { value, y: yFor(value) };
  });
  const anyUnpaid = visibleSeries.some((s) => s.unpaid.some(Boolean));

  const hatchId = (series: TrendSeries) =>
    `${hatchPrefix}-${trends.series.indexOf(series)}`;

  /** A month's column: a pill per card with spend, biggest at the bottom,
   * so the size order reads the same way every month; colour says which
   * card. An unpaid one is hatched, its outline drawn inside its box so
   * paid and unpaid pills of one value match. */
  function monthBar(periodIndex: number) {
    const floors = visibleSeries.map((series) =>
      series.unpaid[periodIndex] ? MIN_HATCHED_PX : MIN_SEGMENT_PX,
    );
    // A month with any spend always leaves a mark, however small next to
    // the biggest month: at least one pill's floor tall.
    const total = monthTotals[periodIndex];
    const barHeight =
      total > 0 ? Math.max(chartBottom - yFor(total), Math.max(...floors)) : 0;
    const { heights, gap } = allocateSegmentHeights(
      visibleSeries.map((series) => series.values[periodIndex]),
      barHeight,
      floors,
      SEGMENT_GAP,
    );
    const stacked = visibleSeries
      .map((series, i) => ({
        series,
        value: series.values[periodIndex],
        unpaid: series.unpaid[periodIndex],
        height: heights[i],
      }))
      .filter((entry) => entry.height > 0)
      .sort((a, b) => b.value - a.value);
    const x = xFor(periodIndex) - barWidth / 2;
    let bottom = chartBottom;
    return (
      <g
        className="trends-bar"
        style={{ '--i': periodIndex } as CSSProperties}
        aria-hidden="true"
      >
        {stacked.map(({ series, unpaid, height }) => {
          const top = bottom - height;
          bottom = top - gap;
          const inset = unpaid ? HATCH_STROKE / 2 : 0;
          const h = Math.max(1, height - inset * 2);
          const w = barWidth - inset * 2;
          return (
            <rect
              key={series.cardId ?? 'other'}
              className={unpaid ? 'trends-segment unpaid' : 'trends-segment'}
              x={x + inset}
              y={top + inset}
              width={w}
              height={h}
              rx={Math.min(w, h) / 2}
              style={
                {
                  '--cc': colourOf(series),
                  ...(unpaid && { fill: `url(#${hatchId(series)})` }),
                } as CSSProperties
              }
            />
          );
        })}
      </g>
    );
  }

  return (
    <section
      className="panel trends-section"
      ref={containerRef}
      aria-labelledby="trends-heading"
    >
      <div className="panel-head">
        <h2 id="trends-heading">Spend trends</h2>
        <div className="seg" role="group" aria-label="Show as">
          <button
            aria-pressed={view === 'chart'}
            onClick={() => setView('chart')}
          >
            Chart
          </button>
          <button
            aria-pressed={view === 'table'}
            onClick={() => setView('table')}
          >
            Table
          </button>
        </div>
      </div>

      {view === 'chart' && (
        <>
          <ul className="trends-legend">
            {trends.series.length >= 2 &&
              trends.series.map((series) => (
                <LegendChip
                  key={series.cardId ?? 'other'}
                  series={series}
                  colorVar={colourOf(series)}
                  dimmed={
                    series.cardId !== null && excludedCardIds.has(series.cardId)
                  }
                  onToggle={
                    series.cardId === null
                      ? undefined
                      : () => toggleCard(series.cardId!)
                  }
                />
              ))}
            {anyUnpaid && (
              <li className="legend-key">
                <span className="legend-swatch hatch" aria-hidden="true" />
                Not paid yet
              </li>
            )}
          </ul>

          <div className="trends-chart-scroll" ref={measureRef}>
            <svg
              className="trends-chart"
              width={svgWidth}
              height={height}
              viewBox={`0 0 ${svgWidth} ${height}`}
              // A group, not an image: its months are focusable and
              // labelled, which an img role would hide.
              role="group"
              aria-label="Monthly spend by card, last 6 months"
            >
              <defs>
                {visibleSeries.map((series) => (
                  <pattern
                    key={series.cardId ?? 'other'}
                    id={hatchId(series)}
                    width={6}
                    height={6}
                    patternUnits="userSpaceOnUse"
                    patternTransform="rotate(45)"
                  >
                    <rect className="hatch-ground" width={6} height={6} />
                    <rect
                      className="hatch-stripe"
                      width={2.5}
                      height={6}
                      style={{ '--cc': colourOf(series) } as CSSProperties}
                    />
                  </pattern>
                ))}
              </defs>
              {gridlines.map(({ value, y }) => (
                <g key={value}>
                  <line
                    className="trends-grid"
                    x1={left}
                    x2={svgWidth - MARGIN_RIGHT}
                    y1={y}
                    y2={y}
                  />
                  <text
                    className="trends-tick"
                    x={left - 10}
                    y={y}
                    textAnchor="end"
                    dominantBaseline="middle"
                  >
                    {formatINRCompact(value)}
                  </text>
                </g>
              ))}

              {tooltip !== null && (
                <rect
                  className="trends-band"
                  x={xFor(tooltip.periodIndex) - bandWidth / 2}
                  y={MARGIN_TOP - 10}
                  width={bandWidth}
                  height={plotHeight + 10}
                  rx={20}
                  aria-hidden="true"
                />
              )}

              {trends.periods.map((period, periodIndex) => (
                <g key={period}>{monthBar(periodIndex)}</g>
              ))}

              {trends.periods.map((period, periodIndex) => {
                const x = xFor(periodIndex);
                const axis = periodAxisLabel(period);
                const monthTotal = monthTotals[periodIndex];
                const breakdown = monthBreakdown(periodIndex);
                const active = tooltip?.periodIndex === periodIndex;
                const unpaidMonth = visibleSeries.some(
                  (series) => series.unpaid[periodIndex],
                );
                const monthLabel = `${formatPeriodLabel(period)}: ${formatINR(monthTotal)}${breakdown
                  .map(
                    (e) =>
                      `; ${e.series.nickname} ${e.missing ? 'no statement' : formatINR(e.value)}${e.unpaid ? ', not paid yet' : ''}`,
                  )
                  .join('')}`;
                return (
                  <g key={period}>
                    <text
                      className={unpaidMonth ? 'trends-tick em' : 'trends-tick'}
                      x={x}
                      y={chartBottom + 22}
                      textAnchor="middle"
                    >
                      <tspan>{axis.month}</tspan>
                      {/* The year only where it changes, so six months fit
                          a phone without labels colliding. */}
                      {(periodIndex === 0 || axis.month === 'Jan') && (
                        <tspan x={x} dy={14}>
                          {axis.year}
                        </tspan>
                      )}
                    </text>
                    {/* The month's hit target: its whole column. Hover
                        follows the mouse; a tap or click pins it; Escape
                        closes it. */}
                    {(monthTotal > 0 || breakdown.length > 0) && (
                      <rect
                        className="trends-hit"
                        x={x - bandWidth / 2}
                        y={MARGIN_TOP - 10}
                        width={bandWidth}
                        height={height - MARGIN_TOP + 10}
                        rx={20}
                        fill="transparent"
                        tabIndex={0}
                        role="img"
                        aria-label={monthLabel}
                        onPointerEnter={(e) => {
                          cancelHoverClose();
                          // The mouse never takes over a pinned or
                          // keyboard-opened breakdown.
                          if (
                            e.pointerType === 'mouse' &&
                            (tooltip === null || tooltip.mode === 'hover')
                          )
                            showMonth(e.currentTarget, periodIndex, 'hover');
                        }}
                        onPointerLeave={(e) => {
                          if (e.pointerType === 'mouse') closeHoverSoon();
                        }}
                        onClick={(e) =>
                          active && tooltip?.mode === 'pin'
                            ? setTooltip(null)
                            : showMonth(e.currentTarget, periodIndex, 'pin')
                        }
                        onFocus={(e) =>
                          showMonth(e.currentTarget, periodIndex, 'focus')
                        }
                        onBlur={() => setTooltip(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (active && tooltip?.mode === 'pin')
                              setTooltip(null);
                            else showMonth(e.currentTarget, periodIndex, 'pin');
                          }
                        }}
                      />
                    )}
                  </g>
                );
              })}
            </svg>
          </div>

          {tooltip !== null && tooltip.periodIndex < trends.periods.length && (
            <div
              // The box never takes the pointer: it sits beside its month,
              // over the next ones, and a mouse moving on or a tap must
              // reach them. To read it up close, click the month to pin it.
              className="trends-tooltip"
              ref={tooltipRef}
              style={{ left: tooltip.x, top: tooltip.y }}
            >
              <div className="trends-tooltip-title">
                {formatPeriodLabel(trends.periods[tooltip.periodIndex])}
              </div>
              <ul>
                {monthBreakdown(tooltip.periodIndex).map((entry) => (
                  <li key={entry.series.cardId ?? 'other'}>
                    <span
                      className={
                        entry.unpaid ? 'legend-swatch hatch' : 'legend-swatch'
                      }
                      style={
                        { '--swatch': colourOf(entry.series) } as CSSProperties
                      }
                      aria-hidden="true"
                    />
                    <span>
                      {entry.series.nickname}
                      {entry.unpaid && (
                        <span className="muted">, not paid yet</span>
                      )}
                    </span>
                    {entry.missing ? (
                      <span className="muted amount">No statement</span>
                    ) : (
                      <strong className="amount">
                        {formatINR(entry.value)}
                      </strong>
                    )}
                  </li>
                ))}
              </ul>
              <div className="trends-tooltip-total">
                <span>Total</span>
                <strong className="amount">
                  {formatINR(monthTotals[tooltip.periodIndex])}
                </strong>
              </div>
            </div>
          )}
        </>
      )}

      {view === 'table' && <TrendsTable trends={trends} />}
    </section>
  );
}

/** A series' colour: its card's, or grey for the folded 'Other' one. */
function colourOf(series: TrendSeries): string {
  return series.colour === null
    ? 'var(--outline)'
    : cardColourVar({ colour: series.colour });
}

interface LegendChipProps {
  series: TrendSeries;
  colorVar: string;
  dimmed: boolean;
  onToggle: (() => void) | undefined;
}

function LegendChip({ series, colorVar, dimmed, onToggle }: LegendChipProps) {
  return (
    <li>
      <button
        type="button"
        className="legend-chip"
        onClick={onToggle}
        disabled={onToggle === undefined}
        // Pressed = shown on the chart; the name stays the card's.
        aria-pressed={onToggle === undefined ? undefined : !dimmed}
      >
        <span
          className="legend-swatch"
          style={{ '--swatch': colorVar } as CSSProperties}
          aria-hidden="true"
        />
        {series.nickname}
      </button>
    </li>
  );
}

/** The relief view: every number the chart draws, as a plain table, so
 * the light-mode palette's documented contrast WARN (see this file's
 * header comment) never gates a reader who can't tell two hues apart.
 * Always shows the full (untoggled) data — the legend's toggle is a
 * chart-only convenience, not a second filter to keep in sync with a
 * table that already shows everything. */
function TrendsTable({ trends }: { trends: MonthlyTrends }) {
  return (
    // Focusable, so a keyboard can scroll it when the cards don't fit.
    <div
      className="table-scroll"
      tabIndex={0}
      role="region"
      aria-label="Monthly spend by card, scrollable"
    >
      <table className="data-table" aria-label="Monthly spend by card">
        <thead>
          <tr>
            <th>Month</th>
            {trends.series.map((series) => (
              <th key={series.cardId ?? 'other'} className="num">
                {series.nickname}
              </th>
            ))}
            <th className="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {trends.periods.map((period, periodIndex) => (
            <tr key={period}>
              <td className="nowrap">{formatPeriodLabel(period)}</td>
              {trends.series.map((series) => (
                <td key={series.cardId ?? 'other'} className="num">
                  {series.missing[periodIndex] ? (
                    <span className="muted">No statement</span>
                  ) : (
                    formatINR(series.values[periodIndex])
                  )}
                </td>
              ))}
              <td className="num">
                {formatINR(trends.monthTotals[periodIndex])}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default TrendsChart;
