import type { CSSProperties } from 'react';

/** One card's part of the spend bar: a pill whose length is its share. */
export function CardShare({ colour, grow }: { colour: string; grow: number }) {
  return <span style={{ '--cc': colour, flexGrow: grow } as CSSProperties} />;
}

const RING_RADIUS = 40;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** How much of a card's limit is in use, as a ring in the card's colour.
 * The figure beside it carries the number; the ring is decoration. */
export function CreditRing({
  ratio,
  colour,
}: {
  ratio: number;
  colour: string;
}) {
  const used = Math.min(1, Math.max(0, ratio)) * RING_LENGTH;
  return (
    <svg className="ring" viewBox="0 0 96 96" aria-hidden="true">
      <circle className="ring-track" cx="48" cy="48" r={RING_RADIUS} />
      {used > 0 && (
        <circle
          className="ring-value"
          cx="48"
          cy="48"
          r={RING_RADIUS}
          style={{ '--cc': colour } as CSSProperties}
          strokeDasharray={`${used} ${RING_LENGTH}`}
          transform="rotate(-90 48 48)"
        />
      )}
    </svg>
  );
}
