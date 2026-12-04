/**
 * Builds the three sites for Cloudflare Pages, each into its own folder
 * under `dist-sites/`, with a `_headers` file per site, then checks the
 * output. Run with `npm run build:sites`; `npm run deploy` runs it too.
 *
 *   app   → my.kardabra.app    the app (npm run build)
 *   demo  → demo.kardabra.app  the same app built with VITE_DEMO=1
 *   www   → kardabra.app       one short page from `site/`
 *
 * The check is the release gate for headers: a site without its `_headers`,
 * a missing header, a header CSP that differs from the page's meta CSP, an
 * external request on the front page, or a front page over its weight
 * budget fails the build, so `deploy` can't upload it.
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const OUT = 'dist-sites';

export interface Site {
  /** Folder under `dist-sites/`. */
  dir: string;
  /** The Cloudflare Pages project it deploys to. */
  project: string;
  domain: string;
}

export const SITES: readonly Site[] = [
  { dir: 'app', project: 'kardabra-app', domain: 'my.kardabra.app' },
  { dir: 'demo', project: 'kardabra-demo', domain: 'demo.kardabra.app' },
  { dir: 'www', project: 'kardabra-www', domain: 'kardabra.app' },
];

/** The front page runs no inline script and loads nothing but its own files. */
export const FRONT_PAGE_CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "font-src 'self'",
  "img-src 'self'",
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

/**
 * What a visitor downloads for the front page, in bytes: text files as
 * they're served (compressed), fonts and icons as they are. Counted this
 * way so words stay cheap while an image, a font or a library still trips
 * it (user, 2026-12-04; about 98 kB then, with the FAQ).
 */
export const FRONT_PAGE_BUDGET = 120_000;

/**
 * The app's startup code, gzipped: the page and the scripts and styles it
 * links (pdf.js and fonts load later, on use). About 128 kB when set
 * (2026-12-04, audit); the headroom is for features, not for a library.
 */
export const APP_STARTUP_BUDGET = 150_000;

/** Served compressed by the host; everything else is already compressed. */
const TEXT_FILES = new Set(['.html', '.css', '.js', '.svg', '.json', '.txt']);

/** Headers every site must send, checked by name under the `/*` rule. */
export const REQUIRED_HEADERS = [
  'Content-Security-Policy',
  'Strict-Transport-Security',
  'X-Content-Type-Options',
  'X-Frame-Options',
  'Referrer-Policy',
  'Permissions-Policy',
  'Cross-Origin-Opener-Policy',
] as const;

/**
 * The `_headers` file for one site, given the CSP its page carries as a
 * meta tag. The header adds `frame-ancestors`, which browsers ignore in a
 * meta tag; HSTS, which only a header can send (`.app` is HSTS-preloaded
 * anyway); and noindex on the `*.pages.dev` address, so search engines
 * only know the real domain (data saved there would be stranded on it).
 *
 * The service worker is served without the CSP: a worker takes its policy
 * from its own script's response, and `connect-src 'none'` there would
 * block the fetches it caches the app with, so installing would fail.
 * `src/pwa/sw.js` keeps itself to its own origin instead.
 */
export function headersFile(csp: string): string {
  return `/*
  Content-Security-Policy: ${csp}; frame-ancestors 'none'
  Strict-Transport-Security: max-age=63072000; includeSubDomains
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
  Cross-Origin-Opener-Policy: same-origin

/sw.js
  ! Content-Security-Policy

/assets/*
  Cache-Control: public, max-age=31536000, immutable

https://:project.pages.dev/*
  X-Robots-Tag: noindex

https://:version.:project.pages.dev/*
  X-Robots-Tag: noindex
`;
}

/** The CSP from a built page's meta tag, or null when it has none. */
export function metaCsp(html: string): string | null {
  const match = html.match(
    /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/,
  );
  return match ? match[1] : null;
}

/** The headers under the `/*` rule of a `_headers` file, by name. */
export function parseRootHeaders(text: string): Map<string, string> {
  const headers = new Map<string, string>();
  let inRoot = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) {
      inRoot = line.trim() === '/*';
      continue;
    }
    if (!inRoot) continue;
    const colon = line.indexOf(':');
    if (colon > 0) {
      headers.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
    }
  }
  return headers;
}

function filesIn(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((name) => join(dir, name))
    .filter((path) => statSync(path).isFile());
}

/**
 * What's wrong with one built site folder; an empty list means it may ship.
 * `frontPage` adds the front page's rules: no external requests, the
 * weight budget, and its own CSP (the app's comes from its meta tag).
 */
export function checkSite(dir: string, frontPage = false): string[] {
  const problems: string[] = [];
  const indexPath = join(dir, 'index.html');
  const headersPath = join(dir, '_headers');
  if (!existsSync(indexPath)) return [`${dir}: no index.html`];
  if (!existsSync(headersPath)) return [`${dir}: no _headers file`];
  const html = readFileSync(indexPath, 'utf8');
  const headers = parseRootHeaders(readFileSync(headersPath, 'utf8'));
  for (const name of REQUIRED_HEADERS) {
    if (!headers.get(name)) problems.push(`${dir}: _headers lacks ${name}`);
  }
  const expected = frontPage ? FRONT_PAGE_CSP : metaCsp(html);
  if (expected === null) {
    problems.push(`${dir}: index.html has no CSP meta tag`);
  } else if (
    headers.get('Content-Security-Policy') !==
    `${expected}; frame-ancestors 'none'`
  ) {
    problems.push(`${dir}: the _headers CSP differs from the page's`);
  }
  if (
    existsSync(join(dir, 'sw.js')) &&
    !/^\/sw\.js\n {2}! Content-Security-Policy$/m.test(
      readFileSync(headersPath, 'utf8'),
    )
  ) {
    problems.push(`${dir}: _headers puts the CSP on /sw.js`);
  }
  if (!frontPage) {
    const weight = appStartupWeight(dir);
    if (typeof weight === 'string') {
      problems.push(`${dir}: ${weight}`);
    } else if (weight > APP_STARTUP_BUDGET) {
      problems.push(
        `${dir}: startup code is ${weight} bytes, over its ${APP_STARTUP_BUDGET}-byte budget`,
      );
    }
    return problems;
  }

  // Links out (<a href>) are fine; any other attribute naming another site
  // (`https://` or protocol-relative `//`) is something the page fetches.
  const external =
    /\b(?:src|href|srcset|action|data|url)\s*=\s*["']?[^"'\s>]*(?:https?:)?\/\//i;
  for (const path of filesIn(dir)) {
    const name = relative(dir, path);
    if (name.endsWith('.html')) {
      const text = readFileSync(path, 'utf8').replace(/<a\b[^>]*>/gi, '');
      if (external.test(text)) {
        problems.push(`${dir}: ${name} loads something from another site`);
      }
    } else if (name.endsWith('.css') || name.endsWith('.js')) {
      if (
        /(?:https?:)?\/\/[a-z0-9-]+\.[a-z]/i.test(readFileSync(path, 'utf8'))
      ) {
        problems.push(`${dir}: ${name} refers to another site`);
      }
    }
  }
  const weight = frontPageWeight(dir);
  if (weight > FRONT_PAGE_BUDGET) {
    problems.push(
      `${dir}: front page is ${weight} bytes, over its ${FRONT_PAGE_BUDGET}-byte budget`,
    );
  }
  return problems;
}

/** Gzipped bytes of index.html and the local scripts and styles it links;
 * a linked file missing from the build is a problem, not a crash. */
export function appStartupWeight(dir: string): number | string {
  const html = readFileSync(join(dir, 'index.html'));
  const linked = [
    ...html.toString('utf8').matchAll(/(?:src|href)="\/([^"]+\.(?:js|css))"/g),
  ].map((m) => m[1]);
  const missing = linked.find((name) => !existsSync(join(dir, name)));
  if (missing !== undefined)
    return `index.html links /${missing}, which is missing`;
  return [html, ...linked.map((name) => readFileSync(join(dir, name)))].reduce(
    (sum, bytes) => sum + gzipSync(bytes, { level: 9 }).length,
    0,
  );
}

/**
 * Bytes a visitor can download: every served file, text gzipped at the
 * strongest level (hosts often send brotli, which is smaller, so this errs
 * high). Host control files (`_headers`) aren't served. Font subsets a
 * page never needs still count, so the number errs high there too.
 */
export function frontPageWeight(dir: string): number {
  return filesIn(dir)
    .filter((path) => !relative(dir, path).startsWith('_'))
    .reduce(
      (sum, path) =>
        sum +
        (TEXT_FILES.has(extname(path))
          ? gzipSync(readFileSync(path), { level: 9 }).length
          : statSync(path).size),
      0,
    );
}

/**
 * The built font files the front page preloads: the Latin subsets of the
 * body and display faces, which every visitor needs for the first screen.
 * Fetched with the CSS instead of after it, they arrive before first paint
 * on most connections, so the text doesn't shift when they swap in. The
 * Latin Extended subsets only cover ₹ and accents; they load on demand.
 */
export function fontPreloads(files: readonly string[]): string[] {
  return files.filter((name) => /-latin-wght-normal-[^/]+\.woff2$/.test(name));
}

function run(command: string, args: string[], env: NodeJS.ProcessEnv = {}) {
  execFileSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, ...env },
  });
}

async function buildAll(): Promise<void> {
  run('npx', ['tsc', '--noEmit']);
  run('npx', ['vite', 'build', '--outDir', `${OUT}/app`, '--emptyOutDir']);
  run('npx', ['vite', 'build', '--outDir', `${OUT}/demo`, '--emptyOutDir'], {
    VITE_DEMO: '1',
  });
  // The front page: plain HTML and CSS, built by Vite only so it shares the
  // app's tokens and self-hosted fonts. No config file: none of the app's
  // plugins (React, CSP meta, service worker) apply to it.
  const { build } = await import('vite');
  await build({
    configFile: false,
    root: 'site',
    publicDir: 'public',
    logLevel: 'warn',
    build: { outDir: `../${OUT}/www`, emptyOutDir: true },
    plugins: [
      {
        name: 'kardabra-font-preload',
        transformIndexHtml: {
          order: 'post',
          handler: (_html, ctx) => {
            const fonts = fontPreloads(Object.keys(ctx.bundle ?? {}));
            // Body and display face; fewer means the font files were
            // renamed, and the layout shift would come back unnoticed.
            if (fonts.length !== 2) {
              throw new Error(
                `Expected 2 Latin font files to preload, found ${fonts.length}: check fontPreloads`,
              );
            }
            return fonts.map((name) => ({
              tag: 'link',
              // crossorigin: fonts are fetched in CORS mode, even from the
              // page's own origin; without it the preload goes unused.
              attrs: {
                rel: 'preload',
                href: `/${name}`,
                as: 'font',
                type: 'font/woff2',
                crossorigin: '',
              },
              injectTo: 'head' as const,
            }));
          },
        },
      },
    ],
  });
  for (const icon of ['favicon-32.png', 'apple-touch-icon.png']) {
    copyFileSync(`public/icons/${icon}`, `${OUT}/www/${icon}`);
  }

  for (const site of SITES) {
    const dir = join(OUT, site.dir);
    const csp =
      site.dir === 'www'
        ? FRONT_PAGE_CSP
        : metaCsp(readFileSync(join(dir, 'index.html'), 'utf8'));
    if (csp === null) throw new Error(`${dir}/index.html has no CSP meta tag`);
    writeFileSync(join(dir, '_headers'), headersFile(csp));
  }

  const problems = SITES.flatMap((site) =>
    checkSite(join(OUT, site.dir), site.dir === 'www'),
  );
  if (problems.length) {
    console.error(`\nThe sites are not ready:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  const weight = frontPageWeight(join(OUT, 'www'));
  console.log(
    `\nBuilt ${SITES.map((s) => `${OUT}/${s.dir}`).join(', ')}; headers checked; ` +
      `front page ${weight} of ${FRONT_PAGE_BUDGET} bytes.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await buildAll();
}
