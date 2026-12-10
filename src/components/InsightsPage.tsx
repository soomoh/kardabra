import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useDb, useReportError } from '../db/DbProvider';
import { useDataVersion } from '../context/DataVersionContext';
import { getStoredData, saveMerchantNames } from '../db/db';
import type { StoredData } from '../db/schema';
import {
  buildInsights,
  HIGH_UTILISATION,
  RANGE_CHOICES,
  type CostKind,
  type Insights,
  type LabelledTxn,
  type MerchantTotal,
  type RangeChoice,
} from '../lib/insights';
import { formatINR } from '../lib/money';
import { formatDateLabel, formatPeriodLabel, nextPeriod } from '../lib/dates';
import { plural } from '../lib/plural';
import { routeHash, type View } from '../lib/route';
import { useDocumentTitle } from './useDocumentTitle';
import { BackIcon, PencilIcon } from './icons';
import Money from './Money';
import CardSwatch from './CardSwatch';
import { CardShare, CreditRing } from './InsightsMarks';
import { cardColourVar } from '../lib/cardColour';
import { useReturnFocus } from './useReturnFocus';

interface InsightsPageProps {
  /** Undefined: every card together. */
  cardId?: string;
  navigate: (view: View) => void;
}

const RANGE_LABELS: Record<RangeChoice, string> = {
  '3': 'Last 3 months',
  '12': 'Last 12 months',
  all: 'All',
};

/** Where the money went, what recurs and what the card costs, for one card
 * or all of them, over the last few bills. Everything is derived on the
 * spot from stored statements (lib/insights.ts); nothing here is saved. */
function InsightsPage({ cardId, navigate }: InsightsPageProps) {
  const db = useDb();
  const reportError = useReportError();
  const { version, bump } = useDataVersion();
  const [data, setData] = useState<StoredData | null>(null);
  const [range, setRange] = useState<RangeChoice>('12');
  useDocumentTitle('Insights');
  // After a rename the row re-renders under a new name, or splits: once the
  // new data is on screen, open and focus the row that holds a changed
  // group (or a heading when none made the top list), and say what
  // happened, since the change may be out of sight.
  const pendingFocus = useRef<{
    groups: string[];
    message: string;
    stale: StoredData;
  } | null>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const onRenamed = (groups: string[], message: string) => {
    if (data !== null) pendingFocus.current = { groups, message, stale: data };
    bump();
  };
  useEffect(() => {
    const pending = pendingFocus.current;
    if (pending === null || data === pending.stale) return;
    pendingFocus.current = null;
    const row = [
      ...document.querySelectorAll<HTMLDetailsElement>('details[data-groups]'),
    ].find((el) =>
      el.dataset.groups!.split(' ').some((g) => pending.groups.includes(g)),
    );
    if (row) {
      row.open = true;
      row.querySelector('summary')?.focus();
    } else {
      (
        document.getElementById('merchants-heading') ??
        document.getElementById('spend-heading')
      )?.focus();
    }
    if (status.current !== null) {
      status.current.textContent = row
        ? pending.message
        : `${pending.message} It isn’t among the top merchants for these months.`;
    }
  }, [data]);

  useEffect(() => {
    let cancelled = false;
    getStoredData(db).then(
      (loaded) => {
        if (!cancelled) setData(loaded);
      },
      (error) => {
        // Nothing will arrive to focus; don't let a later load do it.
        pendingFocus.current = null;
        reportError(error);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [db, version, reportError]);

  const insights = useMemo(
    () => (data === null ? null : buildInsights(data, range, cardId)),
    [data, range, cardId],
  );

  if (data === null) return <p role="status">Loading…</p>;

  if (data.cards.length === 0) {
    return (
      <div className="page">
        <header className="page-field" data-tone="accent">
          <div className="field-body">
            <h1>Insights</h1>
            <p className="lede">
              Import your statements to see where your money goes, what repeats
              every month, and what your cards cost you.
            </p>
            <div className="empty-actions">
              <button
                className="primary"
                onClick={() => navigate({ name: 'import' })}
              >
                Import statements
              </button>
            </div>
          </div>
        </header>
      </div>
    );
  }

  const cards = [...data.cards].sort((a, b) =>
    a.nickname.localeCompare(b.nickname),
  );
  const card =
    cardId === undefined ? undefined : cards.find((c) => c.id === cardId);
  const cardName = (id: string) =>
    cards.find((c) => c.id === id)?.nickname ?? 'Removed card';
  const colourOf = (id: string) =>
    cardColourVar(cards.find((c) => c.id === id) ?? {});
  const cardLabel = (id: string) => (
    <span className="cardname">
      <CardSwatch card={cards.find((c) => c.id === id) ?? {}} />
      {cardName(id)}
    </span>
  );
  const showCard = cardId === undefined && cards.length > 1;

  const controls = (
    <div className="insights-controls">
      <div className="field-select">
        <label htmlFor="insights-card">Card</label>
        <select
          id="insights-card"
          value={card?.id ?? ''}
          onChange={(event) =>
            navigate({
              name: 'insights',
              cardId:
                event.target.value === '' ? undefined : event.target.value,
            })
          }
        >
          <option value="">All cards</option>
          {cards.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nickname}
            </option>
          ))}
        </select>
      </div>
      <fieldset className="segmented">
        <legend className="visually-hidden">Months</legend>
        <div className="segmented-options">
          {RANGE_CHOICES.map((choice) => (
            <label key={choice}>
              <input
                type="radio"
                className="visually-hidden"
                name="insights-range"
                value={choice}
                checked={range === choice}
                onChange={() => setRange(choice)}
              />
              {RANGE_LABELS[choice]}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );

  if (cardId !== undefined && card === undefined) {
    return (
      <div className="page insights-page">
        <header className="page-field" data-tone="accent">
          <div className="field-body">
            <h1>Insights</h1>
            <p className="lede">
              This card isn’t on this device any more.{' '}
              <a href={routeHash({ name: 'insights' })}>See all cards</a>
            </p>
          </div>
        </header>
      </div>
    );
  }

  return (
    <div className="page insights-page">
      <header className="page-field" data-tone="accent">
        <div className="field-body">
          {card !== undefined && (
            <a
              className="back-link"
              href={routeHash({ name: 'card', cardId: card.id })}
            >
              <BackIcon /> Back to {card.nickname}
            </a>
          )}
          <h1>Insights</h1>
          {controls}
          {/* Mounted whatever is shown, so a change is always announced. */}
          <p className="lede insights-range" aria-live="polite">
            {insights === null ? '' : rangeLine(insights)}
          </p>
        </div>
      </header>
      <p ref={status} role="status" className="visually-hidden" />
      {insights === null ? (
        <p className="panel muted">No statements for this card yet.</p>
      ) : (
        <InsightSections
          insights={insights}
          cardName={showCard ? cardName : null}
          cardLabel={showCard ? cardLabel : null}
          colourOf={colourOf}
          singleCard={card !== undefined || cards.length === 1}
          onRenamed={onRenamed}
        />
      )}
    </div>
  );
}

function rangeLine(insights: Insights): string {
  const { from, to } = insights.range;
  const months =
    from === to
      ? formatPeriodLabel(to)
      : `${formatPeriodLabel(from)} to ${formatPeriodLabel(to)}`;
  return `${months}, from ${plural(insights.statementCount, 'statement')}.`;
}

function InsightSections({
  insights,
  cardName,
  cardLabel,
  colourOf,
  singleCard,
  onRenamed,
}: {
  insights: Insights;
  /** Names a card in each row, when the page shows several. */
  cardName: ((id: string) => string) | null;
  /** The same, with the card's colour beside its name. */
  cardLabel: ((id: string) => ReactNode) | null;
  colourOf: (id: string) => string;
  singleCard: boolean;
  onRenamed: (groups: string[], message: string) => void;
}) {
  const {
    whereItWent: where,
    subscriptions,
    costs,
    credit,
    duplicates,
  } = insights;
  const costTotal = costs.charges;
  const noCharges = COST_ROWS.every(
    ([kind]) => kind === 'cashback' || costs.lines[kind].length === 0,
  );
  // Rows with lines first (they open), empty ones after, each in table order.
  const costRows = [
    ...COST_ROWS.filter(([kind]) => costs.lines[kind].length > 0),
    ...COST_ROWS.filter(([kind]) => costs.lines[kind].length === 0),
  ];
  const monthly = subscriptions.filter((s) => s.cadence === 'monthly');

  return (
    <>
      <section className="panel" aria-labelledby="spend-heading">
        <h2 id="spend-heading" tabIndex={-1}>
          Spend breakdown
        </h2>
        {where.largest.length === 0 ? (
          <p className="muted">No purchases in these months.</p>
        ) : (
          <>
            <p className="big-figure">
              <Money amount={Math.max(0, where.total)} className="fig-amt" />{' '}
              <span>spent, after refunds.</span>
            </p>
            {cardLabel !== null && where.byCard.length > 1 && (
              <CardSplit
                byCard={where.byCard}
                cardLabel={cardLabel}
                colourOf={colourOf}
              />
            )}
          </>
        )}
      </section>

      {where.merchants.length > 0 && (
        <MerchantsPanel
          merchants={where.merchants}
          cardName={cardName}
          onRenamed={onRenamed}
        />
      )}

      <div className="two">
        {where.largest.length > 0 && (
          <section className="panel" aria-labelledby="largest-heading">
            <h2 id="largest-heading">Largest purchases</h2>
            <ul className="rows" aria-labelledby="largest-heading">
              {where.largest.map((t) => (
                <li key={t.id}>
                  <span className="row-main">
                    <span className="row-title">{t.merchant}</span>
                    <span className="row-meta">
                      {formatDateLabel(t.dateISO)}
                      {cardName && (
                        <span className="inline-card">
                          , {cardName(t.cardId)}
                        </span>
                      )}
                    </span>
                  </span>
                  {cardLabel?.(t.cardId)}
                  <Money amount={-t.amount} className="row-amt" />
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="panel" aria-labelledby="subscriptions-heading">
          <h2 id="subscriptions-heading">Subscriptions</h2>
          {subscriptions.length === 0 ? (
            <p className="muted">
              No repeating charges found. A monthly charge shows here once it
              appears three months in a row; a yearly one, on its second year.
            </p>
          ) : (
            <>
              {monthly.length > 0 && (
                <p className="insights-lead">
                  About{' '}
                  <span className="amount">
                    {formatINR(insights.committed)}
                  </span>{' '}
                  a month goes to{' '}
                  {plural(monthly.length, 'monthly subscription')}.
                </p>
              )}
              <ul className="rows" aria-labelledby="subscriptions-heading">
                {subscriptions.map((s) => (
                  <li key={`${s.cardId}|${s.merchant}`}>
                    <span className="row-main">
                      <span className="row-title">{s.merchant}</span>
                      <span className="row-meta">
                        {s.cadence === 'monthly'
                          ? `Monthly since ${formatPeriodLabel(s.since)}`
                          : `Yearly, next around ${formatPeriodLabel(
                              addYear(s.lastPeriod),
                            )}`}
                        {cardName && (
                          <span className="inline-card">
                            , {cardName(s.cardId)}
                          </span>
                        )}
                      </span>
                      {s.previousAmount !== undefined && (
                        <span className="price-rise">
                          Up from {formatINR(s.previousAmount)}
                        </span>
                      )}
                    </span>
                    {cardLabel?.(s.cardId)}
                    <Money amount={s.amount} className="row-amt" />
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </div>

      <div className="two">
        <section className="panel" aria-labelledby="credit-heading">
          <h2 id="credit-heading">Credit used</h2>
          {credit.length === 0 ? (
            <p className="muted">
              The newest statements here don’t show both a total due and a
              credit limit.
            </p>
          ) : (
            <>
              <ul className="rings">
                {credit.map((c) => (
                  <li key={c.cardId}>
                    <CreditRing ratio={c.ratio} colour={colourOf(c.cardId)} />
                    <span
                      className="credit-pct"
                      data-high={high(c.ratio) || undefined}
                    >
                      {Math.round(c.ratio * 100)}%
                    </span>
                    {cardName && (
                      <span className="credit-card">{cardName(c.cardId)}</span>
                    )}
                    <span className="credit-detail muted">
                      {formatINR(Math.max(0, c.totalDue))} of{' '}
                      {formatINR(c.creditLimit)} limit
                    </span>
                  </li>
                ))}
              </ul>
              <p className="section-note muted">
                Based on the latest imported statement
                {credit.length > 1 ? ' of each card' : ''}.
                {credit.some((c) => high(c.ratio)) &&
                  ` Lenders often read more than ${Math.round(
                    HIGH_UTILISATION * 100,
                  )}% of a limit in use as stretched credit, which can weigh on a credit score.`}
              </p>
            </>
          )}
        </section>

        <section className="panel" aria-labelledby="costs-heading">
          <h2 id="costs-heading">
            What {singleCard ? 'it costs' : 'your cards cost'}
          </h2>
          <p className="insights-lead">
            {costTotal > 0 && (
              <>
                <span className="amount">{formatINR(costTotal)}</span> in card
                charges, after waivers.
              </>
            )}
            {noCharges && 'No card charges in these months.'}
            {!noCharges &&
              costTotal <= 0 &&
              'More came back in waivers and reversals than was charged in these months.'}
          </p>
          <div className="cost-list">
            {costRows.map(([kind, label]) => (
              <CostRow
                key={kind}
                label={label}
                value={costs.amounts[kind]}
                lines={costs.lines[kind]}
                cardName={cardName}
              />
            ))}
          </div>
        </section>
      </div>

      {duplicates.length > 0 && (
        <section className="panel" aria-labelledby="duplicates-heading">
          <h2 id="duplicates-heading">Possible duplicates</h2>
          <p className="insights-lead">
            Charged more than once on the same day, for the same amount.
          </p>
          <div className="table-scroll">
            <table className="data-table" aria-label="Possible duplicates">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Merchant</th>
                  {cardName && <th scope="col">Card</th>}
                  <th scope="col" className="num">
                    Times
                  </th>
                  <th scope="col" className="num">
                    Each
                  </th>
                </tr>
              </thead>
              <tbody>
                {duplicates.map((d) => (
                  <tr
                    key={`${d.cardId}|${d.merchant}|${d.dateISO}|${d.amount}`}
                  >
                    <td>{formatDateLabel(d.dateISO)}</td>
                    <td>{d.merchant}</td>
                    {cardName && <td>{cardName(d.cardId)}</td>}
                    <td className="num">{d.count}</td>
                    <td className="num amount">{formatINR(d.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

/** Each card's share of the spend: one pill bar, then a row per card. */
function CardSplit({
  byCard,
  cardLabel,
  colourOf,
}: {
  byCard: { cardId: string; net: number }[];
  cardLabel: (id: string) => ReactNode;
  colourOf: (id: string) => string;
}) {
  const total = byCard.reduce((sum, c) => sum + c.net, 0);
  return (
    <>
      <div className="segbar" aria-hidden="true">
        {byCard.map((c) => (
          <CardShare key={c.cardId} colour={colourOf(c.cardId)} grow={c.net} />
        ))}
      </div>
      <ul className="shares">
        {byCard.map((c) => (
          <li key={c.cardId}>
            {cardLabel(c.cardId)}
            <Money amount={c.net} className="row-amt" />
            <span className="pct">{Math.round((c.net / total) * 100)}%</span>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Every row's line list shows its waivers and reversals, so labels don't
 * need to say "after waivers". */
const COST_ROWS: [CostKind, string][] = [
  ['annualFee', 'Annual fee'],
  ['otherFees', 'Other fees'],
  ['gst', 'GST'],
  ['interest', 'Interest'],
  ['forexMarkup', 'Foreign currency markup'],
  ['cashback', 'Cashback earned'],
];

/** One cost figure; when lines are behind it, it opens to list them, so a
 * fee can be traced to the line that charged it. */
function CostRow({
  label,
  value,
  lines,
  cardName,
}: {
  label: string;
  /** Positive = cost; negative = money back (waivers, cashback). */
  value: number;
  lines: LabelledTxn[];
  cardName: ((id: string) => string) | null;
}) {
  const figure = <CostAmount value={value} />;
  if (lines.length === 0) {
    return (
      <div className="cost-row">
        <span>{label}</span>
        {figure}
      </div>
    );
  }
  return (
    <LinesRow
      label={label}
      count={plural(lines.length, 'line')}
      figure={figure}
      lines={lines}
      cardName={cardName}
    />
  );
}

/** A figure that opens to the statement lines behind it, as printed, so a
 * total can be checked line by line (a fee to the line that charged it, a
 * merchant's total to its purchases and refunds). Money out shows plain,
 * money back with a + in green. */
function LinesRow({
  label,
  count,
  figure,
  lines,
  cardName,
  bar,
  after,
  groups,
}: {
  label: string;
  count: string;
  figure: ReactNode;
  lines: LabelledTxn[];
  cardName: ((id: string) => string) | null;
  /** A full-width line under the row (a share bar). */
  bar?: ReactNode;
  /** Shown under the lines once opened (a merchant's rename controls). */
  after?: ReactNode;
  /** The bank groups in the row, for finding it again after a rename. */
  groups?: string;
}) {
  return (
    <details className="cost-row" data-groups={groups}>
      <summary>
        <span>
          {label} <span className="muted cost-count">({count})</span>
        </span>
        {figure}
        {bar}
      </summary>
      <div className="table-scroll">
        <table className="data-table" aria-label={`${label}: lines`}>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">On the statement</th>
              {cardName && <th scope="col">Card</th>}
              <th scope="col" className="num">
                Amount
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((t) => (
              <tr key={t.id}>
                <td>{formatDateLabel(t.dateISO)}</td>
                <td>{t.payee}</td>
                {cardName && <td>{cardName(t.cardId)}</td>}
                <td className="num">
                  <CostAmount value={-t.amount} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {after}
    </details>
  );
}

/** Longest name the rename field takes: room for any real merchant name,
 * far inside what a backup restores (payload.ts MAX_TEXT). */
const MAX_MERCHANT_NAME = 100;

/** Top merchants, and one "Rename merchants" for the whole list (user,
 * 2026-12-10: editing buried in each row was hard to find). Pressing it
 * turns every row into a name field; Save writes the list in one go. */
function MerchantsPanel({
  merchants,
  cardName,
  onRenamed,
}: {
  merchants: MerchantTotal[];
  cardName: ((id: string) => string) | null;
  /** After a write: these groups changed (to find their row again), and
   * what to tell the user. */
  onRenamed: (groups: string[], message: string) => void;
}) {
  const db = useDb();
  const reportError = useReportError();
  // Merchant key → the name being typed; null when not editing.
  const [drafts, setDrafts] = useState<Map<string, string> | null>(null);
  // Bank groups to give back the bank's name on Save.
  const [restoring, setRestoring] = useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const editButton = useReturnFocus<HTMLButtonElement>(drafts !== null);
  const hintId = useId();

  function startEditing() {
    setDrafts(new Map(merchants.map((m) => [m.key, m.merchant])));
    setRestoring(new Set());
  }

  async function save() {
    if (drafts === null || saving) return;
    const renames: { keys: string[]; name: string }[] = [];
    const cleared: string[] = [];
    const changed: string[] = [];
    const restoredNames: string[] = [];
    for (const m of merchants) {
      const back = m.groups.filter((g) => restoring.has(g.key));
      for (const g of back) {
        cleared.push(g.key, ...g.members);
        restoredNames.push(g.bankName);
      }
      const name = (drafts.get(m.key) ?? '').trim();
      // A blank field keeps the name it had.
      const renamed = name !== '' && name !== m.merchant;
      const keys = m.groups
        .filter((g) => !restoring.has(g.key))
        .map((g) => g.key);
      if (renamed && keys.length > 0) renames.push({ keys, name });
      // A rename lands on the merchant's row; a group given its bank name
      // back lands on its own row, which is where focus should follow.
      if (renamed) changed.push(...keys);
      changed.push(...back.map((g) => g.key));
    }
    if (changed.length === 0) {
      setDrafts(null);
      return;
    }
    setSaving(true);
    try {
      await saveMerchantNames(db, renames, cleared);
    } finally {
      setSaving(false);
    }
    setDrafts(null);
    // One change is named; several are summed up.
    const message =
      renames.length === 1 && restoredNames.length === 0
        ? `Renamed to ${renames[0].name}.`
        : renames.length === 0 && restoredNames.length === 1
          ? `${restoredNames[0]} has the bank’s name again.`
          : 'Merchant names saved.';
    onRenamed(changed, message);
  }

  return (
    <section className="panel" aria-labelledby="merchants-heading">
      <div className="panel-head">
        <h2 id="merchants-heading" tabIndex={-1}>
          Top merchants
        </h2>
        {drafts === null && (
          <button ref={editButton} type="button" onClick={startEditing}>
            <PencilIcon /> Rename merchants
          </button>
        )}
      </div>
      {drafts === null ? (
        <div
          className="cost-list"
          role="group"
          aria-labelledby="merchants-heading"
        >
          {merchants.map((m) => (
            <MerchantRow
              key={m.key}
              merchant={m}
              share={m.net / merchants[0].net}
              cardName={cardName}
            />
          ))}
        </div>
      ) : (
        <form
          className="rename-list"
          onSubmit={(event) => {
            event.preventDefault();
            void save().catch(reportError);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setDrafts(null);
          }}
        >
          <p id={hintId} className="field-hint">
            Give two merchants the same name to count them as one.
          </p>
          <ul>
            {merchants.map((m, index) => (
              <li key={m.key}>
                <input
                  type="text"
                  value={drafts.get(m.key) ?? ''}
                  maxLength={MAX_MERCHANT_NAME}
                  onChange={(e) =>
                    setDrafts(new Map(drafts).set(m.key, e.target.value))
                  }
                  aria-label={`Name for ${m.merchant}`}
                  aria-describedby={hintId}
                  autoFocus={index === 0}
                />
                {m.groups
                  .filter((g) => g.renamed)
                  .map((g) => (
                    <label key={g.key} className="restore-name">
                      <input
                        type="checkbox"
                        checked={restoring.has(g.key)}
                        onChange={(e) => {
                          const next = new Set(restoring);
                          if (e.target.checked) next.add(g.key);
                          else next.delete(g.key);
                          setRestoring(next);
                        }}
                      />
                      <span>
                        Use the bank’s name,{' '}
                        <span className="bank-name">{g.bankName}</span>
                      </span>
                    </label>
                  ))}
              </li>
            ))}
          </ul>
          <div className="dialog-actions">
            <button type="button" onClick={() => setDrafts(null)}>
              Cancel
            </button>
            <button type="submit" className="primary" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/** A top merchant: opens to its lines; names it took from a rename are
 * listed under them, so a merge can be told apart. */
function MerchantRow({
  merchant: m,
  share,
  cardName,
}: {
  merchant: MerchantTotal;
  /** Of the top merchant's amount, for the bar. */
  share: number;
  cardName: ((id: string) => string) | null;
}) {
  const renamed = m.groups.filter((g) => g.renamed);
  return (
    <LinesRow
      label={m.merchant}
      count={merchantCount(m.purchases, m.lines.length - m.purchases)}
      figure={<span className="amount">{formatINR(m.net)}</span>}
      lines={m.lines}
      cardName={cardName}
      groups={m.groups.map((g) => g.key).join(' ')}
      bar={
        <span className="share-bar" aria-hidden="true">
          <span style={{ width: `${Math.max(1, share * 100)}%` }} />
        </span>
      }
      after={
        renamed.length > 0 && (
          <ul className="merchant-renames">
            {renamed.map((g) => (
              <li key={g.key}>
                Renamed from <span className="bank-name">{g.bankName}</span>
              </li>
            ))}
          </ul>
        )
      }
    />
  );
}

/** "3 purchases", or "3 purchases, 1 refund" when refunds are among the
 * lines, so the count matches the list it opens to. */
function merchantCount(purchases: number, refunds: number): string {
  const count = plural(purchases, 'purchase');
  return refunds > 0 ? `${count}, ${plural(refunds, 'refund')}` : count;
}

/** Judged on the shown percentage, so "30%" never gets the "more than
 * 30%" note. */
function high(ratio: number): boolean {
  return Math.round(ratio * 100) > HIGH_UTILISATION * 100;
}

/** A cost: a charge plain, money back (a waiver, cashback) with a + and in
 * green, as on the statement pages. */
function CostAmount({ value }: { value: number }) {
  if (value < 0)
    return <span className="amount money-in">+{formatINR(-value)}</span>;
  return <span className="amount">{formatINR(value)}</span>;
}

function addYear(period: string): string {
  let p = period;
  for (let i = 0; i < 12; i++) p = nextPeriod(p);
  return p;
}

export default InsightsPage;
