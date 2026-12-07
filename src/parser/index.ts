/**
 * The statement parser's public entry point: turn a PDF statement's text
 * into a ParsedStatement. Individual pipeline steps are re-exported below
 * for callers that want just one stage.
 */

import { issuerFromRows } from './issuer';
import { findTableHeader } from './table';
import { extractSummary } from './summary';
import { extractTransactionsWithWarnings } from './transactions';
import { inferLocale } from './locale';
import { inferCurrency } from './currency';
import { accountLast4 } from './account';
import { rowsFromPdfPages, type PdfTextItem } from './pdfRows';
import { StatementError } from './errors';
import type { ParsedStatement } from './types';

/** Parse a PDF statement from its positioned text (what pdf.js extracts, or
 * an anonymized `kardabra-pdf-text/1` file) — rows are rebuilt from the
 * text's geometry, then read by `parseRows`. */
export function parsePdfText(
  fileName: string,
  pages: { items: PdfTextItem[] }[],
): ParsedStatement {
  // No text at all (usually a scan: pictures of text) — no parser rule can
  // change that; the user needs another copy.
  if (!pages.some((p) => p.items.some((item) => item.s.trim() !== ''))) {
    throw new StatementError(
      'pdf-no-text',
      'no readable text in this PDF (likely a scanned copy)',
      'Kardabra can’t find any text in this PDF. It may be a scanned copy. Try the statement PDF your bank emails, or download it again from your bank’s website or app.',
    );
  }
  return parseRows(fileName, rowsFromPdfPages(pages));
}

/** The shared pipeline: rows of cells → a parsed statement. */
export function parseRows(
  fileName: string,
  rows: unknown[][],
): ParsedStatement {
  // One header scan feeds both extractors: extractSummary needs headerAt to
  // know where the metadata block ends, and extractTransactions needs the
  // resolved table. Passing `found` in avoids scanning the rows twice.
  const found = findTableHeader(rows);
  // Decimal style and date order are decided once, from the whole file.
  const locale = inferLocale(rows, found);
  const summary = extractSummary(rows, found.headerAt, locale);
  const { transactions, warnings } = extractTransactionsWithWarnings(
    rows,
    found,
    locale,
    summary.statementDateISO,
  );
  const last4 = accountLast4(rows, locale.dateOrder);
  const currency = inferCurrency(rows, found);
  const issuer = issuerFromRows(rows, found.headerAt);

  return {
    fileName,
    last4,
    currency,
    ...(issuer !== undefined && { issuer }),
    summary,
    transactions,
    warnings,
  };
}

export type {
  Transaction,
  StatementSummary,
  ParsedStatement,
  ParseWarning,
} from './types';
export { StatementError, type StatementErrorKind } from './errors';
export {
  cleanText,
  norm,
  cleanAmount,
  parseAmount,
  type ParsedAmount,
  type AmountMarker,
  type DecimalStyle,
} from './cells';
export { parseDate, inferDateOrder, type DateOrder } from './dates';
export { inferLocale, type Locale } from './locale';
export { inferCurrency } from './currency';
export { resolveTable, findTableHeader, type Table } from './table';
export { extractSummary } from './summary';
export {
  extractTransactions,
  extractTransactionsWithWarnings,
} from './transactions';
export { accountLast4 } from './account';
export {
  looksLikePdf,
  readPdfText,
  PdfPasswordError,
  type PdfJs,
  type PdfPage,
} from './pdf';
