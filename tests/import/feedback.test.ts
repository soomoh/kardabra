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
});
