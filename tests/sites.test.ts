import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import {
  APP_STARTUP_BUDGET,
  FRONT_PAGE_BUDGET,
  FRONT_PAGE_CSP,
  REQUIRED_HEADERS,
  SITES,
  checkSite,
  fontPreloads,
  headersFile,
  metaCsp,
  parseRootHeaders,
} from '../scripts/sites';

// The release gate for the three sites' headers (scripts/sites.ts). The
// build runs checkSite over its real output; these pin what it refuses.

const APP_CSP = "default-src 'none'; script-src 'self'; connect-src 'none'";
const appPage = `<!doctype html><html><head><meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${APP_CSP}" /></head></html>`;

let dirs: string[] = [];
function site(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), 'kardabra-site-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(dir, name, '..'), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  return dir;
}
afterEach(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
  dirs = [];
});

describe('headersFile', () => {
  it('sends every required header for all paths, with the page CSP plus frame-ancestors', () => {
    const headers = parseRootHeaders(headersFile(APP_CSP));
    for (const name of REQUIRED_HEADERS) expect(headers.get(name)).toBeTruthy();
    expect(headers.get('Content-Security-Policy')).toBe(
      `${APP_CSP}; frame-ancestors 'none'`,
    );
    expect(headers.get('Strict-Transport-Security')).toBe(
      'max-age=63072000; includeSubDomains',
    );
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('serves the service worker without the CSP, or it could not cache the app', () => {
    expect(headersFile(APP_CSP)).toContain(
      '/sw.js\n  ! Content-Security-Policy\n',
    );
  });

  it('keeps the pages.dev noindex out of the rule every page gets', () => {
    expect(parseRootHeaders(headersFile(APP_CSP)).has('X-Robots-Tag')).toBe(
      false,
    );
    expect(headersFile(APP_CSP)).toContain(
      'https://:project.pages.dev/*\n  X-Robots-Tag: noindex',
    );
    // Each upload also gets its own <hash>.<project>.pages.dev address.
    expect(headersFile(APP_CSP)).toContain(
      'https://:version.:project.pages.dev/*\n  X-Robots-Tag: noindex',
    );
  });
});

describe('metaCsp', () => {
  it('reads the policy from the built meta tag, or null without one', () => {
    expect(metaCsp(appPage)).toBe(APP_CSP);
    expect(metaCsp('<html></html>')).toBeNull();
  });
});

describe('checkSite', () => {
  it('passes an app build whose headers match its meta CSP', () => {
    const dir = site({ 'index.html': appPage, _headers: headersFile(APP_CSP) });
    expect(checkSite(dir)).toEqual([]);
  });

  it('refuses a site with no _headers file', () => {
    const dir = site({ 'index.html': appPage });
    expect(checkSite(dir)).toEqual([`${dir}: no _headers file`]);
  });

  it('refuses a _headers file missing a required header', () => {
    const text = headersFile(APP_CSP).replace(/ {2}X-Frame-Options.*\n/, '');
    const dir = site({ 'index.html': appPage, _headers: text });
    expect(checkSite(dir)).toEqual([`${dir}: _headers lacks X-Frame-Options`]);
  });

  it('refuses a header CSP that differs from the page meta CSP', () => {
    const dir = site({
      'index.html': appPage,
      _headers: headersFile("default-src 'self'"),
    });
    expect(checkSite(dir)).toEqual([
      `${dir}: the _headers CSP differs from the page's`,
    ]);
  });

  it('refuses an app page with no CSP meta tag', () => {
    const dir = site({
      'index.html': '<html></html>',
      _headers: headersFile(APP_CSP),
    });
    expect(checkSite(dir)).toEqual([`${dir}: index.html has no CSP meta tag`]);
  });

  const frontPage = `<!doctype html><link rel="stylesheet" href="/assets/a.css" />
<a href="https://github.com/soomoh/kardabra">GitHub</a>`;

  it('passes a small front page that only links out', () => {
    const dir = site({
      'index.html': frontPage,
      'assets/a.css': 'body{color:red}',
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    expect(checkSite(dir, true)).toEqual([]);
  });

  it('refuses a front page that loads from another site', () => {
    const dir = site({
      'index.html': `${frontPage}<link rel="stylesheet" href="https://fonts.example/a.css" />`,
      'assets/a.css': "@font-face{src:url('http://cdn.example/f.woff2')}",
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    expect(checkSite(dir, true)).toEqual([
      `${dir}: index.html loads something from another site`,
      `${dir}: assets/a.css refers to another site`,
    ]);
  });

  it.each([
    '<link rel="stylesheet" href="//cdn.example/a.css" />',
    '<video src="https://cdn.example/v.mp4"></video>',
    '<form action="https://forms.example/"></form>',
    '<meta http-equiv="refresh" content="0; url=https://elsewhere.example/" />',
  ])('refuses a front page that fetches from another site: %s', (tag) => {
    const dir = site({
      'index.html': `${frontPage}${tag}`,
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    expect(checkSite(dir, true)).toEqual([
      `${dir}: index.html loads something from another site`,
    ]);
  });

  it('refuses CSS that imports from another site without a scheme', () => {
    const dir = site({
      'index.html': frontPage,
      'assets/a.css': '@import "//fonts.example/a.css";',
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    expect(checkSite(dir, true)).toEqual([
      `${dir}: assets/a.css refers to another site`,
    ]);
  });

  it('refuses an app whose service worker would get the CSP', () => {
    const text = headersFile(APP_CSP).replace(
      '/sw.js\n  ! Content-Security-Policy\n',
      '',
    );
    const dir = site({ 'index.html': appPage, 'sw.js': '', _headers: text });
    expect(checkSite(dir)).toEqual([`${dir}: _headers puts the CSP on /sw.js`]);
  });

  it('refuses a front page over its weight budget, _headers not counted', () => {
    const dir = site({
      'index.html': frontPage,
      'assets/big.woff2': 'x'.repeat(FRONT_PAGE_BUDGET),
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    const problems = checkSite(dir, true);
    expect(problems).toHaveLength(1);
    const match = problems[0].match(
      new RegExp(
        `front page is (\\d+) bytes, over its ${FRONT_PAGE_BUDGET}-byte budget$`,
      ),
    );
    // The font counts in full; the page adds its compressed size on top.
    expect(Number(match?.[1])).toBeGreaterThan(FRONT_PAGE_BUDGET);
  });

  it("refuses an app whose startup code is over budget; lazy chunks don't count", () => {
    // Random text barely compresses, so it stands in for minified code.
    const code = (bytes: number) => randomBytes(bytes).toString('base64');
    const page = (script: string) =>
      appPage.replace(
        '</head>',
        `<script type="module" src="/assets/${script}"></script></head>`,
      );
    const lean = site({
      'index.html': page('index.js'),
      'assets/index.js': code(APP_STARTUP_BUDGET / 2),
      'assets/pdf.js': code(APP_STARTUP_BUDGET * 2), // loaded on first use
      _headers: headersFile(APP_CSP),
    });
    expect(checkSite(lean)).toEqual([]);
    const heavy = site({
      'index.html': page('index.js'),
      'assets/index.js': code(APP_STARTUP_BUDGET * 2),
      _headers: headersFile(APP_CSP),
    });
    expect(checkSite(heavy)).toEqual([
      expect.stringMatching(
        new RegExp(
          `startup code is \\d+ bytes, over its ${APP_STARTUP_BUDGET}-byte budget$`,
        ),
      ),
    ]);
  });

  it('names a linked file missing from the build', () => {
    const dir = site({
      'index.html': appPage.replace(
        '</head>',
        '<link rel="stylesheet" href="/assets/gone.css"></head>',
      ),
      _headers: headersFile(APP_CSP),
    });
    expect(checkSite(dir)).toEqual([
      `${dir}: index.html links /assets/gone.css, which is missing`,
    ]);
  });

  it('counts text as served, compressed, so words stay cheap', () => {
    // 2.5× the budget of plain text gzips to a few kilobytes.
    const words = '<p>Is my statement uploaded anywhere? No.</p>\n';
    const dir = site({
      'index.html':
        frontPage + words.repeat((FRONT_PAGE_BUDGET * 2.5) / words.length),
      'assets/site.css': 'p { margin: 0; }\n'.repeat(5_000),
      _headers: headersFile(FRONT_PAGE_CSP),
    });
    expect(checkSite(dir, true)).toEqual([]);
  });
});

describe('fontPreloads', () => {
  it('preloads the Latin subsets only, so ₹ and accents still load on demand', () => {
    expect(
      fontPreloads([
        'assets/figtree-latin-wght-normal-D_ZTVpCC.woff2',
        'assets/figtree-latin-ext-wght-normal-DCwSJGxG.woff2',
        'assets/bricolage-grotesque-latin-wght-normal-DLoelf7F.woff2',
        'assets/bricolage-grotesque-latin-ext-wght-normal-CcLUaPy7.woff2',
        'assets/index-CAYscYpc.css',
      ]),
    ).toEqual([
      'assets/figtree-latin-wght-normal-D_ZTVpCC.woff2',
      'assets/bricolage-grotesque-latin-wght-normal-DLoelf7F.woff2',
    ]);
  });
});

describe('SITES', () => {
  it('deploys each domain from its own folder and project', () => {
    expect(SITES.map((s) => s.domain)).toEqual([
      'my.kardabra.app',
      'demo.kardabra.app',
      'kardabra.app',
    ]);
    expect(new Set(SITES.map((s) => s.dir)).size).toBe(3);
    expect(new Set(SITES.map((s) => s.project)).size).toBe(3);
  });
});
