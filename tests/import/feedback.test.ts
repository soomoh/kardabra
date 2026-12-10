/**
 * "Report this problem": the report names files and what went wrong, never
 * anything from inside them, stays ASCII, and the links carry it.
 */
import { describe, it, expect } from 'vitest';
import {
  REPORT_REPO,
  buildReport,
  emailUrl,
  issueUrl,
  shortBrowser,
} from '../../src/import/feedback';

const ANDROID_CHROME =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';

describe('buildReport', () => {
  it('lists each file with what went wrong, under a short browser line', () => {
    const report = buildReport(
      [
        { fileName: 'mystery.pdf', reason: 'no transaction table found' },
        { fileName: 'weird.pdf', reason: 'boom' },
      ],
      ANDROID_CHROME,
    );
    expect(report).toBe(
      [
        'Kardabra, Chrome on Android',
        'mystery.pdf: no transaction table found',
        'weird.pdf: boom',
      ].join('\n'),
    );
  });

  it('is ASCII only, whatever the file names and messages hold', () => {
    const report = buildReport(
      [
        {
          fileName: 'José — “April”.pdf',
          reason: 'couldn’t read… ₹5',
        },
      ],
      'Mozilla/5.0 (iPhone)',
    );
    // eslint-disable-next-line no-control-regex -- the allowed bytes, listed
    expect(report).toMatch(/^[\x09\x0A\x0D\x20-\x7E]*$/);
    expect(report).toContain('Jos? - "April".pdf: couldn\'t read... ?5');
  });

  it('caps a huge batch, so the link stays short enough to open', () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({
      fileName: `f${i}.pdf`,
      reason: 'x',
    }));
    const report = buildReport(entries, ANDROID_CHROME);
    expect(report.split('\n')).toHaveLength(1 + 20 + 1);
    expect(report).toContain('and 30 more files');
    expect(issueUrl(report).length).toBeLessThan(8000);
  });

  it('clips a long file name or message, so 20 of them still fit a link', () => {
    const entries = Array.from({ length: 20 }, (_, i) => ({
      fileName: `${'very long bank file name '.repeat(10)}${i}.pdf`,
      reason: 'could not determine the statement period: '.repeat(5),
    }));
    const report = buildReport(entries, ANDROID_CHROME);
    expect(report.split('\n').every((line) => line.length <= 120)).toBe(true);
    expect(issueUrl(report).length).toBeLessThan(8000);
  });
});

describe('shortBrowser', () => {
  it.each([
    [ANDROID_CHROME, 'Chrome on Android'],
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      'Edge on Windows',
    ],
    [
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      'Safari on iOS',
    ],
    [
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.6; rv:133.0) Gecko/20100101 Firefox/133.0',
      'Firefox on macOS',
    ],
    ['', 'an unknown browser'],
  ])('%s → %s', (userAgent, expected) => {
    expect(shortBrowser(userAgent)).toBe(expected);
  });
});

describe('links', () => {
  it('opens the "statement not read" form with Details filled in', () => {
    const url = new URL(issueUrl('a.pdf: boom\nb.pdf: x'));
    expect(`${url.origin}${url.pathname}`).toBe(`${REPORT_REPO}/issues/new`);
    expect(url.searchParams.get('template')).toBe('statement-not-read.yml');
    expect(url.searchParams.get('details')).toBe('a.pdf: boom\nb.pdf: x');
  });

  it('writes an email with spaces as %20 (mail apps show + literally)', () => {
    const url = emailUrl('help@example.com', 'a b');
    expect(url.startsWith('mailto:help@example.com?subject=')).toBe(true);
    expect(url).toContain('&body=a%20b');
    expect(url).not.toContain('+');
  });
});
