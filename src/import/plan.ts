/**
 * Planning an import: decide, per file, what WOULD happen — new statement,
 * duplicate, rejected, failed — without writing anything. Pure, so it is
 * tested with plain inputs and no database; commit.ts does the writing.
 * The UI asks only what the plan says is needed (a due day the statement
 * doesn't print), never more.
 *
 * Error containment: one ParseResult in, one FileOutcome out. A
 * StatementError is an expected rejection (wrong statement type,
 * unreadable layout) and any other error is a per-file 'failed' outcome —
 * neither aborts the batch.
 */

import type {
  ParsedStatement,
  PdfPage,
  StatementErrorKind,
  Transaction,
} from '../parser';
import { StatementError } from '../parser';
import type { CardRecord, StatementRecord } from '../db/schema';
import { statementFingerprint } from '../lib/txnId';
import { confirmedIssuer } from '../lib/bankDetect';

/** One file's parse outcome, as the caller (which actually calls
 * `parseStatementBytes` inside a try/catch) hands it to `planImport`.
 * `fileName` is hoisted out to this wrapper rather than left inside
 * `ParsedStatement` because the error branch has no `ParsedStatement` at
 * all — parsing itself is what failed. */
export type ParseResult =
  | { fileName: string; parsed: ParsedStatement }
  /** `pages`: the text read from a PDF Kardabra then couldn't parse, kept
   * for "Report this problem" to make an anonymized layout copy from. */
  | { fileName: string; error: unknown; pages?: PdfPage[] };

/** Which card a statement belongs to — either a card already in the
 * database, or one that doesn't exist yet and needs a nickname from the
 * user before `commitImport` can create it. */
export type CardRef =
  | { kind: 'existing'; cardId: string; nickname: string }
  | { kind: 'new'; last4: string | null; suggestedNickname: string };

export type FileOutcome =
  | {
      kind: 'new-statement';
      parsed: ParsedStatement;
      period: string;
      cardRef: CardRef;
      needsDueDay: boolean;
    }
  | {
      // A superseding duplicate still has to be *written* by commitImport,
      // which needs the actual parsed data to write — `parsed` is carried
      // here for that reason, not just for display.
      kind: 'duplicate';
      fileName: string;
      parsed: ParsedStatement;
      period: string;
      cardRef: CardRef;
      existingTxnCount: number;
      newTxnCount: number;
      supersedes: boolean;
      /** The same file as the stored one (identical transactions): its cycle
       * is re-derived so improved derivation logic heals old data. A
       * different, thinner file never touches the stored month. */
      refreshes: boolean;
      /** The stored statement this one would replace — its summary fields
       * fill any the new file lacks, so a supersede never loses a total. */
      previous?: StatementRecord;
      /** Lost to a fuller file for the same card and month in this batch. */
      inBatch?: boolean;
    }
  | {
      kind: 'rejected';
      fileName: string;
      errorKind: StatementErrorKind;
      advice: string;
    }
  | { kind: 'failed'; fileName: string; message: string }; // unexpected error — per-file, never aborts the batch

/**
 * Stable key identifying "which card a piece of user input is about".
 *
 * For an existing card this is just its `cardId`. A *new* card has no id
 * yet at plan time (commitImport only mints one when it actually creates
 * the row) — so nicknames/dueDays have to be collected against something
 * else. `last4` is that something else when it's known (and is exactly
 * the value `planImport`'s batch dedupe already keys new cards by, so two
 * files needing the same new card share one key and the UI asks once).
 * When `last4` is null there's nothing to dedupe against (see
 * `planImport`'s header comment on why null-last4 cards are never
 * merged), so the introducing file's own name stands in as a key: unique
 * within one batch, because import/read.ts uniqueFileNames makes it so.
 */
/** A card assignment's value meaning "this file is a card not yet in
 * Kardabra" (any other value is an existing card's id). */
export const NEW_CARD = 'new';

export function cardInputKey(cardRef: CardRef, fileName: string): string {
  if (cardRef.kind === 'existing') return cardRef.cardId;
  return cardRef.last4 ?? `new:${fileName}`;
}

/** ISO date of the latest transaction, or null if there are none — the
 * fallback period marker when a statement has no statement date at all. */
export function maxTransactionDateISO(
  transactions: Transaction[],
): string | null {
  if (transactions.length === 0) return null;
  let max = transactions[0].dateISO;
  for (const txn of transactions) {
    if (txn.dateISO > max) max = txn.dateISO;
  }
  return max;
}

/**
 * The billing period ('YYYY-MM') a parsed statement belongs to.
 *
 * The statement's own `statementDateISO`, when present, wins over
 * inferring a period from transaction dates. A statement's dateline
 * is the truer period marker — e.g. a statement dated 2025-10-31 covering
 * transactions from late September through late October unambiguously
 * belongs to the October cycle by the bank's own accounting, regardless of
 * which month most of its transactions happen to fall in. Transactions are
 * only the fallback for statements with no recovered statement date at
 * all (ICICI's summary sometimes lacks one — see summary.test.ts).
 *
 * Returns null when neither is available (no statement date and no
 * transactions) — there is no period to assign, so the caller has to
 * treat this as a failed file rather than guess.
 */
function periodOf(
  parsed: ParsedStatement,
  /** The card's statement day, when known: an undated statement's last row
   * then names its cycle, not just its calendar month. */
  statementDay: number | null,
): string | null {
  const statementDateISO = parsed.summary.statementDateISO;
  if (statementDateISO !== undefined) return statementDateISO.slice(0, 7);
  const maxTxnDateISO = maxTransactionDateISO(parsed.transactions);
  return maxTxnDateISO === null
    ? null
    : cyclePeriod(maxTxnDateISO, statementDay);
}

/**
 * Match a parsed statement's card to an existing card by last4, or plan a
 * new one. `newCardsByLast4` is the batch-level dedupe: two files in the
 * same `planImport` call that share a non-null last4 not yet in the
 * database must resolve to the *same* 'new' CardRef object, so the plan
 * only asks the user for one nickname even though several statements need
 * that card to exist. A null last4 is never deduped this way — nothing
 * distinguishes one statement with an unrecoverable card number from
 * another, so each becomes its own 'new' CardRef.
 */
function resolveCardRef(
  parsed: ParsedStatement,
  period: string,
  existingCards: CardRecord[],
  existingStatements: StatementRecord[],
  newCardsByLast4: Map<string, CardRef>,
  /** The user's answer to "Which card is this?", when given: an existing
   * card's id or NEW_CARD. It overrides every automatic match. */
  assignment?: string,
): CardRef {
  const { last4 } = parsed;
  const issuer = confirmedIssuer(parsed);
  const assigned =
    assignment === undefined || assignment === NEW_CARD
      ? undefined
      : existingCards.find((card) => card.id === assignment);
  if (assigned !== undefined) {
    return {
      kind: 'existing',
      cardId: assigned.id,
      nickname: assigned.nickname,
    };
  }
  const automatic = assignment !== NEW_CARD;
  // The same file imported again belongs to the card it went to last time —
  // the only way to recognise a statement whose card number is unreadable.
  if (automatic && parsed.transactions.length > 0) {
    const fingerprint = statementFingerprint(parsed.transactions);
    const same = existingStatements.find(
      (s) => s.period === period && s.fingerprint === fingerprint,
    );
    const card = same && existingCards.find((c) => c.id === same.cardId);
    if (card !== undefined) {
      return { kind: 'existing', cardId: card.id, nickname: card.nickname };
    }
  }

  if (last4 === null) {
    // No number to name it by: the issuer, when the statement itself names
    // one. Never a placeholder like "New card", which reads as unfinished
    // on the dashboard, and never a file-name guess (review shows that as
    // "likely …" beside the name instead).
    return {
      kind: 'new',
      last4: null,
      suggestedNickname: issuer ? `${issuer} card` : 'Unnamed card',
    };
  }

  const existing = automatic
    ? existingCards.find((card) => card.last4 === last4)
    : undefined;
  if (existing !== undefined) {
    return {
      kind: 'existing',
      cardId: existing.id,
      nickname: existing.nickname,
    };
  }

  const alreadyPlanned = newCardsByLast4.get(last4);
  if (alreadyPlanned !== undefined) return alreadyPlanned;

  const fresh: CardRef = {
    kind: 'new',
    last4,
    suggestedNickname: `${issuer ?? 'Card'} ····${last4.replace(/X/g, '')}`,
  };
  newCardsByLast4.set(last4, fresh);
  return fresh;
}

function outcomeForError(fileName: string, error: unknown): FileOutcome {
  if (error instanceof StatementError) {
    return {
      kind: 'rejected',
      fileName,
      errorKind: error.kind,
      advice: error.advice,
    };
  }
  // Not a StatementError: an unrecognised failure mode (a real bug, most
  // likely), but still contained to this one file — see this module's
  // header comment on error containment.
  const message = error instanceof Error ? error.message : String(error);
  return { kind: 'failed', fileName, message };
}

function planOneFile(
  parsed: ParsedStatement,
  period: string,
  existingCards: CardRecord[],
  existingStatements: StatementRecord[],
  newCardsByLast4: Map<string, CardRef>,
  assignment: string | undefined,
): FileOutcome {
  const cardRef = resolveCardRef(
    parsed,
    period,
    existingCards,
    existingStatements,
    newCardsByLast4,
    assignment,
  );
  // A brand-new card can't already have a statement for this period —
  // duplicate detection only makes sense against a card that already
  // exists in the database.
  const existingStatement =
    cardRef.kind === 'existing'
      ? existingStatements.find(
          (s) => s.cardId === cardRef.cardId && s.period === period,
        )
      : undefined;

  if (existingStatement !== undefined) {
    const dated = parsed.summary.statementDateISO !== undefined;
    const storedDated = existingStatement.statementDateISO !== undefined;
    // A dated statement always replaces one without a date; one without a
    // date never replaces a dated one ("more rows" may be another cycle's).
    // Otherwise keep-fullest: strictly more rows wins.
    const supersedes =
      (dated && !storedDated) ||
      (parsed.transactions.length > existingStatement.txnCount &&
        (dated || !storedDated));
    return {
      kind: 'duplicate',
      fileName: parsed.fileName,
      parsed,
      period,
      cardRef,
      previous: existingStatement,
      existingTxnCount: existingStatement.txnCount,
      newTxnCount: parsed.transactions.length,
      supersedes,
      refreshes:
        existingStatement.fingerprint ===
        statementFingerprint(parsed.transactions),
    };
  }

  const existingCard =
    cardRef.kind === 'existing'
      ? existingCards.find((card) => card.id === cardRef.cardId)
      : undefined;
  // The statement's own due date is used when it prints one; the due day is
  // asked only as the fallback — no printed date and none stored for the card.
  const needsDueDay =
    parsed.summary.paymentDueDateISO === undefined &&
    (cardRef.kind === 'new' || existingCard?.dueDay === undefined);

  return { kind: 'new-statement', parsed, period, cardRef, needsDueDay };
}

/** The day of the month the card's statements are made: the most common
 * day among its statement dates, the later on a tie — so a February
 * statement on the 28th, or one moved by a holiday, doesn't redefine a
 * card that bills on the 30th. Null when no statement says. */
export function statementDayOf(
  statementDates: readonly (string | undefined)[],
): number | null {
  const counts = new Map<number, number>();
  for (const d of statementDates) {
    if (d === undefined) continue;
    const day = Number(d.slice(8, 10));
    counts.set(day, (counts.get(day) ?? 0) + 1);
  }
  let best: number | null = null;
  for (const [day, n] of counts) {
    const bestN = best === null ? 0 : counts.get(best)!;
    if (n > bestN || (n === bestN && day > best!)) best = day;
  }
  return best;
}

/** The billing period ('YYYY-MM') a transaction on `dateISO` falls in: the
 * month of the first statement date on or after it. A day past the month's
 * end (statements on the 31st) is the month's last day. With no known
 * statement day, the calendar month stands in. */
export function cyclePeriod(
  dateISO: string,
  statementDay: number | null,
): string {
  const month = dateISO.slice(0, 7);
  if (statementDay === null) return month;
  const [y, m, d] = dateISO.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (d <= Math.min(statementDay, daysInMonth)) return month;
  const next = new Date(Date.UTC(y, m, 1)); // month index m = next month
  return next.toISOString().slice(0, 7);
}

/** The statement day to file an undated statement by: its card's, from
 * stored statements (the card the user picked, or the one its number
 * matches), else from a statement for the same number in this batch. */
function statementDayFor(
  parsed: ParsedStatement,
  assignment: string | undefined,
  existingCards: CardRecord[],
  existingStatements: StatementRecord[],
  batch: readonly ParsedStatement[],
): number | null {
  const card =
    existingCards.find((c) => c.id === assignment) ??
    (parsed.last4 === null || assignment === NEW_CARD
      ? undefined
      : existingCards.find((c) => c.last4 === parsed.last4));
  const stored =
    card === undefined
      ? []
      : existingStatements
          .filter((s) => s.cardId === card.id)
          .map((s) => s.statementDateISO);
  const inBatch =
    parsed.last4 === null
      ? []
      : batch
          .filter((b) => b.last4 === parsed.last4)
          .map((b) => b.summary.statementDateISO);
  return statementDayOf(stored) ?? statementDayOf(inBatch);
}

/**
 * Plan a batch import: decide, per file, what would happen without
 * writing anything. Pure function — same inputs always produce the same
 * outcomes, which is what makes it testable without a database at all.
 */
export function planImport(
  parseResults: ParseResult[],
  existingCards: CardRecord[],
  existingStatements: StatementRecord[],
  /** File name → the user's "Which card is this?" answer (card id or
   * NEW_CARD); see review.ts cardQuestion. */
  assignments: ReadonlyMap<string, string> = new Map(),
): FileOutcome[] {
  const newCardsByLast4 = new Map<string, CardRef>();
  const outcomes: FileOutcome[] = [];
  const batch = parseResults.flatMap((r) => ('parsed' in r ? [r.parsed] : []));

  for (const result of parseResults) {
    if ('error' in result) {
      outcomes.push(outcomeForError(result.fileName, result.error));
      continue;
    }
    const { parsed, fileName } = result;
    if (hasNoSummary(parsed) && parsed.transactions.length > 0) {
      outcomes.push(noSummary(fileName));
      continue;
    }
    const assignment = assignments.get(fileName);
    const day = statementDayFor(
      parsed,
      assignment,
      existingCards,
      existingStatements,
      batch,
    );
    const period = periodOf(parsed, day);
    if (period === null) {
      outcomes.push({
        kind: 'failed',
        fileName,
        message:
          'could not determine the statement period: no statement date was recovered and the file has no transactions to infer one from',
      });
      continue;
    }
    outcomes.push(
      planOneFile(
        parsed,
        period,
        existingCards,
        existingStatements,
        newCardsByLast4,
        assignment,
      ),
    );
  }

  return keepFullestInBatch(outcomes);
}

/** A statement prints at least one of its statement date, due date and
 * total. A file with none of them is a transaction download or a layout
 * whose summary wasn't read; either way its rows can't be filed under a
 * billing month, so it is turned away rather than guessed at. */
function hasNoSummary(parsed: ParsedStatement): boolean {
  const { statementDateISO, paymentDueDateISO, totalDue } = parsed.summary;
  return (
    statementDateISO === undefined &&
    paymentDueDateISO === undefined &&
    totalDue === undefined
  );
}

function noSummary(fileName: string): FileOutcome {
  return {
    kind: 'rejected',
    fileName,
    errorKind: 'no-summary',
    advice:
      'Kardabra found transactions but no statement date, due date, or total. Make sure you are uploading the monthly statement PDF.',
  };
}

/** Two statement files in one batch for the same card and month: only the
 * one with the most transactions is written (keep-fullest, ties to the
 * first; a dated statement beats an undated one); the
 * rest become non-writing duplicates. Without this both would be written and
 * the later one would win regardless of which was more complete. */
function keepFullestInBatch(outcomes: FileOutcome[]): FileOutcome[] {
  const winners = new Map<string, number>(); // group key -> outcome index
  const groupKey = (o: FileOutcome): string | null => {
    if (o.kind === 'new-statement') {
      return `${cardInputKey(o.cardRef, o.parsed.fileName)}|${o.period}`;
    }
    // A refresh re-derives the stored month, so it competes too: alongside
    // a fuller superseding file it must lose, or it would re-apply the old
    // file's totals after the new one was written.
    if (o.kind === 'duplicate' && (o.supersedes || o.refreshes)) {
      return `${cardInputKey(o.cardRef, o.fileName)}|${o.period}`;
    }
    return null;
  };
  const count = (o: FileOutcome): number =>
    o.kind === 'new-statement' || o.kind === 'duplicate'
      ? o.parsed.transactions.length
      : 0;
  // For the same month a dated statement beats one without a date,
  // however many rows.
  const rank = (o: FileOutcome): number =>
    (o.kind === 'new-statement' || o.kind === 'duplicate') &&
    o.parsed.summary.statementDateISO !== undefined
      ? 1
      : 0;
  const fuller = (o: FileOutcome, than: FileOutcome): boolean =>
    rank(o) !== rank(than) ? rank(o) > rank(than) : count(o) > count(than);

  outcomes.forEach((o, i) => {
    const key = groupKey(o);
    if (key === null) return;
    const best = winners.get(key);
    if (best === undefined || fuller(o, outcomes[best])) {
      winners.set(key, i);
    }
  });

  return outcomes.map((o, i) => {
    const key = groupKey(o);
    if (key === null || winners.get(key) === i) return o;
    if (o.kind !== 'new-statement' && o.kind !== 'duplicate') return o;
    const kept = outcomes[winners.get(key)!];
    return {
      kind: 'duplicate',
      fileName: o.parsed.fileName,
      parsed: o.parsed,
      period: o.period,
      cardRef: o.cardRef,
      existingTxnCount: count(kept),
      newTxnCount: count(o),
      supersedes: false,
      refreshes: false,
      inBatch: true,
    };
  });
}
