/**
 * A minimal PDF writer for tests: rows of cells → a one-page text PDF with
 * each cell placed in a column, so the real PDF import rebuilds the rows.
 * ASCII text only; cells must be short enough not to run into the next.
 */

/** Column positions by how many cells a row has: summary label/value pairs,
 * card tables, and wider bank-account tables. */
function columnsFor(cells: number): number[] {
  if (cells <= 2) return [40, 200];
  if (cells <= 4) return [40, 130, 420, 500];
  return [40, 120, 330, 410, 490];
}

const LINE = 14;
/** Extra drop for an empty row: far enough that a label above it is never
 * paired with a value below it. */
const GAP = 40;

const escape = (s: string) => s.replace(/[\\()]/g, '\\$&');

export function textPdf(rows: string[][]): Buffer {
  let y = 800;
  const text: string[] = [];
  for (const row of rows) {
    if (row.length === 0) {
      y -= GAP;
      continue;
    }
    const x = columnsFor(row.length);
    if (row.length > x.length || y < 20) {
      throw new Error('textPdf: the rows do not fit on the page');
    }
    row.forEach((cell, i) => {
      if (cell.trim() === '') return;
      text.push(`BT /F1 8 Tf ${x[i]} ${y} Td (${escape(cell.trim())}) Tj ET`);
    });
    y -= LINE;
  }
  const content = text.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const at = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets
    .map((at) => `${String(at).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/** A statement as the file Playwright's `setInputFiles` takes. */
export function pdfUpload(
  name: string,
  rows: string[][],
): { name: string; mimeType: string; buffer: Buffer } {
  return { name, mimeType: 'application/pdf', buffer: textPdf(rows) };
}
