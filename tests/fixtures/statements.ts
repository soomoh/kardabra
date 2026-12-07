/**
 * Synthetic statements as rows of cells (fabricated data, real layouts):
 * fed to `parseRows` in unit tests, or written as PDFs (textPdf.ts) where a
 * test needs a file.
 */

/** HDFC-style: full summary block, masked card line, Debit/Credit column. */
export const hdfcRows: string[][] = [
  ['Statement Date', '13/10/2025'],
  ['Payment Due Date', '02/11/2025'],
  ['Total Amount Due', '12,345.67'],
  ['Minimum Amount Due', '617.28'],
  ['Credit Limit', '2,00,000.00'],
  ['Card Number', '4823 41XX XXXX 4321'],
  [],
  ['Date', 'Transaction Details', 'Amount', 'Debit/Credit'],
  ['20/09/2025', 'AMAZON RETAIL BLR', '1,500.00', 'Dr'],
  ['22/09/2025', 'SALARY REVERSAL', '5,000.00', 'Cr'],
  ['25/09/2025', 'SWIGGY BANGALORE', '450.50', 'Dr'],
];

/** In-cell Cr flag, mixed date formats, no card number anywhere. */
export const incellRows: string[][] = [
  ['Statement Date', '15-10-2025'],
  ['Payment Due Date', "05 Nov '25"],
  ['Total Payment Due', '8,000.00'],
  [],
  ['Date', 'Description', 'Amount'],
  ['2025-09-18', 'COFFEE DAY', '250.00'],
  ['2025-09-20', 'REFUND STORE', '300.00 Cr'],
  ['2025-09-28', 'BOOKSTORE, MG ROAD', '1,200.00'],
];

/** Axis-style: "06 Nov '25" dates and a second card. */
export const axisRows: string[][] = [
  ['Statement Date', "05 Nov '25"],
  ['Payment Due Date', "30 Nov '25"],
  ['Total Payment Due', '9,500.00'],
  [],
  ['Card No:', '5610 52XX XXXX 7788'],
  [],
  ['Date', 'Transaction Details', 'Amount', 'Debit/Credit'],
  ["06 Nov '25", 'BIG BAZAAR MUMBAI', '2,500.00', 'Dr'],
  ["07 Nov '25", 'ONLINE PYMT RECEIVED', '9,500.00', 'Cr'],
  ["09 Nov '25", 'RESTAURANT MG ROAD', '1,200.00', 'Dr'],
];

/** A statement date only: no due date, no total, no card number. */
export const noCardNumberRows: string[][] = [
  ['Statement Date', '10/10/2025'],
  [],
  ['Date', 'Description', 'Amount', 'Debit/Credit'],
  ['01/10/2025', 'GROCERY MART', '800.00', 'Dr'],
  ['03/10/2025', 'CASHBACK OFFER', '150.00', 'Cr'],
];

/** A bank account: withdrawal and deposit columns. */
export const savingsRows: string[][] = [
  ['Date', 'Narration', 'Withdrawal', 'Deposit', 'Balance'],
  ['01-10-2025', 'ATM WITHDRAWAL', '2000.00', '', '48000.00'],
  ['02-10-2025', 'SALARY CREDIT', '', '50000.00', '98000.00'],
];

/** The same, worded as separate Debit Amount / Credit Amount columns. */
export const savingsDebitCreditRows: string[][] = [
  ['Date', 'Narration', 'Debit Amount', 'Credit Amount', 'Closing Balance'],
  ['01/03/26', 'UPI-SAMPLE STORE', '398.00', '0.00', '182901.26'],
  ['03/03/26', 'NEFT CR-SAMPLE EMPLOYER', '0.00', '108400.00', '291301.26'],
];

/**
 * ICICI-style: an EMI listing after the table (its row fits the transaction
 * columns, dated months before the statement), and a spend-category legend
 * whose "77%" / "2%" text merged into the date cells of the interest and GST
 * rows (printed at the same height).
 */
export const iciciEmiRows: string[][] = [
  ['Statement Period', '03/08/2026 - 01/09/2026'],
  ['Payment Due Date', '20/09/2026'],
  ['Total Amount due', '5,556.70'],
  ['Previous Balance', '5,000.00'],
  ['Payments and Other Credits', '5,000.00'],
  ['Purchases and Other Charges', '5,556.70'],
  ['Card Number', '4000 12XX XXXX 9876'],
  [],
  ['Date', 'Transaction Details', 'Amount (in `)', 'BillingAmountSign'],
  [],
  ['05/08/2026', 'BBPS PAYMENT RECEIVED', '5,000.00', 'CR'],
  ['09/08/2026', 'CAFE ONE MUMBAI', '1,200.00', ''],
  ['14/08/2026', 'STORE TWO PUNE', '2,450.50', ''],
  ['21/08/2026', 'EMI PRINCIPAL SAMPLE MERCHANT', '1,800.00', ''],
  ['77% 21/08/2026', 'EMI INTEREST SAMPLE MERCHANT', '90.00', ''],
  ['2% 21/08/2026', 'IGST-RATE 18%', '16.20', ''],
  ['EMI / PERSONAL LOAN ON CREDIT CARDS'],
  ['Transaction Date', 'Ending Date', 'No. of instalments', 'Amount'],
  [
    '21/10/2025',
    '20/09/2026',
    '12',
    'SAMPLE MERCHANT EMI 21,600.00',
    '1,800.00',
  ],
];
