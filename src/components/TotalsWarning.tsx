import { useState } from 'react';
import type { StatementSummary } from '../parser';
import { reconcile, totalsWarningLines } from '../lib/reconcile';
import { FlagIcon } from './icons';
import ReportDialog from './ReportDialog';

interface TotalsWarningProps {
  summary: StatementSummary;
  transactions: { amount: number }[];
  skippedRows: number;
  /** The statement's own file name, for "Report this problem". */
  fileName: string;
}

/** Says so when a statement's rows don't add up to its own totals, or when
 * the parser skipped rows — so a partial read is never silent. Skipped rows
 * can be reported (no layout copy here: the PDF isn't kept). Renders
 * nothing when all is well (or there's nothing to check against). */
function TotalsWarning({
  summary,
  transactions,
  skippedRows,
  fileName,
}: TotalsWarningProps) {
  const [reporting, setReporting] = useState(false);
  const lines = totalsWarningLines(
    reconcile(summary, transactions),
    skippedRows,
  );
  if (lines.length === 0) return null;
  return (
    <div className="totals-warning" role="note">
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
      {skippedRows > 0 && (
        <div>
          <button type="button" onClick={() => setReporting(true)}>
            <FlagIcon /> Report this problem
          </button>
        </div>
      )}
      {reporting && (
        <ReportDialog
          entries={[
            {
              fileName,
              reason: `${skippedRows} row${skippedRows === 1 ? '' : 's'} skipped, date not read`,
            },
          ]}
          layouts={[]}
          onClose={() => setReporting(false)}
        />
      )}
    </div>
  );
}

export default TotalsWarning;
