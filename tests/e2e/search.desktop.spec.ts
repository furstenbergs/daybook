import { expect, type Page, test } from '@playwright/test';

// M4 acceptance in the browser: "rds", "Muller" (finds "Müller") and "#aws";
// results open their day with the entry selected; tag links; code blocks.

test.beforeEach(async ({ page, context }, info) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-search-${info.retry}-${Date.now()}@example.com`,
  });
});

const input = (page: Page) => page.locator('form.input-bar').getByRole('textbox');
const searchBox = (page: Page) => page.getByRole('searchbox');
const results = (page: Page) => page.locator('.result');
async function add(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

test('search finds rds, Müller via Muller, and #aws; results open their day', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Move RDS snapshots to 14-day retention #aws');
  await add(page, 'Call Herr Müller about the handover');
  await add(page, 'Rotate IAM keys #aws #security');
  await add(page, 'Book winter tyres');
  await expect(page.locator('.task-list > [data-sort-id]')).toHaveCount(4);

  // Cmd/Ctrl+K opens search with the cursor in the box.
  await page.locator('main').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+k');
  await expect(page).toHaveURL(/\/search/);
  await expect(searchBox(page)).toBeFocused();

  await searchBox(page).fill('rds');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first().locator('mark')).toHaveText('RDS');

  await searchBox(page).fill('Muller');
  await expect(results(page)).toHaveCount(1);
  await expect(results(page).first()).toContainText('Müller');
  await expect(results(page).first().locator('mark')).toHaveText('Müller');

  await searchBox(page).fill('#aws');
  await expect(results(page)).toHaveCount(2);

  // Narrow by type and status filters.
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await expect(results(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'All', exact: true }).click();
  await expect(results(page)).toHaveCount(2);

  // A result opens its day with the entry selected and the panel open.
  await searchBox(page).fill('handover');
  await expect(results(page)).toHaveCount(1);
  await results(page).first().click();
  await expect(page).toHaveURL(/\/\?e=/);
  await expect(page.locator('aside.detail .detail__title')).toContainText('Call Herr Müller');
  await expect(page.locator('.row-wrap.is-selected')).toContainText('Call Herr Müller');
});

test('tag links open a tag search; the sidebar lists tags', async ({ page }) => {
  await page.goto('/');
  await add(page, 'Renew Vodacom TLS certificate #vodacom');
  await add(page, 'Ask Vodacom for the CSR #vodacom #aws');
  await expect(page.locator('.sidebar .tag-list')).toContainText('#vodacom');
  // Click the tag inside a row: no detail panel, a tag search instead.
  await page.locator('.task-list .tag', { hasText: '#aws' }).first().click();
  await expect(page).toHaveURL(/\/search\?tags=aws$/);
  await expect(page.locator('aside.detail')).toHaveCount(0);
  await expect(results(page)).toHaveCount(1);
  await page.locator('.sidebar .tag-list a', { hasText: '#vodacom' }).click();
  await expect(page).toHaveURL(/\/search\?tags=vodacom$/);
  await expect(results(page)).toHaveCount(2);
  // Remove the tag filter chip.
  await page.getByRole('button', { name: 'Remove #vodacom' }).click();
  await expect(results(page)).toHaveCount(0);
});

test('code blocks are highlighted and can be copied', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Note', exact: true }).click();
  await add(page, 'Rotation');
  const note = page.locator('.note-list .row', { hasText: 'Rotation' });
  await note.click();
  const panel = page.locator('aside.detail');
  await panel.getByRole('button', { name: 'Edit' }).first().click();
  await panel
    .getByRole('textbox', { name: 'Edit' })
    .fill('Rotation:\n```bash\naws iam create-access-key --user-name ci # new key\n```');
  await panel.getByRole('textbox', { name: 'Edit' }).press('ControlOrMeta+Enter');
  const block = note.locator('.code');
  await expect(block.locator('.hljs-comment')).toHaveText('# new key');
  await block.getByRole('button', { name: 'Copy' }).click();
  await expect(block.getByRole('button', { name: 'Copy' })).toHaveText('Copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    'aws iam create-access-key --user-name ci # new key\n',
  );
});
