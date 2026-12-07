/**
 * The unreadable-statement report names files and what went wrong, and says
 * it carries no preview of any of them.
 */
import { describe, it, expect } from 'vitest';
import {
  buildFeedbackReport,
  type FeedbackEntry,
} from '../../src/import/feedback';

const at = new Date('2025-11-01T00:00:00.000Z');

describe('buildFeedbackReport', () => {
  it('lists each unreadable file with its diagnosis', () => {
    const entries: FeedbackEntry[] = [
      {
        fileName: 'mystery.pdf',
        kind: 'rejected',
        errorKind: 'no-table',
        detail: 'no transaction table found',
      },
      { fileName: 'weird.pdf', kind: 'failed', detail: 'boom' },
    ];
    const report = buildFeedbackReport(entries, at);

    expect(report).toContain('2025-11-01T00:00:00.000Z');
    expect(report).toContain(
      'mystery.pdf  [no-table] no transaction table found',
    );
    expect(report).toContain('weird.pdf  boom');
    expect(report).toContain('no preview of any file');
    expect(report).toContain('review this before sharing');
    expect(report).toContain('CONTRIBUTING.md');
  });

  it('says how to send it, at the top, and never to send the statement', () => {
    const report = buildFeedbackReport(
      [{ fileName: 'a.pdf', kind: 'failed', detail: 'x' }],
      at,
      'TestAgent/1.0',
    );
    expect(report).toContain('Browser: TestAgent/1.0');
    expect(report.indexOf('How to send it')).toBeLessThan(
      report.indexOf('a.pdf'),
    );
    expect(report).toContain('Check the file names below first');
    expect(report).toContain('issues/new?template=statement-not-read.yml');
    expect(report).toContain('whoever shared Kardabra with you');
    expect(report).toContain('Never send the statement itself');
  });

  it('is ASCII only, whatever the file names and messages hold', () => {
    const report = buildFeedbackReport(
      [
        {
          fileName: 'Jos\u00e9 \u2014 \u201cApril\u201d.pdf',
          kind: 'failed',
          detail: 'couldn\u2019t read\u2026 \u20b95',
        },
      ],
      at,
      'Mozilla/5.0 (iPhone)',
    );
    // eslint-disable-next-line no-control-regex -- the allowed bytes, listed
    expect(report).toMatch(/^[\x09\x0A\x0D\x20-\x7E]*$/);
    expect(report).toContain('Jos? - "April".pdf');
    expect(report).toContain("couldn't read... ?5");
  });
});
