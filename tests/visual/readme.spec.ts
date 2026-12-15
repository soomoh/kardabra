/**
 * The README's screenshots, taken from the demo site's sample data and
 * written straight to docs/images/. Run after a UI change:
 *   npx playwright test -c playwright.visual.config.ts readme
 * Each shot ends below a whole element (never mid-panel), and the demo's
 * own "this is a demo" bar is hidden: the README shows the app.
 *
 * Shots the README sets side by side share one shape (height over width),
 * or the shorter ones leave blank space beside the taller (user,
 * 2026-12-15). Content decides each shot's height, so the viewport's width
 * is what bends: each row's first shot sets the shape, and the others are
 * taken at whatever width gives the same shape.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DEMO = 'http://localhost:4175/';
const out = (name: string) =>
  fileURLToPath(new URL(`../../docs/images/${name}.png`, import.meta.url));

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 393, height: 852 };

/** Height over width of the first shot in each README row, set as the
 * row's tests run (in file order, one worker). */
const shapes: { desktop?: number; phone?: number } = {};

async function settle(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
}

async function openDemo(page: Page, hash = '') {
  await page.goto(DEMO + hash);
  await page.addStyleTag({ content: '.demo-bar { display: none }' });
}

/** Where the page around `until` leaves room to end a shot: `end` is its
 * bottom edge, `next` the top of whatever comes after it (or the page's
 * end). A shot ending between the two shows the element whole and
 * nothing after it. */
async function room(page: Page, until: Locator) {
  await settle(page);
  return until.first().evaluate((el) => {
    const end = el.getBoundingClientRect().bottom + window.scrollY;
    const next = [...document.querySelectorAll('body *')]
      .map((other) => other.getBoundingClientRect().top + window.scrollY)
      .filter((top) => top > end + 0.5)
      .reduce((a, b) => Math.min(a, b), document.documentElement.scrollHeight);
    return { end, next, last: document.documentElement.scrollHeight };
  });
}

/** The page from the top down to `until`, with a margin that stops short
 * of whatever comes next. With `shape`, the shot must have that height
 * over width: the viewport's width moves a few pixels at a time (the
 * page reflows) until a shot of that shape ends in the room below
 * `until`. The phone's floating nav is hidden: on a long page it would
 * land over the middle of the shot. */
async function shotUntil(
  page: Page,
  name: string,
  until: string | Locator,
  shape?: number | 'missing',
) {
  if (shape === 'missing')
    throw new Error(
      `${name}: run the whole readme spec; this shot takes its shape from its row's first`,
    );
  await page.addStyleTag({ content: '.pill-nav { display: none }' });
  await page.mouse.move(0, 0); // no hover left from the last click
  const target = typeof until === 'string' ? page.locator(until) : until;
  const { width: start, height } = page.viewportSize()!;
  const first = await room(page, target);
  const natural = (r: { end: number; next: number; last: number }) =>
    Math.floor(r.end + Math.min(24, (r.next - r.end) / 2));
  let width = start;
  let bottom = natural(first);
  if (shape !== undefined) {
    const guess = Math.round(natural(first) / shape);
    // Nearest widths first: guess, guess+1, guess-1, ...
    const tries = Array.from({ length: 41 }, (_, i) =>
      i % 2 ? guess + (i + 1) / 2 : guess - i / 2,
    );
    const fit = await (async () => {
      for (const w of tries) {
        await page.setViewportSize({ width: w, height });
        const r = await room(page, target);
        const h = Math.round(w * shape);
        // Up to 48px of margin; past the room below, the page ends there
        // (the next thing is painted over in the page's colour).
        if (h >= r.end + 8 && h <= Math.min(r.end + 48, r.last))
          return { w, h, r };
      }
      return null;
    })();
    expect(fit, `${name}: no width near ${guess} gives the shape`).not.toBe(
      null,
    );
    ({ w: width, h: bottom } = fit!);
    const { end, next } = fit!.r;
    if (bottom > next - 8) {
      await page.evaluate(
        (top) => {
          const cover = document.createElement('div');
          cover.style.cssText = `position:absolute;left:0;right:0;top:${top}px;height:${document.documentElement.scrollHeight - top}px;z-index:99;background:${getComputedStyle(document.documentElement).backgroundColor}`;
          document.body.append(cover);
        },
        Math.floor(end + Math.min(24, (next - end) / 2)),
      );
    }
  }
  await page.screenshot({
    path: out(name),
    fullPage: true,
    clip: { x: 0, y: 0, width, height: bottom },
  });
  return bottom / width;
}

test.describe.configure({ mode: 'serial' });

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP, deviceScaleFactor: 2 });

  test('dashboard, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page);
    await expect(page.locator('.trends-section')).toBeVisible();
    await shotUntil(page, 'dashboard', '.trends-section');
  });

  test('insights, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page, '#/insights');
    await expect(page.locator('.cost-list').first()).toBeVisible();
    // Down to the row of Largest purchases and Subscriptions: about as
    // tall as the card page's statements, so the pair shows at one scale.
    shapes.desktop = await shotUntil(
      page,
      'insights',
      'section:has(#subscriptions-heading)',
    );
  });

  test('card page, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page);
    await page.locator('.card-tile .card-open').first().click();
    await expect(
      page.getByRole('heading', { name: 'Statements', exact: true }),
    ).toBeVisible();
    // The list of statements, the newest closed: its transactions run
    // long.
    await page.locator('.statement-open .statement-row').click();
    await expect(page.locator('.statement-open')).toHaveCount(0);
    await shotUntil(
      page,
      'card',
      page.locator('section').filter({
        has: page.getByRole('heading', { name: 'Statements', exact: true }),
      }),
      shapes.desktop ?? 'missing',
    );
    // Far from the insights shot's width, the pair shows at two scales.
    const { width } = page.viewportSize()!;
    expect(width).toBeGreaterThan(1100);
    expect(width).toBeLessThan(1500);
  });
});

test.describe('phone', () => {
  test.use({ viewport: PHONE, deviceScaleFactor: 2 });

  test('dashboard, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page);
    await expect(page.locator('.trends-section')).toBeVisible();
    shapes.phone = await shotUntil(page, 'phone-dashboard', '.trends-section');
  });

  test('insights, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page, '#/insights');
    await expect(page.locator('.cost-list').first()).toBeVisible();
    await shotUntil(
      page,
      'phone-insights',
      'section:has(.cost-list) >> nth=0',
      shapes.phone ?? 'missing',
    );
    // A width far from a phone's would no longer look like one: change
    // what the shot shows instead.
    const { width } = page.viewportSize()!;
    expect(width).toBeGreaterThan(355);
    expect(width).toBeLessThan(440);
  });

  test('your data, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page, '#/data');
    const last = page.locator('main section.panel').last();
    await expect(last).toBeVisible();
    await shotUntil(page, 'phone-data', last, shapes.phone ?? 'missing');
    const { width } = page.viewportSize()!;
    expect(width).toBeGreaterThan(355);
    expect(width).toBeLessThan(440);
  });
});
