/**
 * Files without a full summary. A statement missing only its date is
 * filed under its card's billing cycle; a file with no statement date, due
 * date or total (a net-banking transaction download, or a layout whose
 * summary wasn't read) is turned away. The catastrophic failure: such a
 * file cut into made-up months and stored as statements.
 */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { IDBPDatabase } from 'idb';
import {
  cyclePeriod,
  planImport,
  statementDayOf,
  type ParseResult,
} from '../../src/import/plan';
import { commitImport } from '../../src/import/commit';
import {
  getAllCards,
  getAllStatements,
  getAllTransactions,
  openKardabraDb,
} from '../../src/db/db';
import type { KardabraSchema } from '../../src/db/schema';
import type { ParsedStatement, Transaction } from '../../src/parser';

const row = (dateISO: string, amount: number, payee = 'SHOP'): Transaction => ({
  dateISO,
  payee,
  amount,
});

/** The October statement: dated the 20th, card number printed. */
const october: ParsedStatement = {
  fileName: 'oct.pdf',
  last4: '4242',
  currency: 'INR',
  summary: {
    statementDateISO: '2025-10-20',
    paymentDueDateISO: '2025-11-09',
    totalDue: 12345.67,
  },
  transactions: [
    row('2025-09-20', -1500, 'CAFE MOCHA KORAMANGALA'),
    row('2025-09-25', -450.5, 'BOOK NOOK INDIRANAGAR'),
  ],
  warnings: [],
};

/** Six weeks of rows and no summary at all. */
const download: ParsedStatement = {
  fileName: 'transactions.pdf',
  last4: '4242',
  currency: 'INR',
  summary: {},
  transactions: [
    row('2025-10-05', -1),
    row('2025-10-25', -2),
    row('2025-11-12', -3),
  ],
  warnings: [],
};

const ok = (p: ParsedStatement): ParseResult => ({
  fileName: p.fileName,
  parsed: p,
});

let db: IDBPDatabase<KardabraSchema> | undefined;
afterEach(async () => {
  db?.close();
  db = undefined;
  await new Promise<void>((resolve) => {
    indexedDB.deleteDatabase('kardabra').onsuccess = () => resolve();
  });
});

describe('billing cycles', () => {
  it('files a day into the cycle whose statement date it falls before', () => {
    expect(cyclePeriod('2025-09-20', 20)).toBe('2025-09'); // on the day
    expect(cyclePeriod('2025-09-21', 20)).toBe('2025-10');
    expect(cyclePeriod('2025-12-25', 20)).toBe('2026-01'); // year rolls
    expect(cyclePeriod('2025-02-28', 31)).toBe('2025-02'); // short month
    expect(cyclePeriod('2025-09-25', null)).toBe('2025-09'); // calendar
  });

  // A February statement on the 28th must not redefine a 30th card.
  it("takes the card's most common statement day, the later on a tie", () => {
    expect(statementDayOf(['2025-01-30', '2025-02-28', '2025-03-30'])).toBe(30);
    expect(statementDayOf(['2025-01-15', '2025-02-20'])).toBe(20);
    expect(statementDayOf([undefined])).toBeNull();
  });
});

describe('a statement missing only its date', () => {
  it("is one file, in the cycle its last row falls in by the card's statement day", () => {
    const undated: ParsedStatement = {
      ...october,
      fileName: 'nov.pdf',
      summary: { paymentDueDateISO: '2025-12-09', totalDue: 100 },
      transactions: [row('2025-10-25', -1), row('2025-11-15', -2)],
    };
    const outcomes = planImport([ok(october), ok(undated)], [], []);
    expect(
      outcomes.map((o) => [o.kind, 'period' in o ? o.period : null]),
    ).toEqual([
      ['new-statement', '2025-10'],
      ['new-statement', '2025-11'], // 15 Nov is before the 20th
    ]);
  });
});

describe('a file with no statement summary', () => {
  it('is rejected with advice, never cut into months', () => {
    expect(planImport([ok(download)], [], [])).toEqual([
      {
        kind: 'rejected',
        fileName: 'transactions.pdf',
        errorKind: 'no-summary',
        advice: expect.stringContaining('uploading the monthly statement PDF'),
      },
    ]);
  });

  it('writes nothing, even for a card already here', async () => {
    db = await openKardabraDb();
    await commitImport(db, planImport([ok(october)], [], []), {
      nicknames: new Map([['4242', 'Mine']]),
      dueDays: new Map(),
    });
    const before = {
      statements: await getAllStatements(db),
      transactions: await getAllTransactions(db),
    };
    const outcomes = planImport(
      [ok(download)],
      await getAllCards(db),
      before.statements,
    );
    expect(outcomes.map((o) => o.kind)).toEqual(['rejected']);
    await commitImport(db, outcomes, {
      nicknames: new Map(),
      dueDays: new Map(),
    });
    expect(await getAllStatements(db)).toEqual(before.statements);
    expect(await getAllTransactions(db)).toEqual(before.transactions);
  });
});
