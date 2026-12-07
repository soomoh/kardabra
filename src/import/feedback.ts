/**
 * Builds a local, shareable report naming the files the parser genuinely
 * could not read and what went wrong, to help add support for their format.
 *
 * The report is generated on the device and downloaded or shared locally -
 * nothing is uploaded. It carries no preview of a file: even with numbers masked, the
 * top of a statement holds a name and address. A layout is shared through
 * the anonymizer instead (CONTRIBUTING.md).
 */
import type { StatementErrorKind } from '../parser';
import type { FileOutcome } from './plan';

export interface FeedbackEntry {
  fileName: string;
  /** 'rejected' — a recognized-but-unsupported layout; 'failed' — unparseable. */
  kind: 'rejected' | 'failed';
  errorKind?: StatementErrorKind; // present for 'rejected'
  detail: string; // the advice (rejected) or the error message (failed)
}

/** The issue form a report is pasted into. */
export const ISSUE_FORM_URL =
  'https://github.com/soomoh/kardabra/issues/new?template=statement-not-read.yml';

/** Plain ASCII only: a phone opens the saved text without declaring an
 * encoding, and anything else turns into mojibake. File names and error
 * messages can hold any character, so the whole report goes through this. */
function toAscii(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\t\n\r\x20-\x7e]/g, '?');
}

/** A plain-text report a user can send along with a bug report.
 * `generatedAt` and `userAgent` are parameters so the output is
 * deterministic under test. */
export function buildFeedbackReport(
  entries: FeedbackEntry[],
  generatedAt: Date = new Date(),
  userAgent: string = typeof navigator === 'undefined'
    ? 'unknown'
    : navigator.userAgent,
): string {
  const lines: string[] = [
    'Kardabra - unreadable statement report',
    `Generated: ${generatedAt.toISOString()}`,
    `Browser: ${userAgent}`,
    '',
    'How to send it',
    '1. Check the file names below first. They may name you or your bank.',
    `2. Paste this report into the "Statement not read" issue form:`,
    `   ${ISSUE_FORM_URL}`,
    '   Or send it to whoever shared Kardabra with you.',
    '3. Never send the statement itself.',
    '',
    'File names and what went wrong; no preview of any file. A file name can',
    'hold your name or card digits, so review this before sharing it.',
    "To share a statement's layout, anonymize it first:",
    'https://github.com/soomoh/kardabra/blob/main/CONTRIBUTING.md#supporting-a-new-statement-format',
    '',
  ];
  for (const entry of entries) {
    const label = entry.kind === 'rejected' ? `[${entry.errorKind}] ` : '';
    lines.push(`${entry.fileName}  ${label}${entry.detail}`);
    lines.push('');
  }
  return toAscii(lines.join('\n').trimEnd() + '\n');
}

// Rejections that are a CORRECT classification, not a failure to read the
// file: skipped cleanly, never offered as a "help us support this" report.
const UNDERSTOOD_REJECTIONS: StatementErrorKind[] = [
  'savings-statement',
  'pdf-locked',
  'too-large', // never read, so there is nothing to diagnose
  'not-pdf', // not a statement format Kardabra reads
  'pdf-no-text', // scanned: there is no text for a parser rule to read
  // Not 'no-summary': it is also a real statement whose summary we missed.
];

/** The plan's files Kardabra genuinely couldn't read, as report entries. */
export function feedbackEntriesFor(outcomes: FileOutcome[]): FeedbackEntry[] {
  return outcomes.flatMap((outcome): FeedbackEntry[] => {
    if (outcome.kind === 'failed') {
      return [
        {
          fileName: outcome.fileName,
          kind: 'failed',
          detail: outcome.message,
        },
      ];
    }
    if (
      outcome.kind === 'rejected' &&
      !UNDERSTOOD_REJECTIONS.includes(outcome.errorKind)
    ) {
      return [
        {
          fileName: outcome.fileName,
          kind: 'rejected',
          errorKind: outcome.errorKind,
          detail: outcome.advice,
        },
      ];
    }
    return [];
  });
}
