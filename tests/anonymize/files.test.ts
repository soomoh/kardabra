/**
 * The anonymizer's real contract, pinned on synthetic statements: the
 * anonymized text parses to the same *structure* as the original (so it is a
 * valid test fixture), and none of the original's personal words survive.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  anonymizeFile,
  isStructuralWord,
  PdfPasswordError,
} from '../../src/anonymize';
import { layoutCopy } from '../../src/anonymize/files';
import { parsePdfText, readPdfText, StatementError } from '../../src/parser';
import { textPdf } from '../fixtures/textPdf';
import {
  axisRows,
  hdfcRows,
  incellRows,
  noCardNumberRows,
  savingsRows,
} from '../fixtures/statements';

const dir = join(__dirname, '../fixtures');
const read = (name: string) => new Uint8Array(readFileSync(join(dir, name)));
const written = (rows: string[][]) => new Uint8Array(textPdf(rows));
const SEED = 777;

/** Every non-structural word in some text (the things that must vanish). */
function personalWords(text: string): string[] {
  return [...new Set(text.match(/\p{L}{3,}/gu) ?? [])].filter(
    (w) => !isStructuralWord(w) && !/^[Xx]+$/.test(w), // XXXX is a card mask
  );
}

const pagesOf = async (bytes: Uint8Array) =>
  (await readPdfText(await import('pdfjs-dist/legacy/build/pdf.mjs'), bytes))
    .pages;
const textOf = (pages: { items: { s: string }[] }[]) =>
  pages.flatMap((p) => p.items.map((i) => i.s)).join(' ');
const anonymizedPages = (data: Uint8Array) =>
  JSON.parse(new TextDecoder().decode(data)).pages;

describe.each([
  ['HDFC style', hdfcRows],
  ['in-cell Cr', incellRows],
  ['Axis style', axisRows],
  ['no card number', noCardNumberRows],
])('%s', (_name, rows) => {
  const original = written(rows);

  it('parses to the same structure after anonymizing', async () => {
    const out = await anonymizeFile(original, { seed: SEED });
    const before = parsePdfText('a.pdf', await pagesOf(original));
    const after = parsePdfText('b.pdf', anonymizedPages(out.data));

    expect(after.transactions).toHaveLength(before.transactions.length);
    // The catastrophic failure for a fixture: a credit turning into a debit.
    expect(after.transactions.map((t) => Math.sign(t.amount))).toEqual(
      before.transactions.map((t) => Math.sign(t.amount)),
    );
    expect(Object.keys(after.summary).sort()).toEqual(
      Object.keys(before.summary).sort(),
    );
    expect(after.last4 === null).toBe(before.last4 === null);
    if (before.last4 !== null) expect(after.last4).not.toBe(before.last4);

    // One offset for every date in the file.
    const offsets = before.transactions.map(
      (t, i) =>
        Date.parse(after.transactions[i].dateISO) - Date.parse(t.dateISO),
    );
    expect(new Set(offsets).size).toBe(1);
  });

  it('removes every non-structural word', async () => {
    const out = await anonymizeFile(original, { seed: SEED });
    const outText = textOf(anonymizedPages(out.data));
    for (const word of personalWords(textOf(await pagesOf(original)))) {
      expect(outText, `"${word}" survived`).not.toContain(word);
    }
    expect(out.fileName).toMatch(/^synthetic-[0-9a-f]{6}\.pdf-text\.json$/);
    expect(out.report).toContain('Kept exactly as-is');
  });
});

it('a bank-account statement is still rejected the same way after anonymizing', async () => {
  const out = await anonymizeFile(written(savingsRows), { seed: SEED });
  expect(() => parsePdfText('s.pdf', anonymizedPages(out.data))).toThrow(
    StatementError,
  );
});

it('refuses a file that is not a PDF', async () => {
  await expect(
    anonymizeFile(new TextEncoder().encode('Date,Description\n')),
  ).rejects.toThrow('not a PDF');
});

describe('PDF → positioned text', () => {
  it('extracts and anonymizes an unencrypted statement', async () => {
    const out = await anonymizeFile(read('pdf_statement.pdf'), { seed: SEED });
    expect(out.fileName).toMatch(/\.pdf-text\.json$/);
    const json = JSON.parse(new TextDecoder().decode(out.data));
    expect(json.format).toBe('kardabra-pdf-text/1');
    const text = json.pages[0].items.map((i: { s: string }) => i.s).join(' ');
    expect(text).toContain('Total Amount Due');
    expect(text).toContain('PAYMENT RECEIVED THANK YOU');
    expect(text).toMatch(/4111 \d\dXX XXXX \d{4}/);
    for (const word of [
      'JANE',
      'DOE',
      'SAMPLE',
      'PUNE',
      'MOCHA',
      'KORAMANGALA',
      'NOOK',
      'INDIRANAGAR',
    ]) {
      expect(text).not.toContain(word);
    }
    expect(text).not.toContain('12,345.67');
  });

  it('asks for a password, rejects a wrong one, opens with the right one', async () => {
    const locked = read('pdf_statement_locked.pdf');
    await expect(anonymizeFile(locked)).rejects.toMatchObject({
      reason: 'needed',
    });
    await expect(
      anonymizeFile(locked, { password: 'WRONG' }),
    ).rejects.toBeInstanceOf(PdfPasswordError);
    const out = await anonymizeFile(locked, {
      // Fabricated password of the synthetic fixture (see generate-pdf.sh).
      password: 'JANE2010', // pragma: allowlist secret
      seed: SEED,
    });
    const json = JSON.parse(new TextDecoder().decode(out.data));
    expect(JSON.stringify(json)).not.toContain('JANE');
    expect(JSON.stringify(json)).not.toContain('JANE2010');
  });
});

// Tries a list in order and reports which one opened it — never the password.
it('opens a locked PDF from a candidate list and reports the winning index', async () => {
  const locked = read('pdf_statement_locked.pdf');
  const out = await anonymizeFile(locked, {
    // Fabricated fixture password is the third candidate.
    passwords: ['nope', 'jane2010', 'JANE2010'], // pragma: allowlist secret
    seed: SEED,
  });
  expect(out.unlockedWith).toBe(2);
  const plain = await anonymizeFile(read('pdf_statement.pdf'), {
    passwords: ['x'],
  });
  expect(plain.unlockedWith).toBeNull();
});

describe('the app’s layout copy (Report this problem)', () => {
  it('anonymizes pages already read, leaves them untouched, and puts the review first', async () => {
    const pages = await pagesOf(written(hdfcRows));
    const before = JSON.stringify(pages);
    const copy = layoutCopy(pages, '9.9.9', SEED);

    expect(JSON.stringify(pages)).toBe(before);
    expect(copy.fileName).toMatch(/^synthetic-[0-9a-f]{6}\.pdf-text\.json$/);
    const json = JSON.parse(copy.text);
    expect(Object.keys(json)).toEqual(['review', 'format', 'pdfjs', 'pages']);
    expect(json.review.join('\n')).toContain('Kept exactly as-is');
    expect(json.format).toBe('kardabra-pdf-text/1');
    expect(json.pdfjs).toBe('9.9.9');
    const outText = textOf(json.pages);
    for (const word of personalWords(textOf(pages))) {
      expect(outText, `"${word}" survived`).not.toContain(word);
    }
    // Still a working fixture: the same number of rows parse out.
    expect(parsePdfText('b.pdf', json.pages).transactions).toHaveLength(
      parsePdfText('a.pdf', pages).transactions.length,
    );
  });
});
