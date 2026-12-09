import { expect, type Page, test } from '@playwright/test';

// Regression (seen on CI): overlapping saves on a slow server. A day refetch
// reads the database before later saves commit, but its response arrives after
// those saves finish. The page must still end up showing every saved entry.
test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-race-${info.retry}-${Date.now()}@example.com`,
  });
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function slowNetwork(page: Page) {
  let posts = 0;
  // Later writes reach the server late (it is busy).
  await page.route('**/api/entries**', async (route) => {
    if (route.request().method() === 'GET') return route.continue();
    posts += 1;
    if (posts > 1) await sleep(250);
    await route.continue();
  });
  // Day refetches read the DB at once, but their responses arrive late.
  let gets = 0;
  await page.route('**/api/days/**', async (route) => {
    gets += 1;
    if (gets === 1) return route.continue();
    const res = await route.fetch();
    await sleep(500);
    await route.fulfill({ response: res });
  });
}

test('overlapping slow saves all end up on the page', async ({ page }) => {
  await slowNetwork(page);
  await page.goto('/');
  const input = page.locator('form.input-bar').getByRole('textbox');
  for (const t of ['Alpha', 'Bravo', 'Charlie']) {
    await input.fill(`${t} task`);
    await input.press('Enter');
  }
  const titles = page.locator('.task-list > [data-sort-id] .row__title');
  await expect(titles).toHaveText(['Alpha task', 'Bravo task', 'Charlie task']);
  // Still correct once every save and refetch has settled.
  await sleep(2500);
  await expect(titles).toHaveText(['Alpha task', 'Bravo task', 'Charlie task']);
});

test('a reschedule racing a tick does not come back', async ({ page }) => {
  await page.goto('/');
  const input = page.locator('form.input-bar').getByRole('textbox');
  for (const t of ['Keep me', 'Move me']) {
    await input.fill(t);
    await input.press('Enter');
  }
  const titles = page.locator('.task-list > [data-sort-id] .row__title');
  await expect(titles).toHaveText(['Keep me', 'Move me']);
  await sleep(500);
  await slowNetwork(page);
  await page.getByRole('checkbox', { name: /Keep me/ }).check();
  await page.locator('.row', { hasText: 'Move me' }).click();
  const panel = page.locator('aside.detail');
  await panel.getByRole('button', { name: 'Important' }).click();
  await panel.getByRole('button', { name: 'Close' }).first().click();
  await sleep(2500);
  await expect(
    page.locator('.row', { hasText: 'Move me' }).locator('.row__important'),
  ).toBeVisible();
  await expect(page.locator('.row', { hasText: 'Keep me' })).toHaveClass(/is-done/);
});
