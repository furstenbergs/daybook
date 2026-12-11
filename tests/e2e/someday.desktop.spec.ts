import { expect, type Page, test } from '@playwright/test';
import { addTask as add } from './helpers';

// Someday: tasks without a day, moved there and back (DECISIONS.md, 2026-12-11).

test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-someday-${info.retry}-${Date.now()}@example.com`,
  });
});

const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();

test('move a task to Someday and pick it up again', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Sort the photo archive');
  await add(page, 'Clean the garage >someday');
  await expect(row(page, 'Clean the garage')).toHaveCount(0);

  // From the detail panel to Someday.
  await row(page, 'Sort the photo archive').click();
  const panel = page.locator('aside.detail');
  await panel.getByRole('button', { name: 'Move to Someday' }).click();
  await expect(panel).toContainText('In Someday since today');
  await expect(panel.locator('.detail__history')).toContainText('Moved to Someday');
  await page.keyboard.press('Escape');
  await expect(row(page, 'Sort the photo archive')).toHaveCount(0);

  // Today links to the list; the sidebar counts it.
  await page.getByRole('button', { name: 'Someday · 2 tasks' }).click();
  await expect(page).toHaveURL(/\/someday$/);
  await expect(page.getByRole('heading', { name: 'Someday', level: 1 })).toBeVisible();
  await expect(row(page, 'Sort the photo archive')).toContainText('added today');
  await expect(row(page, 'Clean the garage')).toBeVisible();

  // Add one straight to Someday from the list.
  await add(page, 'Learn to solder');
  await expect(row(page, 'Learn to solder')).toBeVisible();

  // Do it today: back on today's page, gone from Someday.
  await row(page, 'Clean the garage').click();
  await panel.getByRole('button', { name: 'Do today' }).click();
  await page.keyboard.press('Escape');
  await expect(row(page, 'Clean the garage')).toHaveCount(0);
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(row(page, 'Clean the garage')).toBeVisible();
  await row(page, 'Clean the garage').click();
  await expect(panel.locator('.detail__history')).toContainText('Moved to Today');
});
