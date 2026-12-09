/**
 * Spots the charges that signal something about the card itself:
 * interest and late fees (a carried balance), and the annual fee (the
 * card's one real ownership cost). A sibling to lib/spend.ts, but a
 * different question: spend.ts decides whether a transaction counts as
 * spend at all; this module asks "is this line a cost signal worth
 * flagging" — a debit can be both at once (an annual fee is spend AND
 * a fee).
 *
 * Deliberately narrow: the only *card cost* tracked is the annual fee.
 * GST, surcharges, processing/cash-advance/redemption fees and SMS
 * charges are transactional friction — a per-purchase cost of using the
 * card, not of owning it — so they're not classified here at all. (A
 * surcharge waiver still nets correctly into spend via lib/spend.ts,
 * which nets every non-payment credit regardless of wording.)
 * There is also no visible "trailing cost report" anywhere: interest/late
 * totals surface only as the per-statement hint in CardDetail, and the
 * annual fee only as a discrepancy note against the user's own fee label
 * (or, on a card with no label, as the label import fills in).
 *
 * Classification happens at READ time, never stored on the transaction
 * record — the same read-time approach lib/spend.ts uses. classifyCharge
 * is a cheap pure function over a string, so storing its result would
 * mean migrating (or dropping and re-importing) every already-imported
 * transaction just to add or fix a keyword; deriving it fresh on every
 * render means a better keyword list heals every past statement for
 * free. Contrast CycleRecord.spend (db/schema.ts), which IS stored: the
 * dashboard needs a card's spend total without loading every transaction
 * for every card on every render, so that one number earns its
 * denormalization. Nothing here needs to be visible without opening a
 * card's own detail view, so nothing here is stored.
 */

import { daysBetweenISO } from './dates';
import { formatINR } from './money';
import type { CardRecord } from '../db/schema';

export type ChargeCategory = 'interest' | 'late' | 'annual-fee';

/** category -> keyword list, matched case-insensitively against the
 * payee (data over code: supporting a new keyword is adding a string,
 * never a branch). No two categories' keywords overlap as substrings,
 * so CATEGORY_ORDER below only pins determinism, not any real payee's
 * outcome today. */
const CHARGE_PATTERNS: Record<ChargeCategory, string[]> = {
  interest: ['finance charge', 'interest'],
  late: ['late fee', 'late payment', 'overlimit', 'over limit'],
  'annual-fee': ['annual fee', 'membership fee', 'renewal fee', 'joining fee'],
};

/** Fixed category iteration order for classifyCharge — matters only for
 * a payee that could match keywords from two categories at once (none
 * do today; see CHARGE_PATTERNS's comment). Most severe first, purely
 * for stability. */
const CATEGORY_ORDER: ChargeCategory[] = ['interest', 'late', 'annual-fee'];

/** A GST line starts with it ("IGST ON ANNUAL FEE", "IGST-VPS…-RATE 18.0",
 * "CGST"): the tax on a charge. classifyCharge still files it with the
 * charge it names (a late fee's GST exists because of the late fee), but
 * Insights shows it as its own figure and a fee label leaves it out. A fee
 * that merely mentions it ("ANNUAL FEE (INCL GST)") is the fee. */
export const GST_LINE = /^[^A-Z]*[CSI]?GST\b/i;

/** A one-time fee for opening the card: a card cost, so it counts in the
 * annual-fee total, but it says nothing about what the card charges a year. */
const JOINING_FEE = /joining fee/i;

/** Which charge category `payee` belongs to, or null if it isn't a
 * tracked charge line at all (an ordinary purchase, a bill payment, a
 * surcharge/GST line — see the header on why those are deliberately
 * untracked). */
export function classifyCharge(payee: string): ChargeCategory | null {
  const normalized = payee.toLowerCase();
  for (const category of CATEGORY_ORDER) {
    if (
      CHARGE_PATTERNS[category].some((keyword) => normalized.includes(keyword))
    ) {
      return category;
    }
  }
  return null;
}

/**
 * Sign-aware charge totals across a set of transactions, one number per
 * category (always present, 0 when nothing matched — a plain lookup
 * table for callers, never a possibly-missing key).
 *
 * `totals[category] -= txn.amount` is the same trick spend.ts's netSpend
 * uses for debits: since amounts are negative for money out (parser's
 * sign convention), subtracting a charge-classified DEBIT's (negative)
 * amount ADDS its magnitude to the total, while subtracting a charge-
 * classified CREDIT's (positive) amount SUBTRACTS it — a fee reversal
 * hands the charge back, netting against the same bucket its matching
 * debit added to. One line handles both directions; no separate
 * debit/credit branch needed.
 *
 * A credit that matches no charge keyword (a bill payment, a cashback)
 * is `classifyCharge`-null and therefore never touches this table at
 * all. That's the catastrophic failure mode this function must never
 * produce: a large bill-payment credit (routinely tens of thousands of
 * rupees) misread as a "fee reversal" would swamp every real total on
 * the card — see the catastrophic-mode test, same shape as
 * spend.test.ts's pin on netSpend.
 */
export function chargeTotals(
  transactions: { payee: string; amount: number }[],
): Record<ChargeCategory, number> {
  const totals: Record<ChargeCategory, number> = {
    interest: 0,
    late: 0,
    'annual-fee': 0,
  };
  for (const txn of transactions) {
    const category = classifyCharge(txn.payee);
    if (category === null) continue;
    totals[category] -= txn.amount;
  }
  return totals;
}

/**
 * Net annual fee actually charged in the trailing 365-day window ending
 * `todayISO` (a fee debit adds, a fee reversal credit subtracts — same
 * sign-aware netting as chargeTotals, which this delegates to). This is
 * the number feeDiscrepancyNote compares against
 * what the card was promised to cost; it is never shown as a report of
 * its own.
 *
 * Window boundary, inclusive on both ends: a transaction dated exactly
 * 365 days before `todayISO` (the "this day last year" anniversary) IS
 * counted; one dated 366 days before is not. Computed via daysBetweenISO
 * (calendar-field day counting, not millisecond-epoch subtraction) for
 * the same DST-safety reasons documented in lib/dates.ts's header. A
 * transaction dated in the future relative to `todayISO` (age < 0 —
 * shouldn't occur in real imported data) is excluded too, as a
 * defensive floor rather than a real expected case.
 */
export function annualFeeNet(
  transactions: { payee: string; amount: number; dateISO: string }[],
  todayISO: string,
): number {
  const inWindow = transactions.filter((txn) => {
    const ageInDays = daysBetweenISO(txn.dateISO, todayISO);
    return ageInDays >= 0 && ageInDays <= 365;
  });
  return chargeTotals(inWindow)['annual-fee'];
}

/**
 * The fee label to fill in after an import, or undefined to leave the card
 * as it is. Only an unset label is filled: a card marked lifetime free or
 * first year free keeps its label, so a fee charged on it still raises the
 * discrepancy note rather than quietly rewriting what the card promised.
 *
 * Filled only while the trailing year's fee is still owed (annualFeeNet > 0,
 * so a reversed fee fills nothing), with the latest renewal charge in that
 * year: one year's fee, not a sum, which two renewals a few days under a
 * year apart would double. A joining fee alone fills nothing.
 */
export function autoFeeLabel(
  label: CardRecord['feeLabel'],
  transactions: { payee: string; amount: number; dateISO: string }[],
  todayISO: string,
): CardRecord['feeLabel'] {
  if (label !== undefined || annualFeeNet(transactions, todayISO) <= 0) {
    return undefined;
  }
  const renewals = transactions.filter((txn) => {
    const ageInDays = daysBetweenISO(txn.dateISO, todayISO);
    return (
      txn.amount < 0 &&
      ageInDays >= 0 &&
      ageInDays <= 365 &&
      classifyCharge(txn.payee) === 'annual-fee' &&
      !GST_LINE.test(txn.payee) &&
      !JOINING_FEE.test(txn.payee)
    );
  });
  const latest = renewals.reduce<(typeof renewals)[number] | undefined>(
    (best, txn) =>
      best === undefined || txn.dateISO > best.dateISO ? txn : best,
    undefined,
  );
  return latest === undefined
    ? undefined
    : { type: 'AMOUNT', amount: -latest.amount };
}

/**
 * The fee-label discrepancy note, or null when there's nothing to say. A
 * silent watcher, not a report: it speaks only when an annual fee was
 * charged (net of reversals, trailing year) on a card whose label says it
 * shouldn't be — 'LTF' (never) or 'FYF' (not after year one, which can't be
 * verified, so the note asks rather than asserts). 'AMOUNT' expects a fee,
 * and an unlabelled card promised nothing.
 */
export function feeDiscrepancyNote(
  label: CardRecord['feeLabel'],
  feeNet: number,
): string | null {
  if (label === undefined || feeNet <= 0) return null;
  if (label.type === 'LTF') {
    return `${formatINR(feeNet)} annual fee detected on a card marked lifetime free.`;
  }
  if (label.type === 'FYF') {
    return `${formatINR(feeNet)} annual fee detected — expected only from the second year; verify if this card is still in year one.`;
  }
  return null;
}

/** What the statement charged in interest and late fees, named apart: an
 * EMI's interest is not a penalty, and saying "interest and late fees"
 * for it alarmed someone paying one (feedback 2026-12-10). */
export function feeLine(interest: number, late: number): string | null {
  if (interest > 0 && late > 0) {
    return `Includes ${formatINR(interest)} in interest and ${formatINR(late)} in late fees`;
  }
  if (interest > 0) return `Includes ${formatINR(interest)} in interest`;
  if (late > 0) return `Includes ${formatINR(late)} in late fees`;
  return null;
}
