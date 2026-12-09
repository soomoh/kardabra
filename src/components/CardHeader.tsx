import { useState } from 'react';
import { useReportError } from '../db/DbProvider';
import type { CardRecord } from '../db/schema';
import { PencilIcon, TrashIcon } from './icons';
import { useReturnFocus } from './useReturnFocus';
import CardSwatch from './CardSwatch';

interface CardHeaderProps {
  card: CardRecord;
  statementCount: number;
  transactionCount: number;
  onSave: (card: CardRecord) => Promise<void>;
  onDelete: () => Promise<void>;
}

/** The card's name in its page's field, with rename and delete beside it. */
function CardHeader({
  card,
  statementCount,
  transactionCount,
  onSave,
  onDelete,
}: CardHeaderProps) {
  const reportError = useReportError();
  // null = not renaming; '' is a real (emptied) draft.
  const [nicknameDraft, setNicknameDraft] = useState<string | null>(null);
  // Two-step delete: the first click only arms the confirmation.
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const renameButton = useReturnFocus<HTMLButtonElement>(
    nicknameDraft !== null,
  );
  const deleteButton = useReturnFocus<HTMLButtonElement>(confirmingDelete);

  async function handleRenameSave() {
    if (nicknameDraft === null) return;
    const trimmed = nicknameDraft.trim();
    if (trimmed === '') return; // a card must keep some name
    await onSave({ ...card, nickname: trimmed });
    setNicknameDraft(null);
  }

  const statements = `${statementCount} statement${statementCount === 1 ? '' : 's'}`;
  const transactions = `${transactionCount} transaction${transactionCount === 1 ? '' : 's'}`;

  return (
    <>
      {nicknameDraft === null ? (
        <div className="card-title-row">
          <h1>
            <CardSwatch card={card} big />
            {card.nickname}
          </h1>
          {!confirmingDelete && (
            <span className="tile-actions">
              <button
                ref={renameButton}
                className="icon-button outlined"
                aria-label="Rename card"
                onClick={() => setNicknameDraft(card.nickname)}
              >
                <PencilIcon />
              </button>
              <button
                ref={deleteButton}
                className="icon-button outlined"
                aria-label="Delete card"
                onClick={() => setConfirmingDelete(true)}
              >
                <TrashIcon />
              </button>
            </span>
          )}
        </div>
      ) : (
        <div className="rename-row">
          <input
            type="text"
            value={nicknameDraft}
            onChange={(e) => setNicknameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.preventDefault(); // see useReturnFocus
              if (e.key === 'Enter') void handleRenameSave().catch(reportError);
              if (e.key === 'Escape') setNicknameDraft(null);
            }}
            aria-label="Card nickname"
            autoFocus
          />
          <button
            className="primary"
            onClick={() => void handleRenameSave().catch(reportError)}
            disabled={nicknameDraft.trim() === ''}
          >
            Save
          </button>
          <button onClick={() => setNicknameDraft(null)}>Cancel</button>
        </div>
      )}
      {confirmingDelete && (
        <div className="delete-confirm">
          <p>
            This removes {card.nickname}, its {statements}, and {transactions}{' '}
            from this device.
          </p>
          <div className="import-actions">
            <button
              className="danger"
              onClick={() => void onDelete().catch(reportError)}
            >
              Delete
            </button>
            {/* Focus lands on the safe choice. */}
            <button autoFocus onClick={() => setConfirmingDelete(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default CardHeader;
