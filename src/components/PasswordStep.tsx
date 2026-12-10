import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { formatDobInput, parseDob } from '../lib/pdfPassword';
import {
  BANK_NAMES,
  bankFromFileName,
  statementsSummary,
} from '../lib/bankDetect';
import type { UnlockInput } from '../import/read';

interface PasswordStepProps {
  fileNames: string[];
  /** Attempts that left these files locked; 0 before the first. */
  failedAttempts: number;
  unlocking: boolean;
  /** Files tried so far while unlocking. */
  progress?: { done: number; total: number };
  /** `remember`: the user ticked "Remember", so passwords that work are
   * saved (encrypted) on the files' cards. */
  onUnlock: (input: UnlockInput, remember: boolean) => void;
  onSkip: () => void;
}

/**
 * Asked once per import for every locked PDF in the batch. First just name
 * and date of birth, which open most banks' statements; the card's last four
 * digits (SBI) are asked only for files still locked after that. Passwords
 * the user already knows go in one field, separated by spaces — each is tried
 * on every file, so nobody has to match passwords to files. (Cost, accepted
 * by the user: a password containing a space can't be entered.)
 *
 * What's typed lives only in this component's state: kept across the retry
 * so nothing is typed twice, gone when the step closes, never sent anywhere.
 * Only with "Remember" ticked (opt-in) is a password that worked kept, and
 * then encrypted — never the name or date of birth.
 */
function PasswordStep({
  fileNames,
  failedAttempts,
  unlocking,
  progress,
  onUnlock,
  onSkip,
}: PasswordStepProps) {
  const [name, setName] = useState('');
  const [dobText, setDobText] = useState('');
  const [last4Text, setLast4Text] = useState('');
  const [passwordText, setPasswordText] = useState('');
  const [wantsPasswords, setWantsPasswords] = useState(false);
  const [remember, setRemember] = useState(false);
  const last4Ref = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  // Revealing the field: focus it once it renders, so it is announced (the
  // revealing button itself unmounts).
  const focusPasswords = useRef(false);

  const retry = failedAttempts > 0;
  // Each failed attempt moves focus to the last-4 field, so the question is
  // noticed, not just appended below the fold. Keyed on the count, not a
  // flag: a second failure changes nothing else, and focus was on the
  // Unlock button, disabled while unlocking.
  useEffect(() => {
    if (failedAttempts > 0) last4Ref.current?.focus();
  }, [failedAttempts]);

  const dob = parseDob(dobText);
  const [dobLeft, setDobLeft] = useState(false);
  const dobInvalid = dobLeft && dobText.trim() !== '' && dob === null;
  const hasDetails = name.trim() !== '' && dob !== null;
  const typed = passwordText.split(/\s+/).filter((p) => p !== '');
  const canSubmit = !unlocking && (hasDetails || typed.length > 0);
  const showPasswords = retry || wantsPasswords;
  useEffect(() => {
    if (!focusPasswords.current) return;
    focusPasswords.current = false;
    passwordRef.current?.focus();
  }, [showPasswords]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    onUnlock(
      {
        details: hasDetails
          ? {
              name,
              dob,
              last4s: last4Text
                .split(/[\s,]+/)
                .filter((s) => /^\d{4}$/.test(s)),
            }
          : undefined,
        passwords: typed,
      },
      remember,
    );
  }

  const count = fileNames.length;
  return (
    <section className="panel unlock-panel">
      <details className="file-summary">
        <summary>
          {retry ? 'Still locked: ' : ''}
          {statementsSummary(fileNames)}
        </summary>
        <ul className="plain-list">
          {fileNames.map((fileName) => {
            const bank = bankFromFileName(fileName);
            return (
              <li key={fileName}>
                {fileName}
                {bank && <span className="muted"> ({BANK_NAMES[bank]})</span>}
              </li>
            );
          })}
        </ul>
      </details>
      <form className="password-form" onSubmit={submit}>
        <label>
          Name as on your card
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
        </label>
        <label>
          Date of birth
          <input
            type="text"
            inputMode="numeric"
            value={dobText}
            onChange={(e) =>
              setDobText(
                formatDobInput(
                  e.target.value,
                  e.target.value.length < dobText.length,
                ),
              )
            }
            // Judged once the field is left, not on the first keystroke.
            onBlur={() => setDobLeft(true)}
            aria-invalid={dobInvalid}
            aria-describedby={dobInvalid ? 'dob-error' : undefined}
            placeholder="DD/MM/YYYY"
            autoComplete="off"
          />
        </label>
        {/* Outside the label, so it isn't read as part of the field's name. */}
        {dobInvalid && (
          <p id="dob-error" className="error-text" role="alert">
            Use day, month, and year, for example 25/12/1990.
          </p>
        )}
        {retry && (
          <div className="callout">
            {/* Remounted per attempt, so the same words are announced again. */}
            <p role="alert" key={failedAttempts}>
              {count === 1 ? 'One file is' : `${count} files are`} still locked.
              Some banks also use your card’s last 4 digits in the password. Add
              them, or enter the password if you know it.
            </p>
            <label>
              Card’s last 4 digits
              <input
                ref={last4Ref}
                type="text"
                value={last4Text}
                onChange={(e) => setLast4Text(e.target.value)}
                placeholder="1234"
                aria-describedby="last4-hint"
                autoComplete="off"
              />
              <span id="last4-hint" className="field-hint">
                You can add the digits of multiple cards, separated by spaces.
              </span>
            </label>
          </div>
        )}
        {showPasswords ? (
          <label>
            Passwords you know
            <input
              ref={passwordRef}
              type="password"
              value={passwordText}
              onChange={(e) => setPasswordText(e.target.value)}
              aria-describedby="passwords-hint"
              autoComplete="off"
            />
            <span id="passwords-hint" className="field-hint">
              Separate them with spaces. These passwords are tried on every
              file.
            </span>
          </label>
        ) : (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              focusPasswords.current = true;
              setWantsPasswords(true);
            }}
          >
            Have the passwords? Enter them instead
          </button>
        )}
        <div className="remember">
          <input
            id="remember-passwords"
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            aria-describedby="remember-hint"
          />
          <div>
            <label htmlFor="remember-passwords">
              Remember passwords on this device
            </label>
            <p id="remember-hint" className="field-hint">
              Future statements for these cards will be automatically unlocked.
            </p>
          </div>
        </div>
        <div className="import-actions">
          <button
            type="submit"
            className="primary"
            disabled={!canSubmit}
            aria-describedby={
              canSubmit || unlocking ? undefined : 'unlock-needs'
            }
          >
            {unlocking ? unlockingLabel(progress) : 'Unlock'}
          </button>
          <button type="button" onClick={onSkip} disabled={unlocking}>
            Skip {count === 1 ? 'this file' : 'these files'}
          </button>
        </div>
        {/* A disabled button's new label isn't announced; this is, once
            (per-file counts would be read out one by one). */}
        <p role="status" className="visually-hidden">
          {unlocking ? 'Unlocking…' : ''}
        </p>
        {/* A disabled button says why. */}
        {!canSubmit && !unlocking && (
          <p id="unlock-needs" className="field-hint">
            Unlock needs your name and date of birth, or a password.
          </p>
        )}
      </form>
    </section>
  );
}

export default PasswordStep;

function unlockingLabel(progress?: { done: number; total: number }): string {
  return progress === undefined || progress.total < 2
    ? 'Unlocking…'
    : `Unlocking ${progress.done} of ${progress.total}…`;
}
