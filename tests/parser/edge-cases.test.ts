/**
 * Parser edge cases that the fixture round-trips don't isolate: the messy inputs
 * a general statement importer has to survive. Each uses inline data so the
 * behavior under test is visible in the test itself.
 */
import { describe, it, expect } from 'vitest';
import {
  extractTransactions,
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
