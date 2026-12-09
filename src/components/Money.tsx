import { formatINR, formatSignedINR } from '../lib/money';

/** An amount with its paise drawn smaller, so the rupees read first. The
 * text is the same as formatINR's; only the paise get their own span. */
function Money({
  amount,
  signed = false,
  className,
}: {
  amount: number;
  /** A leading + on money in (transaction rows). */
  signed?: boolean;
  className?: string;
}) {
  const text = signed ? formatSignedINR(amount) : formatINR(amount);
  const dot = text.lastIndexOf('.');
  return (
    <span
      className={className === undefined ? 'amount' : `amount ${className}`}
    >
      {dot === -1 ? (
        text
      ) : (
        <>
          {text.slice(0, dot)}
          <span className="paise">{text.slice(dot)}</span>
        </>
      )}
    </span>
  );
}

export default Money;
