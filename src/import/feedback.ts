/**
 * "Report this problem": the report names the files Kardabra couldn't read
 * (or read only in part) and what went wrong, and the links that send it.
 *
 * It carries no preview of a file: even with numbers masked, the top of a
 * statement holds a name and address. A layout travels separately, as an
 * anonymized copy the user downloads and checks first (lib/layoutCopy.ts).
 * The app never sends anything itself: GitHub and Email open with the report
 * filled in, and the user sends it.
 */
import type { StatementErrorKind } from '../parser';
import type { FileOutcome } from './plan';

export interface ReportEntry {
  fileName: string;
  /** What went wrong, in a few words. */
  reason: string;
}

/** The public repository a GitHub report opens an issue on. */
export const REPORT_REPO = 'https://github.com/soomoh/kardabra';
/** The address an emailed report goes to; empty hides the Email choice
 * until one is chosen. */
export const REPORT_EMAIL = '';

/** A report link holds at most this many files: a GitHub URL past ~8 KB
 * fails, and a batch this broken is one report anyway. */
const MAX_ENTRIES = 20;

/** Plain ASCII only: a mail app or an issue form may not keep anything
 * else, and file names and error messages can hold any character. */
function toAscii(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00a0/g, ' ')
    .replace(/[^\t\n\r\x20-\x7e]/g, '?');
}

/** The browser and system, in words ("Chrome on Android"), not the whole
 * user-agent string: enough to reproduce, nothing that fingerprints. Order
 * matters: Edge and Opera also say Chrome, Chrome also says Safari, and
 * iPhones say "like Mac OS X". */
export function shortBrowser(userAgent: string): string {
  const browsers: [RegExp, string][] = [
    [/Edg\//, 'Edge'],
    [/OPR\//, 'Opera'],
    [/SamsungBrowser\//, 'Samsung Internet'],
    [/Firefox\/|FxiOS\//, 'Firefox'],
    [/Chrome\/|CriOS\//, 'Chrome'],
    [/Safari\//, 'Safari'],
  ];
  const systems: [RegExp, string][] = [
    [/Android/, 'Android'],
    [/iPhone|iPad|iPod/, 'iOS'],
    [/Windows/, 'Windows'],
    [/Mac OS X/, 'macOS'],
    [/CrOS/, 'ChromeOS'],
    [/Linux/, 'Linux'],
  ];
  const browser = browsers.find(([re]) => re.test(userAgent))?.[1];
  const system = systems.find(([re]) => re.test(userAgent))?.[1];
  if (browser === undefined) return system ?? 'an unknown browser';
  return system === undefined ? browser : `${browser} on ${system}`;
}

/** Longest report line: 20 of them stay well inside a GitHub URL even
 * once every character is percent-encoded. */
const MAX_LINE = 120;
const clip = (line: string) =>
  line.length > MAX_LINE ? `${line.slice(0, MAX_LINE - 3)}...` : line;

/** The report's text, as "See the report" shows it and the links carry it. */
export function buildReport(
  entries: readonly ReportEntry[],
  userAgent: string = typeof navigator === 'undefined'
    ? ''
    : navigator.userAgent,
): string {
  const shown = entries.slice(0, MAX_ENTRIES);
  const lines = [
    `Kardabra, ${shortBrowser(userAgent)}`,
    ...shown.map((e) => clip(`${e.fileName}: ${e.reason}`)),
  ];
  if (entries.length > shown.length) {
    lines.push(`and ${entries.length - shown.length} more files`);
  }
  return toAscii(lines.join('\n'));
}

/** A new issue on the "statement not read" form, its Details filled in. */
export function issueUrl(report: string): string {
  const query = new URLSearchParams({
    template: 'statement-not-read.yml',
    details: report,
  });
  return `${REPORT_REPO}/issues/new?${query}`;
}

/** An email to `address` with the report as its body. */
export function emailUrl(address: string, report: string): string {
  // mailto wants %20, not +, for spaces: URLSearchParams won't do.
  const subject = encodeURIComponent('Kardabra couldn’t read a statement');
  return `mailto:${address}?subject=${subject}&body=${encodeURIComponent(report)}`;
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

/** What went wrong, in the report's few words. */
const REASONS: Partial<Record<StatementErrorKind, string>> = {
  'no-table': 'no transaction table found',
  'unrecognised-date': 'a date in an unknown format',
  'no-summary': 'no statement date, due date, or total',
};

/** The plan's files Kardabra genuinely couldn't read, as report entries. */
export function reportEntriesFor(outcomes: FileOutcome[]): ReportEntry[] {
  return outcomes.flatMap((outcome): ReportEntry[] => {
    if (outcome.kind === 'failed') {
      return [{ fileName: outcome.fileName, reason: outcome.message }];
    }
    if (
      outcome.kind === 'rejected' &&
      !UNDERSTOOD_REJECTIONS.includes(outcome.errorKind)
    ) {
      return [
        {
          fileName: outcome.fileName,
          reason: REASONS[outcome.errorKind] ?? outcome.errorKind,
        },
      ];
    }
    return [];
  });
}
