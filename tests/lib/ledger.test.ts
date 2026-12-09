import { describe, expect, it } from 'vitest';
import { byDay, statementFigures } from '../../src/lib/ledger';
import type { TransactionKind } from '../../src/lib/kind';

const row = (
  amount: number,
  kind: TransactionKind,
  dateISO = '2026-12-01',
) => ({
  txn: { amount, dateISO },
  kind,
});

describe('statementFigures', () => {
  it('sums each kind as a positive amount, the payment apart from refunds', () => {
    expect(
      statementFigures([
        row(-1200, 'purchase'),
        row(-300.5, 'emi'),
        row(-460, 'fee'),
        row(-99.99, 'interest'),
        row(-12, 'forex-markup'),
        row(320, 'refund'),
        row(150, 'cashback'),
        row(9000, 'payment'),
      ]),
    ).toEqual({ purchases: 1500.5, fees: 571.99, refunds: 470, paid: 9000 });
  });

  it('a fee reversal nets against the fees, never adds to them', () => {
    expect(statementFigures([row(-500, 'fee'), row(500, 'fee')]).fees).toBe(0);
  });

  it('a payment never counts as a refund (the catastrophic swap)', () => {
    const figures = statementFigures([row(25000, 'payment')]);
    expect(figures.refunds).toBe(0);
    expect(figures.paid).toBe(25000);
  });

  it('sums to paise, with no float drift', () => {
    expect(
      statementFigures([row(-0.1, 'purchase'), row(-0.2, 'purchase')])
        .purchases,
    ).toBe(0.3);
  });
});

describe('byDay', () => {
  it('newest day first, rows keep their statement order within a day', () => {
    const a = row(-1, 'purchase', '2026-11-30');
    const b = row(-2, 'purchase', '2026-12-02');
    const c = row(-3, 'purchase', '2026-11-30');
    expect(byDay([a, b, c])).toEqual([
      { dateISO: '2026-12-02', rows: [b] },
      { dateISO: '2026-11-30', rows: [a, c] },
    ]);
  });
});
