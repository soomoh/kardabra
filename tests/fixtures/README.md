# Test fixtures

Everything here is **synthetic** — fabricated names, amounts, and card numbers.
It reproduces the _shapes_ real bank statements use so the parser can be
tested against those shapes without any real financial data ever entering the
repository. (The top-level `.gitignore` blocks every statement-shaped file in
the project and re-allows only this directory.)

| File                       | Holds                                                                                   |
| -------------------------- | --------------------------------------------------------------------------------------- |
| `statements.ts`            | statement layouts as rows of cells, with what each one exercises                        |
| `textPdf.ts`               | a minimal PDF writer: turns those rows into a text PDF for tests that need a file       |
| `statementLines.ts`        | seeded payee lines, the ground truth for merchant names and kinds                       |
| `pdf_statement.pdf`        | PDF text-layer extraction, import and the anonymizer; generated from `pdf_statement.ps` |
| `pdf_statement_locked.pdf` | password handling (RC4-128) — fabricated password `JANE2010`                            |

## Regenerating the PDF fixtures

The two PDF files are generated from `pdf_statement.ps` with
`tests/fixtures/generate-pdf.sh` (needs Ghostscript).

The parser tests assert their full expected output explicitly (there are no
snapshot files), so after changing a fixture, update the expected values in the
corresponding `tests/parser/*.test.ts` to match and re-run `npm test`.
