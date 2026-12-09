import { expect, type Page, test } from '@playwright/test';

// M3 in the browser: carry-over sections and markers, Upcoming, follow-ups.
// (Rollover across simulated midnights, time zones and DST is covered by the
// API tests in tests/worker/rollover.test.ts, which control the clock.)

test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-carry-${info.retry}-${Date.now()}@example.com`,
  });
});

const input = (page: Page) => page.locator('form.input-bar').getByRole('textbox');
const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();
async function add(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

test('a task written on yesterday carries over; yesterday shows where it went', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Previous day' }).click();
  await expect(page).toHaveURL(/\/day\//);
  await add(page, 'Call accountant about VAT');
  // It lands on today at once; yesterday keeps it, marked.
  await expect(row(page, 'Call accountant')).toContainText('carried → Today');

  await page.getByRole('button', { name: 'Today' }).first().click();
  const carried = page.locator('.day-section', { hasText: 'Carried over · 1' });
  await expect(carried).toBeVisible();
  await expect(carried.locator('.badge--carried')).toHaveText('from Yesterday · 1 day');

  // History shows the carry.
  await row(page, 'Call accountant').click();
  await expect(page.locator('.detail__history')).toContainText('Carried over');
});

test('back-filling yesterday: tick it there and it stays there, done', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Previous day' }).click();
  await add(page, 'Sent the November invoice');
  await page.getByRole('checkbox', { name: /Sent the November invoice/ }).check();
  await expect(row(page, 'Sent the November invoice')).toHaveClass(/is-done/);
  await expect(row(page, 'Sent the November invoice')).not.toContainText('carried');
  await page.reload();
  await expect(row(page, 'Sent the November invoice')).toHaveClass(/is-done/);
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(row(page, 'Sent the November invoice')).toHaveCount(0);
});

test('upcoming and follow-ups', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Renew Vodacom TLS certificate');
  await add(page, 'Book winter tyres >tomorrow');
  await expect(row(page, 'Book winter tyres')).toHaveCount(0);

  // Follow up the certificate task in a week.
  await row(page, 'Renew Vodacom').click();
  const panel = page.locator('aside.detail');
  await panel.getByRole('button', { name: 'Follow up' }).click();
  await panel
    .getByRole('textbox', { name: 'Follow-up task' })
    .fill('Check Vodacom installed the cert');
  // Quick picks: tomorrow (default) and in a week.
  await panel.locator('.follow-form .chip').nth(1).click();
  await panel.getByRole('button', { name: /^Create for / }).click();
  await expect(panel.locator('.follow-link')).toContainText('Check Vodacom installed the cert');
  await expect(panel.locator('.detail__history')).toContainText('Followed up');
  await page.keyboard.press('Escape');

  // Upcoming lists both, grouped by day.
  await page.getByRole('button', { name: /Upcoming · 2 tasks/ }).click();
  await expect(page).toHaveURL(/\/upcoming$/);
  const groups = page.locator('main.upcoming .day-section');
  await expect(groups).toHaveCount(2);
  await expect(groups.first()).toContainText('Tomorrow');
  await expect(groups.first()).toContainText('Book winter tyres');
  await expect(groups.nth(1)).toContainText('Check Vodacom installed the cert');

  // The follow-up links back to its source.
  await row(page, 'Check Vodacom').click();
  await expect(panel.locator('.follow-link')).toContainText('Follows up on');
  await panel.locator('.follow-link').getByRole('button').click();
  await expect(panel.locator('.detail__title')).toContainText('Renew Vodacom TLS certificate');

  // Back to today.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page).toHaveURL(/\/$/);
});
