/**
 * Parser edge cases that the fixture round-trips don't isolate: the messy inputs
 * a general statement importer has to survive. Each uses inline data so the
 * behavior under test is visible in the test itself.
 */
import { describe, it, expect } from 'vitest';
import {
  extractTransactions,
  extractTransactionsWithWarnings,
  extractSummary,
  accountLast4,
} from '../../src/parser';

describe('extractTransactions — where the table stops and what it skips', () => {
  it('stops at a totals row (an amount with no date) and ignores rows past it', () => {
    const rows = [
      ['Date', 'Description', 'Amount', 'Debit/Credit'],
      ['01/10/2025', 'SHOP', '100.00', 'Dr'],
      ['', 'TOTAL', '100.00', 'Dr'], // amount but no date -> table ended
      ['02/10/2025', 'BELOW THE TOTAL', '50.00', 'Dr'],
    ];
    expect(extractTransactions(rows)).toEqual([
      { dateISO: '2025-10-01', payee: 'SHOP', amount: -100 },
    ]);
  });
});

describe('extractTransactions — a row outside the statement period', () => {
  const header = ['Date', 'Description', 'Amount', 'Debit/Credit'];

  it('drops a far-off dated row with a warning; a nearby reversal survives', () => {
    const rows = [
      header,
      ['01/10/2025', 'SHOP', '100.00', 'Dr'],
      ['20/08/2025', 'LATE REVERSAL', '40.00', 'Cr'], // 56 days back: slack
      ['21/10/2024', 'STRAY TABLE ROW', '500.00', 'Dr'],
      ['01/12/2025', 'FUTURE ROW', '70.00', 'Dr'],
    ];
    const { transactions, warnings } = extractTransactionsWithWarnings(
      rows,
      undefined,
      undefined,
      '2025-10-13',
    );
    expect(transactions).toEqual([
      { dateISO: '2025-08-20', payee: 'LATE REVERSAL', amount: 40 },
      { dateISO: '2025-10-01', payee: 'SHOP', amount: -100 },
    ]);
    expect(warnings.map((w) => [w.kind, w.row])).toEqual([
      ['skipped-row', 3],
      ['skipped-row', 4],
    ]);
  });

  it('applies no guard without a statement date', () => {
    const rows = [header, ['21/10/2024', 'OLD', '500.00', 'Dr']];
    expect(extractTransactions(rows)).toHaveLength(1);
  });
});

describe('extractTransactions — EMI section heading ends the table', () => {
  it('stops at a narrow heading row, but not at a dated EMI payment', () => {
    const rows = [
      ['Date', 'Description', 'Amount', 'Debit/Credit'],
      ['01/10/2025', 'EMI/LOAN PAYMENT', '100.00', 'Dr'],
      ['EMI / PERSONAL LOAN ON CREDIT CARDS'],
      ['02/10/2025', 'BELOW THE HEADING', '50.00', 'Dr'],
    ];
    expect(extractTransactions(rows)).toEqual([
      { dateISO: '2025-10-01', payee: 'EMI/LOAN PAYMENT', amount: -100 },
    ]);
  });

  it('does not stop at a dateless charge row that mentions an EMI loan', () => {
    const rows = [
      ['Date', 'Description', 'Amount', 'Debit/Credit'],
      ['01/10/2025', 'SHOP', '100.00', 'Dr'],
      ['', 'EMI / PERSONAL LOAN PROCESSING FEE', '199.00', 'Dr'],
      ['02/10/2025', 'LATER SHOP', '50.00', 'Dr'],
    ];
    expect(extractTransactions(rows)).toEqual([
      { dateISO: '2025-10-01', payee: 'SHOP', amount: -100 },
      {
        dateISO: '2025-10-01',
        payee: 'EMI / PERSONAL LOAN PROCESSING FEE',
        amount: -199,
      },
      { dateISO: '2025-10-02', payee: 'LATER SHOP', amount: -50 },
    ]);
  });
});

describe('extractSummary — first match wins', () => {
  it('takes the real minimum-due row, not a later "Past Dues" repeat', () => {
    const rows = [
      ['Minimum Amount Due', '617.28'],
      ['Past Dues', ''],
      ['Minimum Amount Due', '9999.00'],
      ['Date', 'Description', 'Amount', 'Debit/Credit'],
    ];
    expect(extractSummary(rows, 3).minDue).toBe(617.28);
  });
});

describe('accountLast4 — trust a card number, not any long number', () => {
  it('does not mistake an unmasked id (CKYC/customer no.) for a card number', () => {
    const rows = [
      ['CKYC Number', '12345678901234'],
      ['Date', 'Description', 'Amount', 'Debit/Credit'],
      ['01/10/2025', 'SHOP', '100.00', 'Dr'],
    ];
    expect(accountLast4(rows)).toBe(null);
  });
});
