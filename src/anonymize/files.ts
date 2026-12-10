/**
 * Whole-file anonymization: bytes of a real PDF statement in, its anonymized
 * positioned text out — what the PDF importer consumes (see pdf.ts).
 *
 * Works on the PDF's text items, never on the parser's output, so it handles
 * the files Kardabra can't read yet — which is exactly what gets contributed.
 */

import { createAnonymizer, type Anonymizer } from './anonymizer';
import { anonymizePages, anonymizePdf, looksLikePdf } from './pdf';
import type { PdfPage } from '../parser/pdf';

export interface AnonymizedFile {
  /** Neutral name — the original may contain a name or card digits. */
  fileName: string;
  data: Uint8Array;
  /** Plain-text review notes to read before sharing. Never contains the
   * offset, factor or any original value other than the verbatim list. */
  report: string;
  /** For a locked PDF: index into the passwords tried that opened it (null
   * when it needed none). Never the password itself. */
  unlockedWith?: number | null;
}

function neutralName(ext: string): string {
  const buf = new Uint8Array(3);
  crypto.getRandomValues(buf);
  const id = [...buf].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `synthetic-${id}.${ext}`;
}

function reviewLines(anon: Anonymizer): string[] {
  const kept = anon.keptVerbatim();
  return [
    'Kardabra anonymizer report (PDF → positioned text)',
    '',
    'Changed: names, merchants, addresses and other words → look-alike',
    'pseudo-words; dates → shifted by a secret number of days; amounts →',
    'scaled by a secret factor (format kept); card numbers → same mask, fake',
    'digits after the first four; other numbers → random digits.',
    'The PDF itself is not shared: only its text and positions, which is',
    'what Kardabra reads. Fonts, images and page graphics are dropped.',
    '',
    `Kept exactly as-is (${kept.length}) — check nothing here is personal`,
    'before sharing:',
    ...kept.map((k) => `  ${k}`),
    '',
    `Words kept inside changed text (${anon.keptWords().length}) — these are`,
    'labels and keywords; check none of them is a name:',
    `  ${anon.keptWords().join(', ')}`,
    '',
  ];
}

function buildReport(anon: Anonymizer): string {
  return reviewLines(anon).join('\n');
}

/**
 * Anonymize one PDF statement. `passwords` (or a single `password`) are tried
 * in order only for an encrypted PDF; the one that works is never stored or
 * written out. Throws (with an actionable message) only for a file that
 * isn't a PDF, a missing/wrong password or an unreadable file.
 */
export async function anonymizeFile(
  bytes: Uint8Array,
  options: { password?: string; passwords?: string[]; seed?: number } = {},
): Promise<AnonymizedFile> {
  if (!looksLikePdf(bytes)) {
    throw new Error('not a PDF — pass the statement PDF your bank sent');
  }
  const anon = createAnonymizer(options.seed);
  const passwords =
    options.passwords ??
    (options.password !== undefined ? [options.password] : []);
  const { text: json, unlockedWith } = await anonymizePdf(
    bytes,
    anon,
    passwords,
  );
  return {
    fileName: neutralName('pdf-text.json'),
    data: new TextEncoder().encode(JSON.stringify(json, null, 1) + '\n'),
    report: buildReport(anon),
    unlockedWith,
  };
}

/**
 * The app's "add the statement's layout" copy: pages Kardabra already read
 * (never the PDF), anonymized, as one JSON file in the format the CLI
 * writes. The review notes ride inside it, first, so the one download is
 * also what to check. `pages` is not changed.
 */
export function layoutCopy(
  pages: readonly PdfPage[],
  pdfjsVersion: string,
  seed?: number,
): { fileName: string; text: string } {
  const anon = createAnonymizer(seed);
  const copy = structuredClone(pages) as PdfPage[];
  anonymizePages(copy, anon);
  const json = {
    review: reviewLines(anon),
    format: 'kardabra-pdf-text/1',
    pdfjs: pdfjsVersion,
    pages: copy,
  };
  return {
    fileName: neutralName('pdf-text.json'),
    text: JSON.stringify(json, null, 1) + '\n',
  };
}
