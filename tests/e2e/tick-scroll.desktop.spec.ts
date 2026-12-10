import { expect, test } from '@playwright/test';
import { addTask } from './helpers';

test('ticking a task sinks it without scrolling the page', async ({ page }) => {
  await page.goto('/');
  for (let i = 1; i <= 16; i++) await addTask(page, `Scroll task ${String(i).padStart(2, '0')}`);
  await page.keyboard.press('Escape');
  const names = () =>
    page.locator('.task-list > [data-sort-id] > .row .row__title').allTextContents();
  await expect.poll(async () => (await names()).at(-1)).toBe('Scroll task 16');

  const target = page.locator('.row', { hasText: 'Scroll task 08' }).first();
  await target.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const before = await page.evaluate(() => window.scrollY);
  expect(before).toBeGreaterThan(0);

  await target.getByRole('checkbox').click();
  await expect.poll(async () => (await names()).at(-1)).toBe('Scroll task 08');
  await page.waitForTimeout(300); // let a server refresh land too
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
});
