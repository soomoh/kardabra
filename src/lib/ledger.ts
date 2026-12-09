/**
 * A statement's transactions as the card page lists them: grouped by day,
 * filtered by kind, and summed into four figures. Kinds come from
 * lib/kind.ts, whose payment verdict is detectPayment's, so the figures
 * agree with spend.
 */

import { TRANSACTION_KINDS, type TransactionKind } from './kind';

export type Filter = 'all' | 'purchases' | 'refunds' | 'fees' | 'payments';

export const FILTER_LABELS: Record<Filter, string> = {
  all: 'All',
  purchases: 'Purchases',
  refunds: 'Refunds and cashback',
  fees: 'Fees and interest',
  payments: 'Bill payments',
};

export const FILTER_KINDS: Record<Filter, readonly TransactionKind[]> = {
  all: TRANSACTION_KINDS,
  purchases: ['purchase', 'emi'],
  refunds: ['refund', 'cashback'],
  fees: ['fee', 'interest', 'forex-markup'],
  payments: ['payment'],
};

/** The statement's money by kind, each as a positive amount: what was
 * bought, charged, given back, and paid. Sums are rounded to paise. */
export function statementFigures(
  rows: { txn: { amount: number }; kind: TransactionKind }[],
): { purchases: number; fees: number; refunds: number; paid: number } {
  const sum = (kinds: readonly TransactionKind[], sign: 1 | -1) =>
    Math.round(
      rows
        .filter((row) => kinds.includes(row.kind))
        .reduce((total, row) => total + sign * row.txn.amount, 0) * 100,
    ) / 100;
  return {
    purchases: sum(FILTER_KINDS.purchases, -1),
    fees: sum(FILTER_KINDS.fees, -1),
    refunds: sum(FILTER_KINDS.refunds, 1),
    paid: sum(FILTER_KINDS.payments, 1),
  };
}

/** Rows grouped by day, newest day first, in statement order within it. */
export function byDay<T extends { txn: { dateISO: string } }>(
  rows: T[],
): { dateISO: string; rows: T[] }[] {
  const days = new Map<string, T[]>();
  for (const row of rows) {
    const list = days.get(row.txn.dateISO) ?? [];
    list.push(row);
    days.set(row.txn.dateISO, list);
  }
  return [...days]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([dateISO, dayRows]) => ({ dateISO, rows: dayRows }));
}
