/**
 * End-to-end parse of every synthetic statement layout (fixtures/statements.ts):
 * the assertions below are the full expected output, so this doubles as the
 * parser's behavioral contract and as documentation of what each layout yields.
 *
 * The catastrophic failure mode for this domain is a sign error — a payment or
 * refund (money in) counted as spend, or a purchase counted as a credit — so
 * the sign of every amount is asserted explicitly, not just its magnitude.
 */
import { describe, it, expect } from 'vitest';
import { parseRows, StatementError } from '../../src/parser';
import { reconcile } from '../../src/lib/reconcile';
import {
  axisRows,
  hdfcRows,
  iciciEmiRows,
  incellRows,
  noCardNumberRows,
  savingsDebitCreditRows,
  savingsRows,
} from '../fixtures/statements';

describe('HDFC style — Debit/Credit marker, full summary', () => {
  it('parses summary, last-4, and correctly signed transactions', () => {
    expect(parseRows('hdfc.pdf', hdfcRows)).toEqual({
      fileName: 'hdfc.pdf',
      last4: '4321',
      currency: 'INR',
      warnings: [],
      summary: {
        statementDateISO: '2025-10-13',
        paymentDueDateISO: '2025-11-02',
        totalDue: 12345.67,
        minDue: 617.28,
        creditLimit: 200000,
      },
      transactions: [
        { dateISO: '2025-09-20', payee: 'AMAZON RETAIL BLR', amount: -1500 },
        { dateISO: '2025-09-22', payee: 'SALARY REVERSAL', amount: 5000 },
        { dateISO: '2025-09-25', payee: 'SWIGGY BANGALORE', amount: -450.5 },
      ],
    });
  });
});

describe('in-cell Cr, mixed date formats', () => {
  it('reads the credit flag from the amount cell and keeps commas', () => {
    expect(parseRows('incell.pdf', incellRows)).toEqual({
      fileName: 'incell.pdf',
      last4: null, // no card number anywhere in this statement
      currency: 'INR',
      warnings: [],
      summary: {
        statementDateISO: '2025-10-15',
        paymentDueDateISO: '2025-11-05',
        totalDue: 8000,
      },
      transactions: [
        { dateISO: '2025-09-18', payee: 'COFFEE DAY', amount: -250 },
        { dateISO: '2025-09-20', payee: 'REFUND STORE', amount: 300 },
        { dateISO: '2025-09-28', payee: 'BOOKSTORE, MG ROAD', amount: -1200 },
      ],
    });
  });
});

describe('Axis style — two-digit years, wrapped narration', () => {
  it('reads the summary and glues the continuation row', () => {
    const rows = [...axisRows, ['', 'TABLE BOOKING CONTINUED', '', '']];
    expect(parseRows('axis.pdf', rows)).toEqual({
      fileName: 'axis.pdf',
      last4: '7788',
      currency: 'INR',
      warnings: [],
      summary: {
        statementDateISO: '2025-11-05',
        paymentDueDateISO: '2025-11-30',
        totalDue: 9500,
      },
      transactions: [
        { dateISO: '2025-11-06', payee: 'BIG BAZAAR MUMBAI', amount: -2500 },
        { dateISO: '2025-11-07', payee: 'ONLINE PYMT RECEIVED', amount: 9500 },
        {
          dateISO: '2025-11-09',
          payee: 'RESTAURANT MG ROAD TABLE BOOKING CONTINUED',
          amount: -1200,
        },
      ],
    });
  });
});

describe('a statement date and nothing else in the summary', () => {
  it('parses with no card number, due date or total', () => {
    expect(parseRows('no-card.pdf', noCardNumberRows)).toEqual({
      fileName: 'no-card.pdf',
      last4: null,
      currency: 'INR',
      warnings: [],
      summary: { statementDateISO: '2025-10-10' },
      transactions: [
        { dateISO: '2025-10-01', payee: 'GROCERY MART', amount: -800 },
        { dateISO: '2025-10-03', payee: 'CASHBACK OFFER', amount: 150 },
      ],
    });
  });
});

describe('bank-account layouts are rejected, not parsed as a card', () => {
  it.each([
    ['withdrawal / deposit', savingsRows],
    ['debit amount / credit amount', savingsDebitCreditRows],
  ])('rejects %s (separate money-out / money-in columns)', (_name, rows) => {
    try {
      parseRows('savings.pdf', rows);
      expect.unreachable('a bank-account statement must be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(StatementError);
      expect((error as StatementError).kind).toBe('savings-statement');
    }
  });
});

describe('ICICI style — EMI listing after the table, legend text in date cells', () => {
  it('reads every row, stops at the EMI section, and reconciles', () => {
    const parsed = parseRows('icici-emi.pdf', iciciEmiRows);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.summary).toEqual({
      statementDateISO: '2026-09-01',
      paymentDueDateISO: '2026-09-20',
      totalDue: 5556.7,
      openingBalance: 5000,
      paymentsTotal: 5000,
      purchasesTotal: 5556.7,
    });
    expect(parsed.transactions).toEqual([
      { dateISO: '2026-08-05', payee: 'BBPS PAYMENT RECEIVED', amount: 5000 },
      { dateISO: '2026-08-09', payee: 'CAFE ONE MUMBAI', amount: -1200 },
      { dateISO: '2026-08-14', payee: 'STORE TWO PUNE', amount: -2450.5 },
      {
        dateISO: '2026-08-21',
        payee: 'EMI PRINCIPAL SAMPLE MERCHANT',
        amount: -1800,
      },
      {
        dateISO: '2026-08-21',
        payee: 'EMI INTEREST SAMPLE MERCHANT',
        amount: -90,
      },
      { dateISO: '2026-08-21', payee: 'IGST-RATE 18%', amount: -16.2 },
    ]);
    expect(reconcile(parsed.summary, parsed.transactions)).toEqual({
      status: 'ok',
    });
  });
});
