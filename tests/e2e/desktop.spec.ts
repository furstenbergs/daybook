import { expect, type Page, test } from '@playwright/test';

// Each test (and each retry) runs as its own fresh user, so data never leaks
// between tests. The header is honoured only when ENVIRONMENT=development.
test.beforeEach(async ({ page }, info) => {
  const id = `${info.project.name}-${info.testId}-${info.retry}-${Date.now()}`;
  await page.setExtraHTTPHeaders({ 'x-daybook-dev-user': `e2e-${id}@example.com` });
});

// Main flow on a desktop width (SPEC M2 acceptance): plan a day, tick things
// off, add notes to tasks, nest sub-tasks, keyboard navigation.

const input = (page: Page) => page.locator('form.input-bar').getByRole('textbox');
const tasks = (page: Page) => page.locator('.task-list > [data-sort-id]');
const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();

async function add(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

test('plan a day, tick, nest, note, log', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: /\w+day \d+ \w+/ })).toBeVisible();
  await expect(input(page)).toBeFocused();

  await add(page, 'Review billing PR #billing');
  await add(page, 'Renew Vodacom TLS certificate #vodacom !');
  await expect(tasks(page)).toHaveCount(2);
  // Important tasks sort first; tags stay in the text and render as tags.
  await expect(tasks(page).first()).toContainText('Renew Vodacom TLS certificate');
  await expect(tasks(page).first().locator('.tag')).toHaveText('#vodacom');

  // Planning for tomorrow: shown as a chip, then hidden from today.
  await input(page).fill('Call accountant about VAT >tomorrow');
  await expect(page.getByRole('button', { name: /Planned: Tomorrow/ })).toBeVisible();
  await input(page).press('Enter');
  await expect(tasks(page)).toHaveCount(2);
  await page.keyboard.press('Alt+ArrowRight');
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-\d{2}$/);
  await expect(row(page, 'Call accountant about VAT')).toBeVisible();
  await page.keyboard.press('Alt+ArrowLeft');
  await expect(page).toHaveURL(/\/$/);

  // Tick.
  await page.getByRole('checkbox', { name: /Review billing PR/ }).check();
  await expect(page.getByText('Today · 2 tasks · 1 done')).toBeVisible();
  await expect(row(page, 'Review billing PR')).toHaveClass(/is-done/);

  // Open the detail panel, then Tab-nest a sub-task under the selected task.
  // Click the title text, not the middle: #vodacom in the row is a tag link.
  await row(page, 'Renew Vodacom')
    .locator('.row__title')
    .click({ position: { x: 20, y: 8 } });
  const panel = page.locator('aside.detail');
  await expect(panel.locator('.detail__kind')).toHaveText('Work · Task');
  await input(page).fill('Generate CSR');
  await input(page).press('Tab');
  await expect(page.getByRole('button', { name: 'Stop nesting' })).toContainText(
    'Under: Renew Vodacom',
  );
  await input(page).press('Enter');
  await add(page, 'Install signed cert on load balancer');
  await input(page).press('Shift+Tab');
  await expect(page.getByRole('button', { name: 'Stop nesting' })).toHaveCount(0);
  await expect(row(page, 'Renew Vodacom').locator('.subtask')).toHaveCount(2);
  await expect(row(page, 'Renew Vodacom')).toContainText('0 of 2 sub-tasks');

  // Tick a sub-task in the panel; add a dated note.
  await panel.getByRole('checkbox', { name: /Generate CSR/ }).check();
  await expect(row(page, 'Renew Vodacom')).toContainText('1 of 2 sub-tasks');
  await panel
    .getByRole('textbox', { name: 'Add a note…' })
    .fill('Vodacom needs the cert by **15 Dec**.');
  await panel.getByRole('textbox', { name: 'Add a note…' }).press('Enter');
  await expect(panel.locator('.detail__note')).toContainText('Today');
  await expect(panel.locator('.detail__note strong')).toHaveText('15 Dec');
  await expect(row(page, 'Renew Vodacom')).toContainText('1 note');
  await expect(panel.locator('.detail__history')).toContainText('Note added');

  // Status "doing" from the panel.
  await panel.getByRole('combobox', { name: 'Status' }).selectOption('doing');
  await expect(row(page, 'Renew Vodacom')).toContainText('Doing · started');

  // Esc closes the panel.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // A log with a time and a note.
  await page.getByRole('button', { name: 'Log', exact: true }).click();
  await add(page, '19:00 Dinner with the neighbours #family');
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await add(page, 'Standup: keep RDS snapshots for 14 days');
  await expect(page.locator('.note-list .row')).toHaveCount(2);
  await expect(row(page, 'Dinner with the neighbours')).toContainText('19:00');

  // Everything is persisted.
  await page.reload();
  await expect(tasks(page)).toHaveCount(2);
  await expect(row(page, 'Renew Vodacom').locator('.subtask')).toHaveCount(2);
  await expect(page.locator('.note-list .row')).toHaveCount(2);
});

test('reorder by dragging, edit and delete', async ({ page }) => {
  await page.goto('/');
  for (const t of ['Alpha', 'Bravo', 'Charlie']) await add(page, `${t} task`);
  const names = () =>
    page.locator('.task-list > [data-sort-id] > .row .row__title').allTextContents();
  await expect
    .poll(names)
    .toEqual(expect.arrayContaining(['Alpha task', 'Bravo task', 'Charlie task']));

  // Drag Charlie above Alpha.
  const from = await row(page, 'Charlie task').boundingBox();
  const to = await row(page, 'Alpha task').boundingBox();
  if (!from || !to) throw new Error('rows not laid out');
  await page.mouse.move(from.x + 200, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 200, to.y + 5, { steps: 12 });
  await page.mouse.up();
  await expect
    .poll(async () => (await names()).filter((n) => /Alpha|Bravo|Charlie/.test(n)))
    .toEqual(['Charlie task', 'Alpha task', 'Bravo task']);
  await page.reload();
  await expect
    .poll(async () => (await names()).filter((n) => /Alpha|Bravo|Charlie/.test(n)))
    .toEqual(['Charlie task', 'Alpha task', 'Bravo task']);

  // Edit the title in the panel, then delete it.
  await row(page, 'Bravo task').click();
  const panel = page.locator('aside.detail');
  await panel.getByRole('button', { name: 'Edit' }).first().click();
  await panel.getByRole('textbox', { name: 'Edit' }).fill('Bravo task (renamed)');
  await panel.getByRole('textbox', { name: 'Edit' }).press('Control+Enter');
  await expect(row(page, 'Bravo task (renamed)')).toBeVisible();
  await expect(panel.locator('.detail__history')).toContainText('Edited');
  await panel.getByRole('button', { name: 'Delete' }).click();
  await panel.getByRole('button', { name: 'Yes, delete' }).click();
  await expect(row(page, 'Bravo task')).toHaveCount(0);
});

test('day navigation via mini calendar and German UI', async ({ page }) => {
  await page.goto('/');
  const cal = page.locator('.mini-cal');
  await cal.locator('.mini-cal__day').filter({ hasText: /^1$/ }).first().click();
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-01$/);
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page).toHaveURL(/\/$/);

  // Language lives in Settings (M5).
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await page.getByRole('button', { name: 'Heute' }).first().click();
  await expect(page.getByRole('textbox', { name: 'Aufgabe hinzufügen…' })).toBeVisible();
  await expect(page.getByText(/KW \d+/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: 'English' }).click();
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(input(page)).toBeVisible();
});
