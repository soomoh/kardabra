import { useEffect, useState } from 'react';
import { useReportError } from '../db/DbProvider';
import type { CardRecord } from '../db/schema';
import { formatINR } from '../lib/money';
import { feeDiscrepancyNote } from '../lib/charges';
import { isValidDueDay } from '../lib/dates';
import { useReturnFocus } from './useReturnFocus';

type FeeType = 'NONE' | 'LTF' | 'FYF' | 'AMOUNT';

const SAVED_FOR_MS = 4000;

const feeAmountOf = (card: CardRecord) =>
  card.feeLabel?.type === 'AMOUNT' ? (card.feeLabel.amount ?? 0) : 0;

interface CardSettingsProps {
  card: CardRecord;
  /** Net annual fee charged in the trailing year (lib/charges.ts). */
  feeNet: number;
  /** Some statement printed no due date, so the due day decides it. */
  needsDueDay: boolean;
  onSave: (card: CardRecord) => Promise<void>;
  onSaveDueDay: (dueDay: number) => Promise<void>;
}

/** The card's due day and annual fee: one row each, label, value, and the
 * action on the right. Each saves on its own. */
function CardSettings({
  card,
  feeNet,
  needsDueDay,
  onSave,
  onSaveDueDay,
}: CardSettingsProps) {
  const reportError = useReportError();
  // null = showing the saved amount; a string = an edit in progress.
  const [feeAmountDraft, setFeeAmountDraft] = useState<string | null>(null);
  const [feeError, setFeeError] = useState<string | null>(null);
  const [dueDayDraft, setDueDayDraft] = useState<string | null>(null);
  const [dueDayError, setDueDayError] = useState<string | null>(null);
  const dueDayButton = useReturnFocus<HTMLButtonElement>(dueDayDraft !== null);
  const feeEditButton = useReturnFocus<HTMLButtonElement>(
    feeAmountDraft !== null,
  );

  const feeType: FeeType = card.feeLabel?.type ?? 'NONE';
  const discrepancy = feeDiscrepancyNote(card.feeLabel, feeNet);

  async function saveFeeLabel(feeLabel: CardRecord['feeLabel']) {
    // Delete the key rather than store `feeLabel: undefined`, so "not set"
    // is genuinely absent.
    const updated: CardRecord = { ...card };
    if (feeLabel === undefined) delete updated.feeLabel;
    else updated.feeLabel = feeLabel;
    await onSave(updated);
  }

  // A select saves as it changes: say so briefly, then get out of the way.
  const [feeSaved, setFeeSaved] = useState(false);
  useEffect(() => {
    if (!feeSaved) return;
    const timer = setTimeout(() => setFeeSaved(false), SAVED_FOR_MS);
    return () => clearTimeout(timer);
  }, [feeSaved]);

  async function handleFeeTypeChange(newType: FeeType) {
    setFeeSaved(false);
    if (newType === 'NONE') {
      await saveFeeLabel(undefined);
      setFeeAmountDraft(null);
    } else if (newType === 'AMOUNT') {
      // The amount box opens; "Saved." waits for its Save.
      const amount = feeAmountOf(card);
      await saveFeeLabel({ type: 'AMOUNT', amount });
      setFeeAmountDraft(String(amount));
      return;
    } else {
      await saveFeeLabel({ type: newType });
      setFeeAmountDraft(null);
    }
    setFeeSaved(true);
  }

  async function handleSaveFeeAmount() {
    if (feeAmountDraft === null) return;
    // Number('') is 0: an empty box must not silently save a ₹0 fee.
    const amount = feeAmountDraft.trim() === '' ? NaN : Number(feeAmountDraft);
    if (!Number.isFinite(amount) || amount < 0) {
      setFeeError('Enter the annual fee as an amount of 0 or more.');
      return;
    }
    setFeeError(null);
    await saveFeeLabel({ type: 'AMOUNT', amount });
    setFeeAmountDraft(null);
    setFeeSaved(true);
  }

  async function handleSaveDueDay() {
    if (dueDayDraft === null) return;
    const day = dueDayDraft.trim() === '' ? NaN : Number(dueDayDraft);
    if (!isValidDueDay(day)) {
      setDueDayError('Enter a day of the month, 1 to 31.');
      return;
    }
    setDueDayError(null);
    await onSaveDueDay(day);
    setDueDayDraft(null);
  }

  function cancelDueDay() {
    setDueDayDraft(null);
    setDueDayError(null);
  }

  const showDueDay = card.dueDay !== undefined || needsDueDay;

  return (
    <section className="panel settings" aria-label="Card settings">
      {dueDayDraft !== null ? (
        <div className="setting-row editing">
          <label htmlFor="due-day-input" className="setting-label">
            Due day
          </label>
          <div className="setting-edit">
            <input
              id="due-day-input"
              className="input-short"
              type="number"
              min={1}
              max={31}
              step={1}
              inputMode="numeric"
              value={dueDayDraft}
              onChange={(e) => {
                setDueDayDraft(e.target.value);
                setDueDayError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.preventDefault(); // see useReturnFocus
                if (e.key === 'Enter')
                  void handleSaveDueDay().catch(reportError);
                if (e.key === 'Escape') cancelDueDay();
              }}
              aria-invalid={dueDayError !== null}
              aria-describedby={
                dueDayError ? 'due-day-error due-day-hint' : 'due-day-hint'
              }
              autoFocus
            />
            <button
              className="primary"
              onClick={() => void handleSaveDueDay().catch(reportError)}
            >
              Save
            </button>
            <button onClick={cancelDueDay}>Cancel</button>
          </div>
          <p id="due-day-hint" className="muted setting-hint">
            Used when a statement doesn’t print its due date.
          </p>
          {dueDayError && (
            <p id="due-day-error" className="error-text" role="alert">
              {dueDayError}
            </p>
          )}
        </div>
      ) : (
        showDueDay && (
          <div className="setting-row">
            <span className="setting-label">Due day</span>
            <span className="setting-value">
              {card.dueDay !== undefined
                ? `Due on day ${card.dueDay} of each month`
                : 'No due day yet'}
            </span>
            <button
              ref={dueDayButton}
              className="link-button"
              aria-label={
                card.dueDay !== undefined ? 'Change due day' : undefined
              }
              onClick={() => setDueDayDraft(String(card.dueDay ?? ''))}
            >
              {card.dueDay !== undefined ? 'Change' : 'Set due day'}
            </button>
          </div>
        )
      )}

      <div className="setting-row">
        <label htmlFor="fee-type" className="setting-label">
          Annual fee
        </label>
        <span className="setting-value setting-edit">
          <select
            id="fee-type"
            value={feeType}
            onChange={(e) =>
              void handleFeeTypeChange(e.target.value as FeeType).catch(
                reportError,
              )
            }
          >
            <option value="NONE">Not set</option>
            <option value="LTF">Lifetime free</option>
            <option value="FYF">First year free</option>
            <option value="AMOUNT">Charges a fee</option>
          </select>
          {/* A saved amount collapses to "₹X/yr · Edit", so it doesn't keep
              looking like an unsaved field. */}
          {feeType === 'AMOUNT' && feeAmountDraft === null && (
            <span>{formatINR(feeAmountOf(card))}/yr</span>
          )}
          {feeType === 'AMOUNT' && feeAmountDraft !== null && (
            <>
              <input
                className="input-short"
                type="number"
                min={0}
                step={1}
                inputMode="numeric"
                value={feeAmountDraft}
                onChange={(e) => setFeeAmountDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.preventDefault(); // see useReturnFocus
                  if (e.key === 'Enter')
                    void handleSaveFeeAmount().catch(reportError);
                  if (e.key === 'Escape') setFeeAmountDraft(null);
                }}
                aria-label="Annual fee amount"
                aria-invalid={feeError !== null}
                aria-describedby={feeError ? 'fee-error' : undefined}
                autoFocus
              />
              <button
                className="primary"
                onClick={() => void handleSaveFeeAmount().catch(reportError)}
              >
                Save
              </button>
              <button
                onClick={() => {
                  setFeeAmountDraft(null);
                  setFeeError(null);
                }}
              >
                Cancel
              </button>
            </>
          )}
          {/* Always present, so "Saved." is announced when it lands. */}
          <span role="status" className="muted">
            {feeSaved ? 'Saved.' : ''}
          </span>
        </span>
        {feeType === 'AMOUNT' && feeAmountDraft === null && (
          <button
            ref={feeEditButton}
            className="link-button"
            aria-label="Edit annual fee"
            onClick={() => setFeeAmountDraft(String(feeAmountOf(card)))}
          >
            Edit
          </button>
        )}
        {feeError && (
          <p id="fee-error" className="error-text" role="alert">
            {feeError}
          </p>
        )}
      </div>
      {discrepancy !== null && (
        <p className="fee-discrepancy tile-flag">{discrepancy}</p>
      )}
    </section>
  );
}

export default CardSettings;
