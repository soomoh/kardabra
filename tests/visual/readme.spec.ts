/**
 * The README's screenshots, taken from the demo site's sample data and
 * written straight to docs/images/. Run after a UI change:
 *   npx playwright test -c playwright.visual.config.ts readme
 * Each shot ends below a whole element (never mid-chart), and the demo's
 * own "this is a demo" bar is hidden: the README shows the app.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const DEMO = 'http://localhost:4175/';
const out = (name: string) =>
  fileURLToPath(new URL(`../../docs/images/${name}.png`, import.meta.url));

const DESKTOP = { width: 1280, height: 900 };
const PHONE = { width: 393, height: 852 };

async function settle(page: Page) {
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
}

async function openDemo(page: Page, hash = '') {
  await page.goto(DEMO + hash);
  await page.addStyleTag({ content: '.demo-bar { display: none }' });
  await expect(page.locator('.card-grid')).toBeVisible();
}

/** The page from the top down to `until`'s bottom edge, plus a margin
 * that stops short of whatever comes next, so the last thing shown is
 * whole and nothing after it peeks in. The phone's floating nav is hidden:
 * on a long page it would land over the middle of the shot. */
async function shotUntil(page: Page, name: string, until: string | Locator) {
  await page.addStyleTag({ content: '.pill-nav { display: none }' });
  await page.mouse.move(0, 0); // no hover left from the last click
  await settle(page);
  const target = typeof until === 'string' ? page.locator(until) : until;
  const bottom = await target.first().evaluate((el) => {
    const end = el.getBoundingClientRect().bottom + window.scrollY;
    const next = [...document.querySelectorAll('body *')]
      .map((other) => other.getBoundingClientRect().top + window.scrollY)
      .filter((top) => top > end + 0.5)
      .reduce((a, b) => Math.min(a, b), Infinity);
    return end + Math.min(24, (next - end) / 2);
  });
  await page.screenshot({
    path: out(name),
    fullPage: true,
    clip: {
      x: 0,
      y: 0,
      width: page.viewportSize()!.width,
      height: Math.floor(bottom),
    },
  });
}

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP, deviceScaleFactor: 2 });

  test('dashboard, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page);
    await expect(page.locator('.trends-section')).toBeVisible();
    await shotUntil(page, 'dashboard', '.trends-section');
  });

  test('card page, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page);
    await page.locator('.card-tile .card-open').first().click();
    await expect(
      page.getByRole('heading', { name: 'Statements', exact: true }),
    ).toBeVisible();
    // Down to the end of the statements list: the month's transactions
    // below run long.
    await shotUntil(
      page,
      'card',
      page.locator('section').filter({
        has: page.getByRole('heading', { name: 'Statements', exact: true }),
      }),
    );
  });

  test('insights, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page);
    await page.getByRole('link', { name: 'Insights', exact: true }).click();
    await expect(page.locator('.cost-list').first()).toBeVisible();
    await shotUntil(page, 'insights', 'section:has(.cost-list) >> nth=0');
  });
});

test.describe('phone', () => {
  test.use({ viewport: PHONE, deviceScaleFactor: 2 });

  test('dashboard, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page);
    await shotUntil(page, 'phone-dashboard', '.card-grid');
  });

  test('spend chart, light', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await openDemo(page);
    const chart = page.locator('.trends-section');
    await chart.scrollIntoViewIfNeeded();
    await settle(page);
    await chart.screenshot({ path: out('phone-chart') });
  });

  test('insights, dark', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await openDemo(page);
    await page.getByRole('link', { name: 'Insights', exact: true }).click();
    await expect(page.locator('.cost-list').first()).toBeVisible();
    await shotUntil(page, 'phone-insights', 'section:has(.cost-list) >> nth=0');
  });
});
