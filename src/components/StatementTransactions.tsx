import { useEffect, useRef, useState } from 'react';
import { useReportError } from '../db/DbProvider';
import TotalsWarning from './TotalsWarning';
import { useReturnFocus } from './useReturnFocus';
import type {
  CycleRecord,
  StatementRecord,
  TransactionRecord,
} from '../db/schema';
import { detectPayment, type PaymentMark } from '../lib/spend';
import { formatPeriodLabel } from '../lib/dates';
import { nameMerchants, type MerchantRename } from '../lib/merchantGroups';
import { transactionKind, type TransactionKind } from '../lib/kind';
import {
  byDay,
  FILTER_KINDS,
  FILTER_LABELS,
  statementFigures,
  type Filter,
} from '../lib/ledger';
import Money from './Money';

/** "Which rows are checked" exists only while selecting. `checked` holds
 * positions in this statement's sorted transaction list. */
type FixMode = { mode: 'view' } | { mode: 'selecting'; checked: Set<number> };

interface StatementTransactionsProps {
  statement: StatementRecord;
  /** This statement's transactions, oldest first. */
  transactions: TransactionRecord[];
  /** The user's merchant renames, so rows carry the same names as Insights. */
  merchantNames: readonly MerchantRename[];
  cycle: CycleRecord | undefined;
  priorExpectedDue: number | null;
  /** Save the user's payment rows; undefined returns to auto-detection. */
  onSetPaymentOverride: (marks: PaymentMark[] | undefined) => Promise<void>;
}

/**
 * One statement's transactions, with the identified bill payment labelled
 * and, when Kardabra guessed it or the user chose it, the "Choose bill
 * payment" flow. A payment the statement labels itself needs no checking. The parent keys this by statement, so
 * switching statements always drops a half-made selection rather than
 * applying it to the wrong one.
 */
function StatementTransactions({
  statement,
  transactions,
  merchantNames,
  cycle,
  priorExpectedDue,
  onSetPaymentOverride,
}: StatementTransactionsProps) {
  const reportError = useReportError();
  const [fixMode, setFixMode] = useState<FixMode>({ mode: 'view' });
  const [filter, setFilter] = useState<Filter>('all');

  // The payment SET (lib/spend.ts) — possibly several rows, possibly none.
  // It drives both the "· bill payment" labels and the Fix flow's
  // pre-checked boxes, so the two always agree.
  const { indices: paymentIndices, source } = detectPayment(transactions, {
    priorExpectedDue,
    override: cycle?.paymentOverride,
  });
  const guessed = source === 'amount' || source === 'largest';
  const chosen = cycle?.paymentOverride;
  // Says exactly what the user's pick amounts to now: a re-import can
  // drop rows it named (matchOverride skips those).
  const chosenText =
    chosen === undefined
      ? null
      : chosen.length === 0
        ? 'You said this statement has no bill payment.'
        : paymentIndices.length < chosen.length
          ? 'Some transactions you chose aren’t on this statement any more. Choose again, or reset to automatic.'
          : 'You chose the bill payment for this statement.';

  function toggleChecked(index: number) {
    setFixMode((current) => {
      if (current.mode !== 'selecting') return current;
      const next = new Set(current.checked);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return { mode: 'selecting', checked: next };
    });
  }

  async function saveOverride() {
    if (fixMode.mode !== 'selecting') return;
    // By value, not index: a re-import recreates these rows (PaymentMark).
    await onSetPaymentOverride(
      [...fixMode.checked].map((index) => ({
        amount: transactions[index].amount,
        payee: transactions[index].payee,
      })),
    );
    setFixMode({ mode: 'view' });
  }

  async function resetOverride() {
    await onSetPaymentOverride(undefined);
    focusNext.current = 'after-reset';
    setFixMode({ mode: 'view' });
  }

  const selecting = fixMode.mode === 'selecting';
  // Save and Cancel go away with the selection; focus returns here.
  const chooseButton = useReturnFocus<HTMLButtonElement>(selecting);
  const section = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // Focus moves once the next state has rendered: into the list when
  // choosing starts; after a reset, to Choose if Kardabra still guessed,
  // else (the note is gone) to the heading.
  const focusNext = useRef<'first-check' | 'after-reset' | null>(null);
  useEffect(() => {
    if (focusNext.current === 'first-check') {
      section.current
        ?.querySelector<HTMLInputElement>('input[type="checkbox"]')
        ?.focus();
    } else if (focusNext.current === 'after-reset') {
      (chooseButton.current ?? heading.current)?.focus();
    }
    focusNext.current = null;
  }, [fixMode, source, chooseButton]);
  const named = nameMerchants(
    transactions.map((txn) => txn.payee),
    merchantNames,
  );
  const rows = transactions.map((txn, index) => ({
    txn,
    index,
    merchant: named[index].merchant,
    kind: transactionKind(
      txn.payee,
      txn.amount,
      paymentIndices.includes(index),
    ),
  }));
  const figures = statementFigures(rows);
  const shown =
    filter === 'all' || selecting
      ? rows
      : rows.filter((row) => FILTER_KINDS[filter].includes(row.kind));
  // Filters with nothing in them aren't offered.
  const filters = (Object.keys(FILTER_LABELS) as Filter[]).filter(
    (f) =>
      f === 'all' || rows.some((row) => FILTER_KINDS[f].includes(row.kind)),
  );

  return (
    <section
      ref={section}
      className="panel"
      aria-labelledby="transactions-heading"
    >
      <div className="txn-header">
        <h2 id="transactions-heading" ref={heading} tabIndex={-1}>
          {formatPeriodLabel(statement.period)} transactions
        </h2>
        {selecting && (
          <div className="import-actions">
            <button
              className="primary"
              onClick={() => void saveOverride().catch(reportError)}
            >
              Save
            </button>
            <button onClick={() => setFixMode({ mode: 'view' })}>Cancel</button>
          </div>
        )}
      </div>
      <TotalsWarning
        summary={statement}
        transactions={transactions}
        skippedRows={statement.skippedRows ?? 0}
        fileName={statement.fileName}
      />
      <dl className="figures">
        <div>
          <dt>Purchases</dt>
          <dd>
            <Money amount={figures.purchases} />
          </dd>
        </div>
        <div>
          <dt>Fees and interest</dt>
          <dd>
            <Money amount={figures.fees} />
          </dd>
        </div>
        <div className="money-in">
          <dt>Refunds and cashback</dt>
          <dd>
            <Money amount={figures.refunds} signed />
          </dd>
        </div>
        <div className="money-in">
          <dt>Paid toward the last bill</dt>
          <dd>
            <Money amount={figures.paid} signed />
          </dd>
        </div>
      </dl>
      {/* One button for the statement, not per row: a payment can be
          several rows (a split payment). */}
      {selecting && (
        <div className="payment-note">
          <p>
            Tick the transaction(s) that paid your bill, then Save. Leave them
            all unticked if this statement has no bill payment.
          </p>
        </div>
      )}
      {!selecting && (guessed || chosenText !== null) && (
        <div className="payment-note">
          {/* A status, so a Save or Reset is announced when the text changes. */}
          <p role="status">
            {chosenText ??
              'Kardabra guessed which transaction is your bill payment. If the guess is wrong, choose the right transactions.'}
          </p>
          <div className="import-actions">
            <button
              ref={chooseButton}
              onClick={() => {
                focusNext.current = 'first-check';
                setFilter('all');
                setFixMode({
                  mode: 'selecting',
                  checked: new Set(paymentIndices),
                });
              }}
            >
              Choose bill payment
            </button>
            {chosenText !== null && (
              <button onClick={() => void resetOverride().catch(reportError)}>
                Reset to automatic
              </button>
            )}
          </div>
        </div>
      )}
      {!selecting && filters.length > 2 && (
        <div className="seg kind-filter" role="group" aria-label="Show">
          {filters.map((f) => (
            <button
              key={f}
              aria-pressed={filter === f}
              onClick={() => setFilter(f)}
            >
              {FILTER_LABELS[f]}
            </button>
          ))}
        </div>
      )}
      <div className="ledger" aria-label="Transactions" role="list">
        {byDay(shown).map(({ dateISO, rows: dayRows }) => (
          <section
            key={dateISO}
            className="ledger-day"
            role="listitem"
            aria-label={dayLabel(dateISO)}
          >
            <p className="ledger-date" aria-hidden="true">
              <b>{Number(dateISO.slice(8, 10))}</b>
              <span>{monthShort(dateISO)}</span>
              <span>{weekdayShort(dateISO)}</span>
            </p>
            <ul>
              {dayRows.map(({ txn, index, merchant, kind }) => (
                // Rows have no stable id of their own; position is part of
                // the key, matching the Fix flow's `checked` positions.
                <li
                  key={`${txn.dateISO}-${txn.payee}-${txn.amount}-${index}`}
                  className="ledger-row"
                >
                  {fixMode.mode === 'selecting' && (
                    <label className="check-hit">
                      <input
                        type="checkbox"
                        checked={fixMode.checked.has(index)}
                        onChange={() => toggleChecked(index)}
                        aria-label={`Mark ${txn.payee} as bill payment`}
                      />
                    </label>
                  )}
                  <span className="ledger-main">
                    <span className="ledger-merchant">
                      {kind === 'payment' ? 'Bill payment' : merchant}
                    </span>
                    {/* The bank's own words, when they say more. */}
                    {txn.payee.toUpperCase() !==
                      (kind === 'payment' ? '' : merchant.toUpperCase()) && (
                      <span className="ledger-raw">{txn.payee}</span>
                    )}
                  </span>
                  <KindTag kind={kind} hidden={selecting} />
                  {/* Money out plain, money in green with a + (the sign,
                      not only the colour, says which). */}
                  <Money
                    amount={Math.abs(txn.amount)}
                    signed={txn.amount > 0}
                    className={txn.amount > 0 ? 'row-amt in' : 'row-amt'}
                  />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

/** A kind worth naming on its row; plain purchases need no tag. */
const KIND_TAGS: Partial<
  Record<TransactionKind, { label: string; tone: 'paid' | 'soon' | 'plain' }>
> = {
  refund: { label: 'Refund', tone: 'paid' },
  cashback: { label: 'Cashback', tone: 'paid' },
  payment: { label: 'Bill payment', tone: 'paid' },
  fee: { label: 'Fee', tone: 'soon' },
  interest: { label: 'Interest', tone: 'soon' },
  'forex-markup': { label: 'Forex markup', tone: 'soon' },
  emi: { label: 'EMI', tone: 'plain' },
};

function KindTag({ kind, hidden }: { kind: TransactionKind; hidden: boolean }) {
  const tag = KIND_TAGS[kind];
  // An empty cell keeps the amount column in place.
  if (tag === undefined || hidden) return <span />;
  return tag.tone === 'plain' ? (
    <span className="badge">{tag.label}</span>
  ) : (
    <span className="status-pill" data-tone={tag.tone}>
      {tag.label}
    </span>
  );
}

const asDate = (dateISO: string) => new Date(`${dateISO}T00:00:00`);
const monthShort = (dateISO: string) =>
  asDate(dateISO).toLocaleDateString('en-GB', { month: 'short' });
const weekdayShort = (dateISO: string) =>
  asDate(dateISO).toLocaleDateString('en-GB', { weekday: 'short' });
const dayLabel = (dateISO: string) =>
  asDate(dateISO).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

export default StatementTransactions;
