/**
 * The Insights page over four months of one card: every section answers
 * from the imported statements, the range and card filter work, and the
 * card page links to its own insights.
 */
import { expect, test, type Page } from '@playwright/test';
import { insightsStatements } from './insightsData';

async function importFourMonths(page: Page) {
  await page.goto('/#/import');
  await page.locator('#statement-file-input').setInputFiles(insightsStatements);
  await page.getByRole('button', { name: 'Import 4 statements' }).click();
  await expect(page.locator('.card-grid')).toBeVisible();
}

test('insights answer from the statements, over the chosen months', async ({
  page,
}) => {
  // Four PDFs plus every section: 27 s on a cold browser (11 s warm),
  // too close to the 30 s default.
  test.slow();
  await page.goto('/#/insights');
  await expect(page.getByText('Import your statements to see')).toBeVisible();

  await importFourMonths(page);
  await page.getByRole('link', { name: 'Insights', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Insights' })).toBeVisible();
  await expect(page.locator('.insights-range')).toHaveText(
    'Jul 2025 to Oct 2025, from 4 statements.',
  );

  const where = page.getByRole('group', { name: 'Top merchants' });
  const merchant = (name: RegExp) =>
    where.locator('.cost-row').filter({ hasText: name });
  // Amazon's ₹200 refund comes off its purchases.
  await expect(where.locator('.cost-row').first()).toContainText('Croma');
  await expect(merchant(/^Amazon/)).toContainText(
    /^Amazon \(3 purchases, 1 refund\).*₹10,000\.00/,
  );
  // A merchant opens to the lines behind its total, refund included.
  await merchant(/^Amazon/)
    .locator('summary')
    .click();
  const amazonLines = page.getByRole('list', { name: 'Amazon: lines' });
  await expect(amazonLines.getByRole('listitem')).toHaveCount(4);
  await expect(amazonLines).toContainText('+₹200.00');
  // On a phone the bank's wording keeps most of the row: it was crushed
  // into a narrow table column (user, 2026-12-15).
  await page.setViewportSize({ width: 360, height: 800 });
  const share = await amazonLines
    .locator('li')
    .first()
    .evaluate(
      (li) =>
        li.querySelector('.line-payee')!.getBoundingClientRect().width /
        li.getBoundingClientRect().width,
    );
  expect(share).toBeGreaterThan(0.5);
  await page.setViewportSize({ width: 1280, height: 720 });

  const subs = page.getByRole('list', { name: 'Subscriptions' });
  await expect(
    subs.getByRole('listitem').filter({ hasText: 'Netflix' }),
  ).toContainText('Up from ₹499.00');
  await expect(page.getByText('a month goes to 2 monthly')).toBeVisible();

  // Two spellings of one shop's web address are one merchant.
  await expect(merchant(/^BigBasket/)).toContainText(
    /^BigBasket \(2 purchases\)/,
  );

  const costs = page.locator('section[aria-labelledby="costs-heading"]');
  const row = (label: RegExp) =>
    costs.locator('.cost-row').filter({ hasText: label });
  await expect(row(/^Annual fee/)).toContainText('₹499.00');
  await expect(row(/^Other fees/)).toContainText('₹700.00');
  await expect(row(/^GST/)).toContainText('₹126.00');
  await expect(row(/^Interest/)).toContainText('₹450.00');
  // Markup and its GST, plus three DCC lines.
  await expect(row(/^Foreign currency markup/)).toContainText('₹284.44');
  await expect(row(/^Cashback/)).toContainText('+₹50.00');
  // A fee opens to the lines that charged it.
  await row(/^Other fees/)
    .locator('summary')
    .click();
  await expect(
    page.getByRole('list', { name: 'Other fees: lines' }),
  ).toContainText('LATE PAYMENT FEE');
  // The DCC markup recurs monthly but is a charge, not a subscription.
  await expect(subs).not.toContainText('DCC');

  await expect(page.locator('.credit-pct')).toHaveText('36%');
  await expect(page.getByText(/more than 30% of a limit/)).toBeVisible();

  await expect(
    page.getByRole('list', { name: 'Possible duplicates' }),
  ).toContainText('COOL COFFEE');

  // The last 3 months leave July out.
  await page.getByText('Last 3 months').click();
  await expect(page.locator('.insights-range')).toHaveText(
    'Aug 2025 to Oct 2025, from 3 statements.',
  );
  await expect(merchant(/^Amazon/)).toContainText('₹5,500.00');
});

test('the card page links to its own insights, and Back returns', async ({
  page,
}) => {
  await importFourMonths(page);
  await page.locator('.card-open').first().click();
  await page.getByRole('link', { name: 'Spend insights' }).click();
  await expect(page).toHaveURL(/#\/insights\/[^/]+$/);
  // Exact: the card page's "Rename card" button also says Card, and it can
  // still be on screen for a moment after the link is clicked.
  const cardSelect = page.getByRole('combobox', { name: 'Card', exact: true });
  await expect(cardSelect).not.toHaveValue('');

  // selectOption doesn't focus the select; a keyboard user's would be.
  await cardSelect.focus();
  await cardSelect.selectOption({ label: 'All cards' });
  await expect(page).toHaveURL(/#\/insights$/);
  // Same page, other card: focus stays on the select that changed it.
  await expect(cardSelect).toBeFocused();
  await page.goBack();
  await expect(page).toHaveURL(/#\/insights\/[^/]+$/);
  await page.getByRole('link', { name: /Back to/ }).click();
  await expect(page.getByRole('heading', { name: 'Statements' })).toBeVisible();
});

test('rename a merchant once: it merges, sticks, and can be undone', async ({
  page,
}) => {
  await importFourMonths(page);
  await page.getByRole('link', { name: 'Insights', exact: true }).click();
  const where = page.getByRole('group', { name: 'Top merchants' });
  const merchant = (name: RegExp) =>
    where.locator('.cost-row').filter({ hasText: name });

  const renameList = page.getByRole('button', { name: 'Rename merchants' });
  const field = page.getByRole('textbox', { name: 'Name for COOL COFFEE' });

  // Escape leaves every name as it was, and focus back on the button.
  await renameList.click();
  await expect(field).toHaveValue('COOL COFFEE');
  await expect(
    page.getByRole('textbox', { name: /^Name for / }).first(),
  ).toBeFocused();
  await field.fill('Something else');
  await field.press('Escape');
  await expect(renameList).toBeFocused();
  await expect(merchant(/^COOL COFFEE/)).toBeVisible();

  // Naming it as another merchant makes the two one.
  await renameList.click();
  await field.fill('Swiggy');
  await page.getByRole('button', { name: 'Save' }).click();
  const swiggy = merchant(/^Swiggy/);
  await expect(swiggy.locator('summary')).toContainText(
    /^Swiggy \(6 purchases\).*₹6,920\.00/,
  );
  await expect(where).not.toContainText('COOL COFFEE (');
  await expect(swiggy.locator('summary')).toBeFocused();
  const said = page.locator('.insights-page p[role="status"]');
  await expect(said).toHaveText('Renamed to Swiggy.');
  await swiggy.locator('summary').click();
  await expect(swiggy).toContainText('Renamed from COOL COFFEE');

  // It sticks.
  await page.reload();
  await expect(merchant(/^Swiggy/).locator('summary')).toContainText(
    '(6 purchases)',
  );

  // And comes apart again, from the same list edit.
  await renameList.click();
  await page
    .getByRole('checkbox', { name: 'Use the bank’s name, COOL COFFEE' })
    .check();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(merchant(/^COOL COFFEE/).locator('summary')).toContainText(
    '(2 purchases)',
  );
  await expect(merchant(/^COOL COFFEE/).locator('summary')).toBeFocused();
  await expect(said).toHaveText('COOL COFFEE has the bank’s name again.');
  await expect(merchant(/^Swiggy/).locator('summary')).toContainText(
    '(4 purchases)',
  );
});
