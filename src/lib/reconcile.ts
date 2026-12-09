/**
 * The totals check: does what the parser read add up to what the bank says?
 *
 * Every parser miss — a dropped row, a credit read as a debit, a foreign
 * amount taken as rupees — shows up as a statement whose transactions don't
 * add up to its own printed totals. Checking that turns silent misreads into
 * a visible warning.
 *
 * Needs the statement's opening balance and total due (or credit balance);
 * without both there is nothing to check against and the result says so.
 * When the bank also prints its own components (payments, purchases,
 * charges), they narrow down which side is off.
 */

import type { StatementSummary } from '../parser';
import { formatINR } from './money';

export type Reconciliation =
  | { status: 'unknown' }
  | { status: 'ok' }
  | {
      status: 'mismatch';
      /** What the bank says is owed at the close (credit balance negative). */
      expectedClosing: number;
      /** Opening + debits − credits, from the rows that were read. */
      computedClosing: number;
      /** Which side looks wrong, when the bank printed its components. */
      likely: 'debits' | 'credits' | 'unclear';
    };

/** Rounding slack: a rupee, or 0.1% on large statements (banks round the
 * printed total; HDFC prints 7161.94 as "7162"). */
function tolerance(...values: number[]): number {
  return Math.max(1, 0.001 * Math.max(...values.map(Math.abs)));
}

export function reconcile(
  summary: StatementSummary,
  transactions: { amount: number }[],
): Reconciliation {
  const { openingBalance, totalDue, creditBalance } = summary;
  if (openingBalance === undefined) return { status: 'unknown' };
  if (totalDue === undefined && creditBalance === undefined) {
    return { status: 'unknown' };
  }

  let debits = 0;
  let credits = 0;
  for (const { amount } of transactions) {
    if (amount < 0) debits -= amount;
    else credits += amount;
  }
  const expectedClosing = (totalDue ?? 0) - (creditBalance ?? 0);
  const computedClosing = openingBalance + debits - credits;
  const slack = tolerance(expectedClosing, computedClosing, debits, credits);
  if (Math.abs(expectedClosing - computedClosing) <= slack) {
    return { status: 'ok' };
  }
  const near = (a: number | undefined, b: number) =>
    a !== undefined && Math.abs(a - b) <= tolerance(a, b);
  const bankDebits =
    summary.purchasesTotal !== undefined
      ? summary.purchasesTotal + (summary.chargesTotal ?? 0)
      : undefined;
  const debitsOk = near(bankDebits, debits);
  const creditsOk = near(summary.paymentsTotal, credits);

  // The opening balance is stored as a magnitude and banks don't always mark
  // a credit opening ("Previous Balance 500.00 Cr"). Reading it as a credit
  // is accepted only when the bank's own payment and purchase totals confirm
  // the rows were read right — otherwise a payment misread as a purchase
  // could "add up" this way too, hiding exactly the misread this check is for.
  const fromCreditOpening = -openingBalance + debits - credits;
  if (
    debitsOk &&
    creditsOk &&
    Math.abs(expectedClosing - fromCreditOpening) <= slack
  ) {
    return { status: 'ok' };
  }

  const likely =
    debitsOk && !creditsOk
      ? 'credits'
      : creditsOk && !debitsOk
        ? 'debits'
        : 'unclear';
  return { status: 'mismatch', expectedClosing, computedClosing, likely };
}

/** A stored statement worth a second look: its rows don't add up to its
 * own totals, or rows were skipped while reading it. Drives the dashboard's
 * "statement to check" flag; TotalsWarning says what's wrong. */
export function statementNeedsCheck(
  summary: StatementSummary,
  transactions: { amount: number }[],
  skippedRows: number,
): boolean {
  return (
    reconcile(summary, transactions).status === 'mismatch' || skippedRows > 0
  );
}

/** Per card, how many of its statements need a check (statementNeedsCheck).
 * Cards with none are absent. */
export function statementsToCheckByCard(
  statements: (StatementSummary & {
    id: string;
    cardId: string;
    skippedRows?: number;
  })[],
  transactions: { statementId: string; amount: number }[],
): Map<string, number> {
  const byStatement = new Map<string, { amount: number }[]>();
  for (const txn of transactions) {
    const list = byStatement.get(txn.statementId) ?? [];
    list.push(txn);
    byStatement.set(txn.statementId, list);
  }
  const counts = new Map<string, number>();
  for (const s of statements) {
    if (
      statementNeedsCheck(s, byStatement.get(s.id) ?? [], s.skippedRows ?? 0)
    ) {
      counts.set(s.cardId, (counts.get(s.cardId) ?? 0) + 1);
    }
  }
  return counts;
}

/** What to tell the user about a statement's totals and skipped rows, one
 * line each; none when all is well. Skipped rows already say what went
 * missing, so the guess at which side is off shows only without them
 * (round 2 review). */
export function totalsWarningLines(
  result: Reconciliation,
  skippedRows: number,
): string[] {
  const lines: string[] = [];
  if (result.status === 'mismatch') {
    const side =
      skippedRows > 0
        ? ''
        : result.likely === 'debits'
          ? ' Some purchases may be missing or misread.'
          : result.likely === 'credits'
            ? ' Some payments or refunds may be missing or misread.'
            : ' Some rows may be missing or misread.';
    lines.push(
      `Totals don’t add up: the statement says ${formatINR(result.expectedClosing)} is owed, the rows found add up to ${formatINR(result.computedClosing)}.${side}`,
    );
  }
  if (skippedRows > 0) {
    lines.push(
      `${skippedRows} row${skippedRows === 1 ? ' was' : 's were'} skipped because ${skippedRows === 1 ? 'its' : 'their'} date couldn’t be read.`,
    );
  }
  return lines;
}
