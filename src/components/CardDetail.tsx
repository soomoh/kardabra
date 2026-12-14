import { useEffect, useRef, useState } from 'react';
import { useDb, useReportError } from '../db/DbProvider';
import { useDataVersion } from '../context/DataVersionContext';
import {
  getCard,
  getStatementsForCard,
  getTransactionsForCard,
  getCyclesForCard,
  putCard,
  deleteCardCascade,
  setPaymentOverride,
  setCardDueDay,
  setCyclePaid,
  getMerchantNames,
} from '../db/db';
import type {
  CardRecord,
  StatementRecord,
  TransactionRecord,
  CycleRecord,
  MerchantNameRecord,
} from '../db/schema';
import { priorExpectedDue, type PaymentMark } from '../lib/spend';
import { annualFeeNet } from '../lib/charges';
import { todayISO } from '../lib/dates';
import { actionableCycle, cycleNeedsPayment } from '../lib/cycles';
import { dueStatus, type DueStatus } from '../lib/dueStatus';
import CardHeader from './CardHeader';
import CardSettings from './CardSettings';
import Money from './Money';
import { BackIcon, FlagIcon } from './icons';
import StatementList from './StatementList';
import StatementTransactions from './StatementTransactions';
import { routeHash, type View } from '../lib/route';
import { useDocumentTitle } from './useDocumentTitle';

interface CardDetailProps {
  cardId: string;
  navigate: (view: View, options?: { replace?: boolean }) => void;
}

function CardDetail({ cardId, navigate }: CardDetailProps) {
  const db = useDb();
  const reportError = useReportError();
  const { version, bump } = useDataVersion();
  const [card, setCard] = useState<CardRecord | null>(null);
  const [statements, setStatements] = useState<StatementRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [cycles, setCycles] = useState<CycleRecord[]>([]);
  const [merchantNames, setMerchantNames] = useState<MerchantNameRecord[]>([]);
  // A paid/unpaid write in flight: a double click must not toggle twice.
  const toggling = useRef(false);
  // The open statement: undefined until the first load opens the newest;
  // null once the user closes it, so a reload doesn't open it again.
  const [selectedId, setSelectedId] = useState<string | null | undefined>(
    undefined,
  );
  // The card was deleted (another tab) or the id is stale.
  const [missing, setMissing] = useState(false);
  // 'Card' while loading, so Back/Forward never leaves the previous page's
  // title on this one.
  useDocumentTitle(missing ? 'Card not found' : (card?.nickname ?? 'Card'));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [
        loadedCard,
        loadedStatements,
        loadedTransactions,
        loadedCycles,
        loadedNames,
      ] = await Promise.all([
        getCard(db, cardId),
        getStatementsForCard(db, cardId), // newest first
        getTransactionsForCard(db, cardId),
        getCyclesForCard(db, cardId),
        getMerchantNames(db),
      ]);
      if (cancelled) return;
      setCard(loadedCard ?? null);
      setMissing(loadedCard === undefined);
      setStatements(loadedStatements);
      setTransactions(loadedTransactions);
      setCycles(loadedCycles);
      setMerchantNames(loadedNames);
      // Keep the open statement (or none) across a refresh while it still
      // exists; otherwise open the newest.
      setSelectedId((current) =>
        current === null || loadedStatements.some((s) => s.id === current)
          ? current
          : (loadedStatements[0]?.id ?? null),
      );
    })().catch(reportError);
    return () => {
      cancelled = true;
    };
  }, [db, cardId, version, reportError]);

  const backLink = (
    <a className="back-link" href={routeHash({ name: 'dashboard' })}>
      <BackIcon /> Back to dashboard
    </a>
  );

  if (missing || card === null) {
    return (
      <div className="page">
        <header className="page-field" data-tone="brand">
          <div className="field-body">
            {backLink}
            {missing ? (
              <h1>This card isn’t on this device any more.</h1>
            ) : (
              <p role="status">Loading…</p>
            )}
          </div>
        </header>
      </div>
    );
  }

  // Spend is read from cycles, never recomputed here (schema.ts).
  const cyclesByPeriod = new Map(cycles.map((c) => [c.period, c]));
  const selectedIndex = statements.findIndex((s) => s.id === selectedId);
  const selected = statements[selectedIndex] as StatementRecord | undefined;
  const prior = selected && statements[selectedIndex + 1]; // newest first
  const current = actionableCycle(cycles);
  const status = current === null ? null : dueStatus(todayISO(), current);

  async function saveCard(updated: CardRecord) {
    await putCard(db, updated);
    bump();
  }

  async function saveDueDay(dueDay: number) {
    await setCardDueDay(db, cardId, dueDay);
    bump();
  }

  async function deleteCard() {
    await deleteCardCascade(db, cardId);
    bump();
    // Replace, so Back doesn't land on the deleted card.
    navigate({ name: 'dashboard' }, { replace: true });
  }

  async function savePaymentOverride(marks: PaymentMark[] | undefined) {
    if (selected === undefined) return;
    await setPaymentOverride(db, cardId, selected.period, marks);
    bump();
  }

  async function togglePaid(cycle: CycleRecord) {
    if (toggling.current) return;
    toggling.current = true;
    try {
      // An unpaid cycle is marked paid as of today; a paid one un-pays.
      await setCyclePaid(
        db,
        cardId,
        cycle.period,
        cycle.paidAt === undefined ? todayISO() : null,
      );
      bump();
    } finally {
      toggling.current = false;
    }
  }

  return (
    <div className="page">
      <header
        className="page-field"
        data-tone={status?.tone === 'overdue' ? 'late' : 'brand'}
      >
        <div className="field-body card-field">
          {backLink}
          <CardHeader
            card={card}
            statementCount={statements.length}
            transactionCount={transactions.length}
            onSave={saveCard}
            onDelete={deleteCard}
          />
          <div className="card-sum">
            {current !== null && status !== null && (
              <CardBill cycle={current} status={status} />
            )}
            <span className="card-sum-actions">
              {current !== null &&
                (cycleNeedsPayment(current) ||
                  current.paidAt !== undefined) && (
                  <button
                    className={
                      current.paidAt === undefined ? 'primary' : undefined
                    }
                    onClick={() => void togglePaid(current).catch(reportError)}
                  >
                    {current.paidAt === undefined ? 'Mark paid' : 'Undo paid'}
                  </button>
                )}
              {statements.length > 0 && (
                <a
                  className="button-link"
                  href={routeHash({ name: 'insights', cardId })}
                >
                  Spend insights
                </a>
              )}
            </span>
          </div>
        </div>
      </header>
      <CardSettings
        card={card}
        feeNet={annualFeeNet(transactions, todayISO())}
        needsDueDay={statements.some((s) => s.dueDateISO === undefined)}
        onSave={saveCard}
        onSaveDueDay={saveDueDay}
      />
      <StatementList
        statements={statements}
        transactions={transactions}
        cyclesByPeriod={cyclesByPeriod}
        selectedId={selectedId ?? null}
        onSelect={(id) => setSelectedId((open) => (open === id ? null : id))}
        detail={
          selected !== undefined && (
            <StatementTransactions
              key={selected.id}
              statement={selected}
              transactions={transactions
                .filter((txn) => txn.statementId === selected.id)
                .sort((a, b) => a.dateISO.localeCompare(b.dateISO))}
              merchantNames={merchantNames}
              cycle={cyclesByPeriod.get(selected.period)}
              priorExpectedDue={priorExpectedDue(
                selected.period,
                prior,
                prior && cyclesByPeriod.get(prior.period),
              )}
              onSetPaymentOverride={savePaymentOverride}
            />
          )
        }
      />
    </div>
  );
}

/** The card's current bill in its field: what to pay and by when, or that
 * it's settled. An absent total is a spend figure, flagged as estimated. */
function CardBill({
  cycle,
  status,
}: {
  cycle: CycleRecord;
  status: DueStatus;
}) {
  const owed = cycleNeedsPayment(cycle);
  const amount = cycle.totalDue ?? cycle.spend;
  return (
    <div className="card-bill">
      {owed && amount !== undefined && (
        <p>
          <span className="hero-label">To pay</span>
          <Money amount={amount} className="card-amount-big" />
        </p>
      )}
      <p className="hero-facts">
        <span>{status.label}</span>
        {status.countdown !== undefined && (
          <>
            <span className="sep" aria-hidden="true" />
            <strong>{status.countdown}</strong>
          </>
        )}
      </p>
      {owed && cycle.totalDue === undefined && cycle.spend !== undefined && (
        <p className="estimate-flag">
          <FlagIcon />
          Estimated: total not found on the statement
        </p>
      )}
    </div>
  );
}

export default CardDetail;
