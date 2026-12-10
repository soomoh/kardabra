/**
 * Every main screen in both themes, at desktop and phone width, from the
 * synthetic fixtures plus five generated months of history (so the trends
 * chart has shape). For reading by eye after a UI change; asserts nothing
 * beyond the screens loading.
 */
import { expect, test, type Page } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { insightsStatements } from '../e2e/insightsData';
import {
  axisRows,
  hdfcRows,
  noCardNumberRows,
  savingsRows,
} from '../fixtures/statements';
import { pdfUpload } from '../fixtures/textPdf';

const fixture = (name: string) =>
  fileURLToPath(new URL(`../fixtures/${name}`, import.meta.url));

const VIEWPORTS = [
  { tag: 'desktop', viewport: { width: 1200, height: 900 } },
  { tag: 'phone', viewport: { width: 393, height: 852 } },
] as const;

async function shot(page: Page, name: string) {
  // The opening fades panels in: shoot the settled page, not a frame of it.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== 'running'),
  );
  // Nothing may widen the page sideways (a phone would scroll horizontally).
  // The message names the widest offenders, so a failure says where to look.
  const offenders = await page.evaluate(() => {
    if (document.documentElement.scrollWidth <= window.innerWidth) return [];
    return [...document.querySelectorAll('body *')]
      .map((el) => ({ el, right: el.getBoundingClientRect().right }))
      .filter(({ right }) => right > window.innerWidth + 0.5)
      .slice(0, 5)
      .map(
        ({ el, right }) =>
          `${el.tagName.toLowerCase()} in .${el.closest('[class]')?.classList[0]} (${Math.round(right)}px)`,
      );
  });
  expect(offenders, `${name}: page wider than the viewport`).toEqual([]);
  await page.screenshot({
    path: test.info().outputPath(`${name}.png`),
    fullPage: true,
  });
}

/** Five earlier months per card, paid, so the chart has a history. */
async function seedHistory(page: Page) {
  await page.evaluate(async () => {
    // Resolved by the dev server in the page, not by TypeScript.
    const url = '/src/db/db.ts';
    const db = (await import(
      /* @vite-ignore */ url
    )) as typeof import('../../src/db/db');
    const conn = await db.openKardabraDb();
    const cards = await db.getAllCards(conn);
    const cycles = await db.getAllCycles(conn);
    const latest = cycles
      .map((c) => c.period)
      .sort()
      .at(-1)!;
    let [year, month] = latest.split('-').map(Number);
    for (let k = 1; k <= 5; k++) {
      month -= 1;
      if (month === 0) [year, month] = [year - 1, 12];
      const period = `${year}-${String(month).padStart(2, '0')}`;
      for (const [i, card] of cards.entries()) {
        await db.upsertCycle(conn, {
          cardId: card.id,
          period,
          dueDateISO: null,
          source: 'statement',
          // The latest seeded month is small and uneven (₹3,000 / ₹500 /
          // ₹1,200), to check that segment sizes stay proportional.
          spend:
            k === 1
              ? [3000, 500, 1200][i % 3]
              : 4000 + ((k * 3 + i * 7) % 9) * 2100 + i * 3000,
          paidAt: '2025-01-01',
        });
      }
    }
    conn.close();
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  for (const { tag, viewport } of VIEWPORTS) {
    test.describe(`${colorScheme} ${tag}`, () => {
      test.use({ colorScheme, viewport, deviceScaleFactor: 1 });

      test('screens', async ({ page }) => {
        // When the fixture statements are current, so due dates, statuses
        // and the "bills are in" headline read as they would in use.
        await page.clock.setFixedTime(new Date('2025-11-10T10:00:00'));
        await page.goto('/');
        await shot(page, 'empty');

        await page.getByRole('link', { name: 'Import', exact: true }).click();
        await expect(page.locator('.dropzone')).toBeVisible();
        await shot(page, 'import');
        await page
          .locator('#statement-file-input')
          .setInputFiles(fixture('pdf_statement_locked.pdf'));
        await page.getByLabel('Name as on your card').fill('Jane Doe');
        await page.getByLabel(/Date of birth/).fill('01/01/1990');
        await page.getByRole('button', { name: 'Unlock' }).click();
        await expect(page.getByRole('alert')).toBeVisible();
        await shot(page, 'unlock-retry');
        await page.getByRole('button', { name: 'Skip this file' }).click();
        await page.getByRole('button', { name: 'Cancel' }).click();

        await page.locator('#statement-file-input').setInputFiles([
          pdfUpload('hdfc_style.pdf', hdfcRows),
          pdfUpload('axis_style.pdf', axisRows),
          pdfUpload('no_card_number.pdf', noCardNumberRows),
          pdfUpload('savings.pdf', savingsRows),
          // Read but not placed: offers "Report this problem".
          pdfUpload('odd_bank.pdf', [
            ['Statement Date', '13/10/2025'],
            ['ZORBLAX QUENTIN', '800.00'],
          ]),
        ]);
        await expect(
          page.getByRole('heading', { name: 'Review and import' }),
        ).toBeVisible();
        await shot(page, 'review');
        await page.getByRole('button', { name: 'Report this problem' }).click();
        await page.getByText('See the report').click();
        await page.screenshot({
          path: test.info().outputPath('report.png'),
        });
        await page.getByRole('button', { name: 'Next' }).click();
        await page.screenshot({
          path: test.info().outputPath('report-layout.png'),
        });
        await page.keyboard.press('Escape');
        await page.getByLabel('Due day of the month').fill('15');
        await page
          .getByRole('button', { name: /^Import \d+ statements?$/ })
          .click();
        await expect(page.locator('.card-grid')).toBeVisible();

        await seedHistory(page);
        await page.reload();
        await expect(page.locator('.trends-section')).toBeVisible();
        await shot(page, 'dashboard');
        // The small month's breakdown, opened by tapping its column.
        await page.locator('.trends-hit').nth(4).click();
        await expect(page.locator('.trends-tooltip')).toBeVisible();
        await shot(page, 'chart-month');
        await page.keyboard.press('Escape');
        await page.getByRole('button', { name: 'Table', exact: true }).click();
        await shot(page, 'trends-table');

        await page.locator('.card-tile .card-open').first().click();
        await expect(
          page.getByRole('heading', { name: 'Transactions' }),
        ).toBeVisible();
        await shot(page, 'card');

        await page
          .getByRole('link', { name: 'Your data', exact: true })
          .click();
        await page.getByRole('button', { name: 'Download backup' }).click();
        await expect(page.locator('.passphrase')).toBeVisible();
        await shot(page, 'data-backup');
        await page
          .getByRole('button', { name: 'I’ve saved it, download backup' })
          .click();
        await expect(page.locator('.inline-notice')).toBeVisible();
        await shot(page, 'data-backup-done');
        await page.getByRole('button', { name: 'Download CSV' }).click();
        const exported = page
          .locator('.inline-notice')
          .filter({ hasText: /^Your export/ });
        await expect(exported).toBeVisible();
        await shot(page, 'data-export-done');
        await page.getByRole('button', { name: 'Erase everything' }).click();
        await shot(page, 'data');
      });

      test('demo', async ({ page }) => {
        // The demo site (playwright.config.ts): it loads the sample itself.
        await page.goto('http://localhost:4175/');
        await expect(page.locator('.card-grid')).toBeVisible();
        await shot(page, 'demo-dashboard');
        await page.getByRole('link', { name: 'Import', exact: true }).click();
        await shot(page, 'demo-import');
      });

      test('due badge', async ({ page }) => {
        // hdfcRows is due 2 Nov 2025: five days out, tomorrow, and today.
        await page.clock.setFixedTime(new Date('2025-10-28T10:00:00'));
        await page.goto('/#/import');
        await page
          .locator('#statement-file-input')
          .setInputFiles([pdfUpload('hdfc_style.pdf', hdfcRows)]);
        await page.getByRole('button', { name: 'Import 1 statement' }).click();
        await expect(page.locator('.card-grid')).toBeVisible();
        const badge = page.locator('.due-badge');
        for (const [day, name] of [
          ['28', 'days'],
          ['01', 'tomorrow'],
          ['02', 'today'],
        ] as const) {
          const month = day === '28' ? '10' : '11';
          await page.clock.setFixedTime(
            new Date(`2025-${month}-${day}T10:00:00`),
          );
          await page.reload();
          await expect(badge).toBeVisible();
          await page.waitForFunction(() =>
            document.getAnimations().every((a) => a.playState !== 'running'),
          );
          // Caption, figure and unit each stay on one line, inside the
          // scallop: a wrapped word doubles its line's height.
          const parts = await badge
            .locator('.due-badge-text > *')
            .evaluateAll((els) =>
              els.map((el) => {
                const box = el.getBoundingClientRect();
                const style = getComputedStyle(el);
                const line =
                  parseFloat(style.lineHeight) ||
                  parseFloat(style.fontSize) * 1.2;
                return { text: el.textContent, height: box.height, line };
              }),
            );
          for (const part of parts)
            expect(part.height, `${name}: "${part.text}" wrapped`).toBeLessThan(
              part.line * 1.5,
            );
          const outer = (await badge.boundingBox())!;
          const text = (await badge.locator('.due-badge-text').boundingBox())!;
          expect(text.x, `${name}: text outside the badge`).toBeGreaterThan(
            outer.x,
          );
          expect(text.x + text.width).toBeLessThan(outer.x + outer.width);
          await badge.screenshot({
            path: test.info().outputPath(`badge-${name}.png`),
          });
        }
      });

      test('insights', async ({ page }) => {
        await page.clock.setFixedTime(new Date('2025-10-20T10:00:00'));
        await page.goto('/#/import');
        await page
          .locator('#statement-file-input')
          .setInputFiles(insightsStatements);
        await page.getByRole('button', { name: 'Import 4 statements' }).click();
        await expect(page.locator('.card-grid').first()).toBeVisible();
        await page.getByRole('link', { name: 'Insights', exact: true }).click();
        await expect(page.locator('.cost-list').first()).toBeVisible();
        // The top merchant, open to its lines.
        await page.locator('.cost-row summary').first().click();
        // And a cost, open to its lines.
        await page
          .locator('section[aria-labelledby="costs-heading"] summary')
          .first()
          .click();
        await shot(page, 'insights');

        // A merchant renamed into another, then the list in edit mode.
        const renameList = page.getByRole('button', {
          name: 'Rename merchants',
        });
        await renameList.click();
        await page
          .getByRole('textbox', { name: 'Name for COOL COFFEE' })
          .fill('Swiggy');
        await page.getByRole('button', { name: 'Save' }).click();
        await expect(
          page.locator('.cost-row').filter({ hasText: /^Swiggy/ }),
        ).toBeVisible();
        await renameList.click();
        await shot(page, 'insights-renamed');
      });
    });
  }
}
