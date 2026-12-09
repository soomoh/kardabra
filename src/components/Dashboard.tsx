import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useDb, useReportError } from '../db/DbProvider';
import { useDataVersion } from '../context/DataVersionContext';
import {
  getAllCards,
  getAllStatements,
  getAllCycles,
  getAllTransactions,
  setCyclePaid,
  putCard,
  deleteCardCascade,
} from '../db/db';
import type { CardRecord, CycleRecord } from '../db/schema';
import { sortDashboardCards, type CardWithCycle } from '../lib/sortCards';
import { unpaidTotals } from '../lib/unpaidSummary';
import { actionableCycle, cycleNeedsPayment } from '../lib/cycles';
import { formatDateLabel, todayISO } from '../lib/dates';
import { cycleKey, monthlyTrends, type MonthlyTrends } from '../lib/trends';
import { statementsToCheckByCard } from '../lib/reconcile';
import { billsIn, billsInCopy, type BillsIn } from '../lib/billsIn';
import CardTile from './CardTile';
import SettledCardRow from './SettledCardRow';
import TrendsChart from './TrendsChart';
import { useDocumentTitle } from './useDocumentTitle';
import { FlagIcon, XIcon } from './icons';
import Money from './Money';
import { SCALLOP } from './scallop';
import { routeHash, type View } from '../lib/route';
import { DEMO_URL, IS_DEMO } from '../lib/sites';

interface DashboardProps {
  navigate: (view: View, options?: { replace?: boolean }) => void;
  /** Shown once on arrival, e.g. what an import just did. */
  notice?: string;
}

// A bar appears from the very first import — one month of data is still
// data. Requiring two points before showing anything would leave an
// empty gap where the chart belongs, which reads as a bug, not restraint.
const MIN_STATEMENTS_FOR_TRENDS = 1;

function Dashboard({ navigate, notice }: DashboardProps) {
  const db = useDb();
  const reportError = useReportError();
  const { version, bump } = useDataVersion();
  const [entries, setEntries] = useState<CardWithCycle[] | null>(null);
  const [trends, setTrends] = useState<MonthlyTrends | null>(null);
  const [statementCount, setStatementCount] = useState(0);
  const [toCheck, setToCheck] = useState<Map<string, number>>(new Map());
  // Computed with the day it was loaded on, so its words and numbers agree.
  const [bills, setBills] = useState<{ result: BillsIn; today: string } | null>(
    null,
  );
  useDocumentTitle('Dashboard');

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const [cards, statements, cycles, transactions] = await Promise.all([
        getAllCards(db),
        getAllStatements(db),
        getAllCycles(db),
        getAllTransactions(db),
      ]);
      if (cancelled) return;
      const loaded = cards.map((card) => ({
        card,
        cycle: actionableCycle(cycles.filter((c) => c.cardId === card.id)),
      }));
      // Only a card's actionable cycle can be unpaid; older ones were
      // rolled into it (lib/cycles.ts).
      const unpaidKeys = new Set(
        loaded.flatMap(({ card, cycle }) =>
          cycle !== null && cycleNeedsPayment(cycle)
            ? [cycleKey(card.id, cycle.period)]
            : [],
        ),
      );
      setEntries(loaded);
      setStatementCount(statements.length);
      setToCheck(statementsToCheckByCard(statements, transactions));
      setTrends(monthlyTrends(cards, cycles, unpaidKeys));
      const today = todayISO();
      setBills({ result: billsIn(cards, statements, cycles, today), today });
    })().catch(reportError);

    return () => {
      cancelled = true;
    };
  }, [db, version, reportError]);

  // Cards with a paid/unpaid write in flight: a double click must not
  // toggle twice (paid, then straight back to unpaid).
  const toggling = useRef(new Set<string>());
  // Paying moves a card between a tile and a settled row, unmounting the
  // focused button: once the reload renders, focus that card's new one.
  const focusCardAction = useRef<string | null>(null);
  useEffect(() => {
    const cardId = focusCardAction.current;
    if (cardId === null || entries === null) return;
    focusCardAction.current = null;
    // An undone ₹0 bill keeps no button: keep focus on the page, not <body>.
    const target =
      document.querySelector<HTMLElement>(
        `[data-card-action="${CSS.escape(cardId)}"]`,
      ) ?? document.querySelector<HTMLElement>('main');
    target?.focus();
  }, [entries]);

  async function handleTogglePaid(cardId: string, cycle: CycleRecord) {
    if (toggling.current.has(cardId)) return;
    toggling.current.add(cardId);
    try {
      await togglePaid(cardId, cycle);
    } finally {
      toggling.current.delete(cardId);
    }
  }

  async function togglePaid(cardId: string, cycle: CycleRecord) {
    // Toggle: an already-paid cycle un-pays (paidAt -> null); an unpaid
    // one is marked paid as of today.
    const nextPaidAt = cycle.paidAt === undefined ? todayISO() : null;
    await setCyclePaid(db, cardId, cycle.period, nextPaidAt);
    focusCardAction.current = cardId;
    bump();
  }

  async function handleRename(card: CardRecord, nickname: string) {
    await putCard(db, { ...card, nickname });
    bump();
  }

  const deleting = useRef(new Set<string>());
  async function handleDelete(cardId: string) {
    if (deleting.current.has(cardId)) return;
    deleting.current.add(cardId);
    try {
      await deleteCardCascade(db, cardId);
    } finally {
      deleting.current.delete(cardId);
    }
    // The focused Delete button goes with its tile; <main> keeps the place.
    focusCardAction.current = cardId;
    bump();
  }

  if (entries === null) {
    return <p role="status">Loading…</p>;
  }

  if (entries.length === 0) {
    // The demo fills itself with the sample card (DemoBar).
    if (IS_DEMO) return <p role="status">Loading the demo…</p>;
    return (
      <div className="page">
        <header className="page-field" data-tone="brand">
          <div className="field-body">
            <h1>No cards yet</h1>
            <p className="lede">
              Import your credit card statements to see what you owe, due dates,
              and insights. Everything stays on this device.
            </p>
            <div className="empty-actions">
              <button
                className="primary"
                onClick={() => navigate({ name: 'import' })}
              >
                Import statements
              </button>
              <a href={DEMO_URL}>See a demo first.</a>
            </div>
          </div>
        </header>
      </div>
    );
  }

  const sorted = sortDashboardCards(entries);
  // Settled cards (paid, or nothing owed) step back into a compact list;
  // a card returns to a full tile once a statement with a bill comes in.
  const tiles = sorted.filter(
    ({ cycle }) => cycle === null || cycleNeedsPayment(cycle),
  );
  const settled = sorted.flatMap(({ card, cycle }) =>
    cycle !== null && !cycleNeedsPayment(cycle) ? [{ card, cycle }] : [],
  );
  // Most urgent first, so the first card that needs paying holds the
  // page's one primary action.
  const primaryCardId = sorted.find(
    ({ cycle }) => cycle !== null && cycleNeedsPayment(cycle),
  )?.card.id;

  return (
    <div className="page">
      {notice !== undefined && (
        <div className="notice" role="status">
          <p>{notice}</p>
          <button
            className="icon-button"
            aria-label="Dismiss"
            onClick={() => {
              navigate({ name: 'dashboard' });
              // The button disappears; keep focus on the page, not <body>.
              document.querySelector<HTMLElement>('main')?.focus();
            }}
          >
            <XIcon />
          </button>
        </div>
      )}
      {bills !== null && (
        <Headline entries={entries} bills={bills.result} today={bills.today} />
      )}

      {tiles.length > 0 && (
        <ul className="card-grid" aria-label="Cards to pay">
          {tiles.map(({ card, cycle }, index) => (
            <li key={card.id} style={{ '--i': index } as CSSProperties}>
              <CardTile
                card={card}
                cycle={cycle}
                statementsToCheck={toCheck.get(card.id) ?? 0}
                primary={card.id === primaryCardId}
                onTogglePaid={() => {
                  if (cycle !== null)
                    void handleTogglePaid(card.id, cycle).catch(reportError);
                }}
                onRename={(nickname) =>
                  void handleRename(card, nickname).catch(reportError)
                }
                onDelete={() => void handleDelete(card.id).catch(reportError)}
              />
            </li>
          ))}
        </ul>
      )}

      {settled.length > 0 && (
        <section className="panel settled" aria-labelledby="settled-heading">
          <h2 id="settled-heading">Nothing to pay</h2>
          <ul className="settled-list">
            {settled.map(({ card, cycle }) => (
              <SettledCardRow
                key={card.id}
                card={card}
                cycle={cycle}
                statementsToCheck={toCheck.get(card.id) ?? 0}
                onTogglePaid={() =>
                  void handleTogglePaid(card.id, cycle).catch(reportError)
                }
              />
            ))}
          </ul>
        </section>
      )}

      {statementCount >= MIN_STATEMENTS_FOR_TRENDS && trends !== null && (
        <TrendsChart trends={trends} />
      )}
    </div>
  );
}

const listFormat = new Intl.ListFormat('en-US', { type: 'conjunction' });

/** What you owe across all cards, and by when: the dashboard's headline,
 * in the page's colour field. Overdue turns the field red. */
function Headline({
  entries,
  bills,
  today,
}: {
  entries: CardWithCycle[];
  bills: BillsIn;
  today: string;
}) {
  const { count, total } = unpaidTotals(entries);
  const copy = billsInCopy(bills, today);
  // Cards whose bill is a spend figure because the statement printed no
  // total: the headline says so by name, not with a vague "about".
  const estimated = entries.flatMap(({ card, cycle }) =>
    cycle !== null && cycleNeedsPayment(cycle) && cycle.totalDue === undefined
      ? [`${card.nickname}’s`]
      : [],
  );
  // One line, with the tiles' separator between the two facts.
  const factItems = [
    copy.payment !== null && (
      <li key="payment">
        {copy.payment.prefix}{' '}
        <strong>{formatDateLabel(copy.payment.dateISO, today)}</strong>
      </li>
    ),
    copy.count !== null && <li key="count">{copy.count}</li>,
  ].filter(Boolean);
  const facts = factItems.length > 0 && (
    <ul className="hero-facts">
      {factItems.flatMap((item, index) =>
        index === 0
          ? [item]
          : [
              <li key={`sep${index}`} className="sep" aria-hidden="true" />,
              item,
            ],
      )}
    </ul>
  );
  const notes = copy.nudges.length > 0 && (
    <ul className="hero-notes">
      {copy.nudges.map((nudge, index) => (
        // Nudges can repeat (two cards may share a nickname); order is stable.
        <li key={index}>
          {nudge.text}
          {nudge.importCard !== undefined && (
            <>
              {' '}
              <a
                className="hero-link"
                href={routeHash({ name: 'import' })}
                // Visible words first, so voice control can say them.
                aria-label={`Import it, ${nudge.importCard}’s statement`}
              >
                Import it
              </a>
            </>
          )}
        </li>
      ))}
    </ul>
  );
  if (count === 0) {
    return (
      <header className="page-field" data-tone="brand">
        <div className="field-body">
          <h1 className="hero-title">All caught up!</h1>
          {facts || <p className="lede">No unpaid bills on any card.</p>}
          {notes}
        </div>
      </header>
    );
  }
  const days = copy.payment?.daysUntil;
  return (
    <header
      className="page-field"
      data-tone={copy.payment?.overdue ? 'late' : 'brand'}
    >
      <div className="field-body">
        {/* The label is part of the heading, so heading navigation reads
            "To pay ₹9,500.00", not a bare amount. */}
        <h1 className="hero-heading">
          <span className="hero-label">To pay</span>
          {total === null ? (
            <span className="hero-amount">{count} unpaid</span>
          ) : (
            <Money amount={total} className="hero-amount" />
          )}
        </h1>
        {days !== undefined && days >= 0 && <DueBadge days={days} />}
        {facts}
        {estimated.length > 0 && (
          <p className="estimate-flag">
            <FlagIcon />
            {estimated.length === 1
              ? `Estimated: ${estimated[0]} total wasn’t found on its statement`
              : `Estimated: ${listFormat.format(estimated)} totals weren’t found on their statements`}
          </p>
        )}
        {notes}
      </div>
    </header>
  );
}

/** Days till the next payment, in the field's scalloped badge. */
function DueBadge({ days }: { days: number }) {
  return (
    <p className="due-badge">
      <svg viewBox="-2 -2 204 204" aria-hidden="true">
        <path d={SCALLOP} />
      </svg>
      <span>
        {days === 0 ? (
          <>
            <b className="word">Today</b>next payment due
          </>
        ) : (
          <>
            <b>{days}</b>
            {days === 1 ? 'day' : 'days'} till next payment due
          </>
        )}
      </span>
    </p>
  );
}

export default Dashboard;
