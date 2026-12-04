import { useEffect, useId, useRef, useState } from 'react';
import { NEW_CARD, type FileOutcome } from '../import/plan';
import type { CardRecord } from '../db/schema';
import type { CommitUserInput } from '../import/commit';
import { buildFeedbackReport, feedbackEntriesFor } from '../import/feedback';
import {
  cardQuestions,
  importCount,
  issuerHint,
  outcomeFileName,
  planIsComplete,
  questionOwners,
  reviewGroups,
  suggestedName,
  type ReviewGroup,
} from '../import/review';
import { formatDateLabel, isValidDueDay, periodAxisLabel } from '../lib/dates';
import { XIcon } from './icons';

interface ImportReviewProps {
  outcomes: FileOutcome[];
  inputs: CommitUserInput;
  /** Existing cards, for "Which card is this?". */
  cards: CardRecord[];
  /** File name → chosen card id or NEW_CARD. */
  assignments: ReadonlyMap<string, string>;
  committing: boolean;
  commitError?: string;
  onNickname: (key: string, value: string) => void;
  /** null when the box was emptied — "no answer yet", not day 0. */
  onDueDay: (key: string, value: number | null) => void;
  onAssign: (fileName: string, choice: string) => void;
  onRemove: (fileName: string) => void;
  onCancel: () => void;
  onCommit: () => void;
}

/** Above this many statements, card groups start collapsed (unless they
 * ask something) so a big batch reads as a handful of cards. */
const COLLAPSE_ABOVE = 8;

/** What will happen to each dropped file, grouped by card, and the few
 * answers the plan needs before anything is written. Nothing is saved
 * until Import is pressed — the page says so, and the button stays in view. */
function ImportReview({
  outcomes,
  inputs,
  cards,
  assignments,
  committing,
  commitError,
  onNickname,
  onDueDay,
  onAssign,
  onRemove,
  onCancel,
  onCommit,
}: ImportReviewProps) {
  const [showMissing, setShowMissing] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Removing a file unmounts its focused button: once the plan without it
  // renders, focus the next visible file's Remove (else the previous one),
  // or <main>. Waits for the removed row to be gone, so a replan from
  // something else (or a removal that failed) never moves focus.
  const focusAfterRemove = useRef<{ removed: string; next: string } | null>(
    null,
  );
  const removeButton = (fileName: string) =>
    rootRef.current?.querySelector<HTMLElement>(
      `[data-remove="${CSS.escape(fileName)}"]`,
    );
  useEffect(() => {
    const pending = focusAfterRemove.current;
    if (pending === null || removeButton(pending.removed)) return;
    focusAfterRemove.current = null;
    const next = removeButton(pending.next);
    next?.focus();
    if (next === undefined || next === null || document.activeElement !== next)
      document.querySelector<HTMLElement>('main')?.focus();
  }, [outcomes]);
  function handleRemove(fileName: string) {
    // Skips buttons in a collapsed list: they can't take focus.
    const buttons = [
      ...(rootRef.current?.querySelectorAll<HTMLElement>('[data-remove]') ??
        []),
    ].filter(
      (b) => b.dataset.remove === fileName || !b.closest('details:not([open])'),
    );
    const at = buttons.findIndex((b) => b.dataset.remove === fileName);
    focusAfterRemove.current = {
      removed: fileName,
      next: (buttons[at + 1] ?? buttons[at - 1])?.dataset.remove ?? '',
    };
    onRemove(fileName);
  }
  const owners = questionOwners(outcomes);
  const { groups, unreadable } = reviewGroups(outcomes);
  const feedbackEntries = feedbackEntriesFor(outcomes);
  const count = importCount(outcomes);
  const questions = cardQuestions(outcomes, cards, assignments);
  const unansweredCards = [...questions.keys()].filter(
    (fileName) => !assignments.has(fileName),
  ).length;
  const complete = planIsComplete(outcomes, inputs) && unansweredCards === 0;
  const statementRows = groups.reduce((n, g) => n + g.outcomes.length, 0);

  function handleImport() {
    if (!complete) {
      // Keep the button usable and say what's missing, rather than a
      // silently disabled button.
      setShowMissing(true);
      requestAnimationFrame(() => {
        const field = listRef.current?.querySelector<HTMLElement>(
          '[aria-invalid="true"]',
        );
        // It may sit in a statement list the user collapsed.
        const list = field?.closest('details');
        if (list) list.open = true;
        field?.focus();
      });
      return;
    }
    onCommit();
  }

  function downloadReport() {
    const blob = new Blob([buildFeedbackReport(feedbackEntries)], {
      type: 'text/plain',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'kardabra-unreadable-statements.txt';
    link.click();
    // Revoked later, as for backups and exports: some browsers start the
    // download after click() returns.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }

  // A due day is asked only once the file's card is known: choosing an
  // existing card can make the question go away.
  const missingCards = groups.filter(
    (g) =>
      !hasPendingCard(g, questions, assignments) &&
      g.outcomes.some(
        (o) =>
          o.kind === 'new-statement' &&
          owners.dueDay.has(o.parsed.fileName) &&
          !isValidDueDay(inputs.dueDays.get(g.key) ?? 0),
      ),
  ).length;

  // New cards first (to be named and answered), then cards already on the
  // dashboard. Only that split, so answering a question never moves a
  // group out from under the user.
  const rank = (g: ReviewGroup) => (g.cardRef.kind === 'new' ? 0 : 1);
  const orderedGroups = groups
    .map((group, index) => ({ group, index }))
    .sort((a, b) => rank(a.group) - rank(b.group) || a.index - b.index)
    .map(({ group }) => group);

  return (
    <div className="review" ref={rootRef}>
      <p className="lede">
        Nothing is saved until you press Import. Remove anything you don’t want.
      </p>

      <div ref={listRef}>
        {orderedGroups.map((group) => (
          <CardGroup
            key={group.key}
            group={group}
            inputs={inputs}
            owners={owners}
            showMissing={showMissing}
            questions={questions}
            assignments={assignments}
            onAssign={onAssign}
            collapsed={statementRows > COLLAPSE_ABOVE}
            // Outlining new cards only means something beside existing ones.
            outlineNew={groups.some((g) => g.cardRef.kind === 'existing')}
            disabled={committing}
            onNickname={onNickname}
            onDueDay={onDueDay}
            onRemove={handleRemove}
          />
        ))}
      </div>

      {unreadable.length > 0 && (
        <section className="review-group">
          <h2 className="review-group-title review-group-heading">
            Couldn’t read{' '}
            {unreadable.length === 1 ? 'this file' : 'these files'}
          </h2>
          <ul className="plan-list">
            {unreadable.map((outcome) => (
              <li key={outcome.fileName} className="plan-row">
                <div className="plan-row-main">
                  <div className="plan-row-file">{outcome.fileName}</div>
                  <div className="plan-row-details">
                    {outcome.kind === 'rejected'
                      ? outcome.advice
                      : outcome.message}
                  </div>
                </div>
                <RemoveButton
                  fileName={outcome.fileName}
                  disabled={committing}
                  onRemove={handleRemove}
                />
              </li>
            ))}
          </ul>
          {feedbackEntries.length > 0 && (
            <div className="report-offer">
              <p className="muted">
                A local report can help add support for{' '}
                {feedbackEntries.length === 1 ? 'this file' : 'these files'}. It
                holds file names and what went wrong, with no preview of any
                file, stays on your device, and is yours to review before
                sharing. To share a statement’s layout, anonymize it first: see{' '}
                <a
                  href="https://github.com/soomoh/kardabra/blob/main/CONTRIBUTING.md#supporting-a-new-statement-format"
                  target="_blank"
                  rel="noreferrer"
                >
                  supporting a new statement format
                </a>
                .
              </p>
              <button onClick={downloadReport}>Download report</button>
            </div>
          )}
        </section>
      )}

      <div className="review-actions">
        {!committing && commitError !== undefined && (
          <p className="error-text" role="alert">
            Import failed: {commitError}
          </p>
        )}
        {showMissing && !complete && (
          <p className="error-text" role="alert">
            {missingText(unansweredCards, missingCards)}
          </p>
        )}
        <div className="review-buttons">
          <button onClick={onCancel} disabled={committing}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={count === 0 ? onCommit : handleImport}
            disabled={committing}
          >
            {committing
              ? 'Importing…'
              : count === 0
                ? 'Done'
                : `Import ${count === 1 ? '1 statement' : `${count} statements`}`}
          </button>
        </div>
        {/* A disabled button's new label isn't announced; this is. */}
        <p role="status" className="visually-hidden">
          {committing ? 'Importing your statements…' : ''}
        </p>
      </div>
    </div>
  );
}

/** One card: always visible, its name (with a name field in plain view for
 * a new card, no need to open the list), the bank when it can be told, and
 * any answer the card needs; then its statements in a list that a big batch
 * starts collapsed. */
function CardGroup({
  group,
  inputs,
  owners,
  showMissing,
  questions,
  assignments,
  onAssign,
  collapsed,
  outlineNew,
  disabled,
  onNickname,
  onDueDay,
  onRemove,
}: {
  group: ReviewGroup;
  inputs: CommitUserInput;
  owners: ReturnType<typeof questionOwners>;
  showMissing: boolean;
  questions: ReturnType<typeof cardQuestions>;
  assignments: ReadonlyMap<string, string>;
  onAssign: (fileName: string, choice: string) => void;
  collapsed: boolean;
  outlineNew: boolean;
  disabled: boolean;
  onNickname: (key: string, value: string) => void;
  onDueDay: (key: string, value: number | null) => void;
  onRemove: (fileName: string) => void;
}) {
  const { key, cardRef } = group;
  const first = group.outcomes[0];
  // Name and due day wait until the card is known: picking an existing
  // card makes both irrelevant.
  const pendingCard = hasPendingCard(group, questions, assignments);
  const asksName =
    !pendingCard &&
    group.outcomes.some(
      (o) => o.kind === 'new-statement' && owners.name.has(o.parsed.fileName),
    );
  const asksDueDay =
    !pendingCard &&
    group.outcomes.some(
      (o) => o.kind === 'new-statement' && owners.dueDay.has(o.parsed.fileName),
    );
  const suggestion = suggestedName(first);
  const typedName = inputs.nicknames.get(key)?.trim();
  const title = pendingCard
    ? 'Which card?'
    : cardRef.kind === 'existing'
      ? cardRef.nickname
      : typedName || suggestion || 'New card';
  const dueDay = inputs.dueDays.get(key);
  const dueHintId = useId();
  const nameHintId = useId();
  const nameInputId = useId();
  const dueDayInvalid =
    (dueDay !== undefined && !isValidDueDay(dueDay)) ||
    (showMissing && dueDay === undefined);

  const hint =
    cardRef.kind === 'new' && !pendingCard ? issuerHint(first) : null;
  const [listOpen, setListOpen] = useState(!collapsed || pendingCard);
  const [askedBefore, setAskedBefore] = useState(pendingCard);
  if (pendingCard !== askedBefore) {
    setAskedBefore(pendingCard);
    if (pendingCard) setListOpen(true);
  }

  const statements =
    group.toImport === 0
      ? `${group.outcomes.length === 1 ? '1 statement' : `${group.outcomes.length} statements`}, already imported`
      : `${group.toImport === 1 ? '1 statement' : `${group.toImport} statements`} to import`;

  return (
    <section
      className={
        outlineNew && cardRef.kind === 'new' && !pendingCard
          ? 'review-group is-new'
          : 'review-group'
      }
    >
      <div className="review-group-head">
        <h2 className="review-group-title">{title}</h2>
        {cardRef.kind === 'new' && !pendingCard && (
          <span className="badge badge-attention">New card</span>
        )}
      </div>
      {/* A new card is named here, in plain view: the one moment it can be
          named before it lands on the dashboard. Optional: blank keeps the
          suggestion. */}
      {asksName && (
        <div className="field name-field">
          <label htmlFor={nameInputId}>Name</label>
          <input
            id={nameInputId}
            type="text"
            value={inputs.nicknames.get(key) ?? ''}
            onChange={(e) => onNickname(key, e.target.value)}
            placeholder={suggestion}
            aria-describedby={nameHintId}
            disabled={disabled}
          />
          <span id={nameHintId} className="field-hint">
            {hint !== null &&
              (hint.startsWith('likely ')
                ? `Likely ${hint.slice('likely '.length)}, from the file name. `
                : `The statement says ${hint}. `)}
            Leave blank to use “{suggestion}”.
          </span>
        </div>
      )}

      {asksDueDay && (
        <div className="callout">
          <label className="field">
            Due day of the month
            <input
              type="number"
              inputMode="numeric"
              min={1}
              max={31}
              step={1}
              className="input-short"
              value={dueDay ?? ''}
              onChange={(e) =>
                onDueDay(
                  key,
                  e.target.value === '' ? null : Number(e.target.value),
                )
              }
              aria-invalid={dueDayInvalid}
              aria-describedby={dueHintId}
              disabled={disabled}
            />
            <span
              id={dueHintId}
              className={dueDayInvalid ? 'field-hint error-text' : 'field-hint'}
            >
              {dueDay !== undefined && !isValidDueDay(dueDay)
                ? 'Enter a day from 1 to 31.'
                : 'This statement doesn’t print a due date. Which day of the month is the bill due?'}
            </span>
          </label>
        </div>
      )}

      {/* "Which card is this?" lives on a statement row, so the list opens
          while a file waits for it. */}
      <details
        className="review-statements"
        open={listOpen}
        onToggle={(e) => setListOpen(e.currentTarget.open)}
      >
        <summary>{statements}</summary>
        <ul className="plan-list">
          {group.outcomes.map((outcome, index) => {
            const fileName = outcomeFileName(outcome);
            // An export cut into months shows a row per month; the file's
            // Remove and "Which card is this?" go on its first row only.
            const firstOfFile = !group.outcomes
              .slice(0, index)
              .some((o) => outcomeFileName(o) === fileName);
            const { month, year } = periodAxisLabel(outcome.period);
            const due = outcome.parsed.summary.paymentDueDateISO;
            return (
              <li
                key={`${fileName}|${outcome.period}`}
                className={
                  importCount([outcome]) === 0 ? 'plan-row skipped' : 'plan-row'
                }
              >
                <div className="plan-row-main">
                  <div className="plan-row-file">
                    {month} {year}
                  </div>
                  <div className="plan-row-details">
                    <span>{fileName}</span>
                    <span>
                      {outcome.parsed.transactions.length}{' '}
                      {outcome.parsed.transactions.length === 1
                        ? 'transaction'
                        : 'transactions'}
                    </span>
                    {due !== undefined && (
                      <span>due {formatDateLabel(due)}</span>
                    )}
                    {outcome.kind === 'duplicate' && (
                      <span className="badge">{duplicateLabel(outcome)}</span>
                    )}
                  </div>
                  {outcome.alreadyImported !== undefined &&
                    (outcome.kind === 'new-statement' ||
                      outcome.adds !== undefined) && (
                      <p className="plan-row-note">
                        {leftOutNote(outcome.alreadyImported)}
                      </p>
                    )}
                  {outcome.kind === 'duplicate' &&
                    outcome.notAdded !== undefined && (
                      <p className="plan-row-note">
                        {notAddedNote(
                          outcome.notAdded,
                          outcome.alreadyIn ??
                            `your ${monthLabel(outcome.period)} statement (${outcome.previous?.fileName ?? ''})`,
                        )}
                      </p>
                    )}
                  {outcome.trims !== undefined && (
                    <p className="plan-row-note">{trimsNote(outcome.trims)}</p>
                  )}
                  {outcome.kind === 'duplicate' &&
                    outcome.exportRowsDropped !== undefined &&
                    outcome.previous !== undefined && (
                      <p className="plan-row-note">
                        {droppedNote(
                          outcome.previous.fileName,
                          outcome.exportRowsDropped,
                        )}
                      </p>
                    )}
                </div>
                {firstOfFile && (
                  <RemoveButton
                    fileName={fileName}
                    disabled={disabled}
                    onRemove={onRemove}
                  />
                )}
                {firstOfFile && questions.has(fileName) && (
                  <WhichCard
                    fileName={fileName}
                    last4={outcome.parsed.last4}
                    options={questions.get(fileName)!}
                    choice={assignments.get(fileName)}
                    showMissing={showMissing}
                    disabled={disabled}
                    onAssign={onAssign}
                  />
                )}
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}

/** "Which card is this?" for one file. A callout until answered (it must
 * be), then a plain field so the answer can still be changed. */
function WhichCard({
  fileName,
  last4,
  options,
  choice,
  showMissing,
  disabled,
  onAssign,
}: {
  fileName: string;
  last4: string | null;
  options: { cardId: string; nickname: string }[];
  choice: string | undefined;
  showMissing: boolean;
  disabled: boolean;
  onAssign: (fileName: string, choice: string) => void;
}) {
  const hintId = useId();
  return (
    <div
      className={choice === undefined ? 'row-question callout' : 'row-question'}
    >
      <label className="field">
        Which card is this?
        <select
          value={choice ?? ''}
          onChange={(e) => onAssign(fileName, e.target.value)}
          aria-invalid={showMissing && choice === undefined}
          aria-describedby={hintId}
          disabled={disabled}
        >
          <option value="" disabled>
            Choose a card…
          </option>
          {options.map((o) => (
            <option key={o.cardId} value={o.cardId}>
              {o.nickname}
            </option>
          ))}
          <option value={NEW_CARD}>A new card</option>
        </select>
        <span id={hintId} className="field-hint">
          {last4 === null
            ? 'This statement doesn’t show its card number.'
            : `Its card number ends in ${last4.replace(/X/gi, '')}, like more than one of your cards.`}
        </span>
      </label>
    </div>
  );
}

/** A file in this group still waits for "Which card is this?". */
function hasPendingCard(
  group: ReviewGroup,
  questions: ReturnType<typeof cardQuestions>,
  assignments: ReadonlyMap<string, string>,
): boolean {
  return group.outcomes.some((o) => {
    const fileName = outcomeFileName(o);
    return questions.has(fileName) && !assignments.has(fileName);
  });
}

/** What's still needed before Import can run, in one sentence. */
function missingText(cardsToChoose: number, dueDays: number): string {
  const parts: string[] = [];
  if (cardsToChoose > 0) {
    parts.push(
      `choose the card for ${cardsToChoose === 1 ? 'one statement' : `${cardsToChoose} statements`}`,
    );
  }
  if (dueDays > 0) {
    parts.push(
      `add the due day for ${dueDays === 1 ? 'one card' : `${dueDays} cards`}`,
    );
  }
  const sentence = parts.join(' and ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)} to import.`;
}

/** A piece of an export, some of whose rows are already stored. */
function leftOutNote(count: number): string {
  return `${count === 1 ? '1 transaction is' : `${count} transactions are`} already here, so ${count === 1 ? 'it was' : 'they were'} left out.`;
}

/** Export rows for a month whose statement doesn't hold them. */
function notAddedNote(count: number, statement: string): string {
  return `${count === 1 ? '1 transaction here isn’t' : `${count} transactions here aren’t`} in ${statement}, which covers this month, so ${count === 1 ? 'it wasn’t' : 'they weren’t'} added.`;
}

/** Exports that give this statement's rows up when it's imported. */
function trimsNote(trims: { period: string; fileName: string }[]): string {
  const names = trims
    .map((t) => `${t.fileName} (${monthLabel(t.period)})`)
    .join(', ');
  return `Some of these transactions are also in ${names}. They’ll be kept here only, so nothing is counted twice.`;
}

/** A statement replacing an export filed under the same month. */
function droppedNote(fileName: string, dropped: number): string {
  return `Replaces ${fileName}. ${dropped === 1 ? '1 of its transactions isn’t' : `${dropped} of its transactions aren’t`} in this statement and will be removed. If they belong to another month, that month’s statement brings them in.`;
}

function monthLabel(period: string): string {
  const { month, year } = periodAxisLabel(period);
  return year === '' ? month : `${month} ${year}`;
}

/** Plain words for why a file won't be written (or will replace one). */
function duplicateLabel(
  outcome: Extract<FileOutcome, { kind: 'duplicate' }>,
): string {
  if (outcome.alreadyIn !== undefined) return `Already in ${outcome.alreadyIn}`;
  if (outcome.adds !== undefined) {
    return `Adds ${outcome.adds} new ${outcome.adds === 1 ? 'transaction' : 'transactions'}`;
  }
  if (outcome.notAdded !== undefined) return 'This month’s statement is here';
  if (outcome.inBatch) return 'Same month as another file, so not added';
  if (outcome.supersedes) return 'Replaces the copy already here';
  return 'Already imported';
}

function RemoveButton({
  fileName,
  disabled,
  onRemove,
}: {
  fileName: string;
  disabled: boolean;
  onRemove: (fileName: string) => void;
}) {
  return (
    <button
      className="icon-button"
      aria-label={`Remove ${fileName}`}
      data-remove={fileName}
      title="Remove from this import"
      onClick={() => onRemove(fileName)}
      disabled={disabled}
    >
      <XIcon />
    </button>
  );
}

export default ImportReview;
