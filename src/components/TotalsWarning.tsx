import type { StatementSummary } from '../parser';
import { reconcile, totalsWarningLines } from '../lib/reconcile';

interface TotalsWarningProps {
  summary: StatementSummary;
  transactions: { amount: number }[];
  skippedRows: number;
}

/** Says so when a statement's rows don't add up to its own totals, or when
 * the parser skipped rows — so a partial read is never silent. Renders
 * nothing when all is well (or there's nothing to check against). */
function TotalsWarning({
  summary,
  transactions,
  skippedRows,
}: TotalsWarningProps) {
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
    </div>
  );
}

export default TotalsWarning;
