/**
 * Builds a local, shareable report naming the files the parser genuinely
 * could not read and what went wrong, to help add support for their format.
 *
 * The report is generated on the device and downloaded locally — nothing is
 * uploaded. It carries no preview of a file: even with numbers masked, the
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

/** A plain-text report a user can attach to a bug report. `generatedAt` is a
 * parameter so the output is deterministic under test. */
export function buildFeedbackReport(
  entries: FeedbackEntry[],
  generatedAt: Date = new Date(),
): string {
  const lines: string[] = [
    'Kardabra — unreadable statement report',
    `Generated: ${generatedAt.toISOString()}`,
    'File names and what went wrong; no preview of any file. A file name can',
    'hold your name or card digits, so review this before sharing it.',
    'To share a statement’s layout, anonymize it first:',
    'https://github.com/soomoh/kardabra/blob/main/CONTRIBUTING.md#supporting-a-new-statement-format',
    '',
  ];
  for (const entry of entries) {
    const label = entry.kind === 'rejected' ? `[${entry.errorKind}] ` : '';
    lines.push(`${entry.fileName}  ${label}${entry.detail}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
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
