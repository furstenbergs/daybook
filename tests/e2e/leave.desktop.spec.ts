import { expect, type Page, test } from '@playwright/test';
import { addTask as add, taskBox } from './helpers';

// Work days and leave (DECISIONS.md, 2026-12-14): work spaces are hidden on leave days.

test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-leave-${info.retry}-${Date.now()}@example.com`,
  });
});

const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();

test('leave hides work spaces on its days, with a way to peek', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Patch the RDS cluster');
  await page.locator('.composer__spaces').getByRole('button', { name: 'Personal' }).click();
  await taskBox(page).fill('Buy a Christmas tree');
  await taskBox(page).press('Enter');
  await page.keyboard.press('Escape');
  await expect(row(page, 'Patch the RDS cluster')).toBeVisible();

  // Mark Work as a work space; add leave covering today.
  await page.getByRole('button', { name: 'Settings' }).click();
  const workRow = page.locator('.space-admin__row').first();
  await workRow.getByRole('checkbox', { name: /Work space/ }).check();
  await expect(workRow.getByRole('checkbox', { name: /Work space/ })).toBeChecked();
  // Work days: Saturday is off by default.
  const workDays = page.getByRole('group', { name: 'Work days' });
  await expect(workDays.getByRole('button', { name: 'Sat', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(workDays.getByRole('button', { name: 'Mon', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  const today = await page.evaluate(async () => (await (await fetch('/api/me')).json()).today);
  await page.getByLabel('First day off').fill(today);
  await page.getByLabel('Last day off').fill(today);
  await page.getByRole('button', { name: 'Add leave' }).click();
  await expect(page.locator('.leave-list__row')).toContainText('now');

  // Today: work is hidden, personal stays.
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page.locator('.leave-banner')).toContainText('On leave until');
  await expect(row(page, 'Buy a Christmas tree')).toBeVisible();
  await expect(row(page, 'Patch the RDS cluster')).toHaveCount(0);
  await expect(page.locator('.sidebar')).not.toContainText('Work');

  // Peek, then hide again.
  await page.getByRole('button', { name: 'Show work' }).click();
  await expect(row(page, 'Patch the RDS cluster')).toBeVisible();
  await page.getByRole('button', { name: 'Hide work' }).click();
  await expect(row(page, 'Patch the RDS cluster')).toHaveCount(0);

  // Search still finds it.
  await page.goto('/search?q=RDS');
  await expect(page.locator('main')).toContainText('Patch the RDS cluster');

  // Removing the leave brings work back.
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Remove leave' }).click();
  await expect(page.locator('.leave-list__row')).toHaveCount(0);
  await page.goto('/');
  await expect(page.locator('.leave-banner')).toHaveCount(0);
  await expect(row(page, 'Patch the RDS cluster')).toBeVisible();
});
