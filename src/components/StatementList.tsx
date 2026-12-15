import type {
  CycleRecord,
  StatementRecord,
  TransactionRecord,
} from '../db/schema';
import { billUnderpaid, priorExpectedDue, sumOfCredits } from '../lib/spend';
import { chargeTotals, feeLine } from '../lib/charges';
import { olderBillStatus, type OlderBillStatus } from '../lib/olderBill';
import { statementNeedsCheck } from '../lib/reconcile';
import { Fragment, useEffect, useRef, type ReactNode } from 'react';
import {
  formatDateLabel,
  formatPeriodLabel,
  periodAxisLabel,
  periodsBetween,
} from '../lib/dates';
import { routeHash } from '../lib/route';
import Money from './Money';
import { CheckIcon, FlagIcon } from './icons';

interface StatementListProps {
  /** Newest first. */
  statements: StatementRecord[];
  transactions: TransactionRecord[];
  cyclesByPeriod: Map<string, CycleRecord>;
  selectedId: string | null;
  /** Open this statement, or close it when it is the open one. */
  onSelect: (statementId: string) => void;
  /** The open statement's transactions, shown under its row. */
  detail: ReactNode;
}

/** One row per imported statement: spend (cycle.spend), due date, and the
 * soft warnings — interest already billed, last bill not fully paid. The
 * month is a button that opens its transactions right under it, so the
 * user never scrolls past the other statements to reach them. */
function StatementList({
  statements,
  transactions,
  cyclesByPeriod,
  selectedId,
  onSelect,
  detail,
}: StatementListProps) {
  // Opening a statement closes the one above it, which can lift the
  // clicked row out of view: bring it back once it has rendered. Only
  // after a click: the newest opens on load, and that never scrolls.
  const openRow = useRef<HTMLButtonElement>(null);
  const clicked = useRef(false);
  useEffect(() => {
    if (!clicked.current) return;
    clicked.current = false;
    openRow.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);
  return (
    <section className="panel" aria-labelledby="statements-heading">
      <h2 id="statements-heading">Statements</h2>
      {statements.length === 0 ? (
        <p>No statements imported yet.</p>
      ) : (
        <ul className="statement-list">
          {statements.map((statement, index) => {
            const stmtTxns = transactions.filter(
              (txn) => txn.statementId === statement.id,
            );
            const charges = chargeTotals(stmtTxns);
            const cycle = cyclesByPeriod.get(statement.period);
            const spend = cycle?.spend ?? 0;
            // The cycle's due date: printed, or projected from the card's
            // due day when the statement prints none (lib/dates.ts).
            const dueDateISO = cycle?.dueDateISO ?? statement.dueDateISO;
            // Did this statement's credits (payment plus refunds) cover the
            // prior statement's due? If not, interest may follow.
            const priorStatement = statements[index + 1];
            const underpaid = billUnderpaid(
              sumOfCredits(stmtTxns),
              priorExpectedDue(
                statement.period,
                priorStatement,
                priorStatement && cyclesByPeriod.get(priorStatement.period),
              ),
            );
            // Any older statement's due date is no longer a deadline (the
            // newest total is what's owed); what's said about its payment
            // comes only from what the statements show (lib/olderBill.ts).
            const newer = statements[index - 1];
            const older =
              newer === undefined
                ? null
                : olderBillStatus(statement, cycle, {
                    period: newer.period,
                    credits: sumOfCredits(
                      transactions.filter((t) => t.statementId === newer.id),
                    ),
                  });
            // Months with no statement between this one and the next older:
            // named, so a gap is never silent (newest first, like the list).
            const missing = priorStatement
              ? periodsBetween(
                  priorStatement.period,
                  statement.period,
                ).reverse()
              : [];
            const selected = statement.id === selectedId;
            const fees = feeLine(charges.interest, charges.late);
            return (
              <Fragment key={statement.id}>
                {/* An open statement and its transactions share one
                    tinted block, so it stands apart from the closed rows
                    around it. */}
                <li className={selected ? 'statement-open' : undefined}>
                  <button
                    className="statement-row"
                    ref={selected ? openRow : undefined}
                    aria-expanded={selected}
                    onClick={() => {
                      clicked.current = true;
                      onSelect(statement.id);
                    }}
                  >
                    <MonthBlock period={statement.period} />
                    <span className="st-main">
                      <span className="st-title statement-period">
                        {formatPeriodLabel(statement.period)}
                      </span>
                      <span className="muted">
                        {statement.txnCount}{' '}
                        {statement.txnCount === 1
                          ? 'transaction'
                          : 'transactions'}{' '}
                        · {statement.fileName}
                      </span>
                      <span className="tags">
                        {older !== null ? (
                          <OlderBillBadge status={older} />
                        ) : (
                          dueDateISO != null && (
                            <span className="badge badge-attention">
                              Due {formatDateLabel(dueDateISO)}
                            </span>
                          )
                        )}
                        {statementNeedsCheck(
                          statement,
                          stmtTxns,
                          statement.skippedRows ?? 0,
                        ) && (
                          <span className="badge badge-attention">
                            <FlagIcon />
                            Needs review
                          </span>
                        )}
                      </span>
                      {fees !== null && (
                        <span className="charge-hint">{fees}</span>
                      )}
                      {underpaid && (
                        <span className="charge-hint">
                          Payment didn’t cover last month’s bill, so interest
                          may apply
                        </span>
                      )}
                    </span>
                    <span className="st-amt">
                      <Money amount={spend} className="row-amt" />
                      <span className="muted">spent</span>
                    </span>
                  </button>
                  {selected && <div className="statement-detail">{detail}</div>}
                </li>
                {missing.map((period) => (
                  <li key={period} className="statement-gap">
                    <MonthBlock period={period} />
                    <span className="st-main">
                      <span className="st-title">
                        {formatPeriodLabel(period)}
                      </span>
                      <span className="muted">No statement imported</span>
                    </span>
                    <a
                      className="link-button"
                      href={routeHash({ name: 'import' })}
                    >
                      Import
                    </a>
                  </li>
                ))}
              </Fragment>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** The month as a block: its short name big, the year under it. */
function MonthBlock({ period }: { period: string }) {
  const { month, year } = periodAxisLabel(period);
  return (
    <span className="st-month" aria-hidden="true">
      <b>{month}</b>
      {year}
    </span>
  );
}

/** An older bill's payment, in words that claim no more than is known. */
function OlderBillBadge({ status }: { status: OlderBillStatus }) {
  switch (status.kind) {
    case 'marked-paid':
      return (
        <span className="status-pill" data-tone="paid">
          Marked paid
        </span>
      );
    case 'covered':
      return (
        <span className="status-pill" data-tone="paid">
          <CheckIcon />
          Covered in the {formatPeriodLabel(status.by)} statement
        </span>
      );
    case 'not-covered':
      return (
        <span className="status-pill" data-tone="overdue">
          Not fully covered in the {formatPeriodLabel(status.by)} statement
        </span>
      );
    case 'unknown':
      return (
        <span className="badge">
          Payment unknown: no {formatPeriodLabel(status.missing)} statement
        </span>
      );
    case 'nothing-due':
      return <span className="badge">Nothing was due</span>;
    case 'no-amount':
      return <span className="badge">Payment unknown: no bill amount</span>;
  }
}

export default StatementList;
