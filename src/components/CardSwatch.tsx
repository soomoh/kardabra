import type { CSSProperties } from 'react';
import { cardColourVar } from '../lib/cardColour';

/** A card's colour, as a small card shape beside its name. Decoration:
 * the name beside it says which card. */
function CardSwatch({
  card,
  big = false,
}: {
  card: { colour?: number };
  big?: boolean;
}) {
  return (
    <span
      className={big ? 'swatch big' : 'swatch'}
      style={{ '--cc': cardColourVar(card) } as CSSProperties}
      aria-hidden="true"
    />
  );
}

export default CardSwatch;
