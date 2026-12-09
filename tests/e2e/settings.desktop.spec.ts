import { expect, type Page, test } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

// M5: settings, space management, export, PWA files.

// Context-wide (not page) headers, so downloads run as the same test user too.
test.beforeEach(async ({ context }, info) => {
  await context.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-settings-${info.retry}-${Date.now()}@example.com`,
  });
});

const input = (page: Page) => page.locator('form.input-bar').getByRole('textbox');
async function add(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}
/** A space's settings row, found by its current name (the input's live value). */
async function spaceRow(page: Page, name: string) {
  const rows = page.locator('.space-admin__row');
  await expect
    .poll(async () => {
      const names = await rows
        .locator('.space-admin__name')
        .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
      return names.includes(name);
    })
    .toBe(true);
  const names = await rows
    .locator('.space-admin__name')
    .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value));
  return rows.nth(names.indexOf(name));
}
const noSpaceRow = async (page: Page, name: string) =>
  expect
    .poll(() =>
      page
        .locator('.space-admin__name')
        .evaluateAll((els) => els.map((el) => (el as HTMLInputElement).value)),
    )
    .not.toContain(name);

test('language, time zone and spaces', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/\/settings$/);

  // Language moves the whole UI to German and back.
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await expect(page.getByRole('heading', { name: 'Einstellungen' })).toBeVisible();
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();

  // Time zone.
  await page.getByLabel('Time zone').selectOption('America/New_York');
  await expect(page.getByText(/It is \d{2}:\d{2} there now/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Time zone')).toHaveValue('America/New_York');
  await page.getByLabel('Time zone').selectOption('Europe/Zurich');

  // Add a space; rename and recolour it.
  await page.getByRole('textbox', { name: 'New space…' }).fill('Mobixone');
  await page.getByRole('button', { name: 'Add space' }).click();
  const mobix = await spaceRow(page, 'Mobixone');
  const name = mobix.getByRole('textbox', { name: 'Space name' });
  await name.fill('Yola Media');
  await name.press('Enter');
  const yola = await spaceRow(page, 'Yola Media');
  await yola.getByRole('button', { name: 'Orange' }).click();
  await expect(yola.getByRole('button', { name: 'Orange' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Put an entry in it via the input bar, then delete the space, moving the entry.
  await page.getByRole('button', { name: 'Today' }).first().click();
  await page.locator('form.input-bar select').selectOption({ label: 'Yola Media' });
  await add(page, 'Send November invoice #billing');
  await expect(page.locator('.row', { hasText: 'Send November invoice' })).toContainText(
    'Yola Media',
  );

  await page.getByRole('button', { name: 'Settings' }).click();
  const yola2 = await spaceRow(page, 'Yola Media');
  await expect(yola2).toContainText('1 entry');
  await yola2.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('Move its 1 entry to')).toBeVisible();
  await page.getByLabel('Move entries to').selectOption({ label: 'Personal' });
  await page.getByRole('button', { name: 'Move and delete' }).click();
  await noSpaceRow(page, 'Yola Media');
  await expect(await spaceRow(page, 'Personal')).toContainText('1 entry');

  // Archive hides a space from the input bar; the last active one is protected.
  await (await spaceRow(page, 'Work')).getByRole('button', { name: 'Archive' }).click();
  await expect(await spaceRow(page, 'Work')).toContainText('archived');
  await expect(
    (await spaceRow(page, 'Personal')).getByRole('button', { name: 'Archive' }),
  ).toBeDisabled();
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page.locator('form.input-bar select option')).toHaveText(['Personal']);
  await page.getByRole('button', { name: 'Settings' }).click();
  await (await spaceRow(page, 'Work')).getByRole('button', { name: 'Restore' }).click();
  await expect(await spaceRow(page, 'Work')).not.toContainText('archived');
});

test('export: Markdown zip and JSON download', async ({ page, context }) => {
  await page.goto('/');
  await add(page, 'Renew Vodacom TLS certificate #vodacom');
  await expect(page.locator('.row', { hasText: 'Renew Vodacom' })).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();

  // The links download (Content-Disposition: attachment)…
  const md = page.getByRole('link', { name: 'Markdown (.zip)' });
  const [download] = await Promise.all([page.waitForEvent('download'), md.click()]);
  expect(download.suggestedFilename()).toMatch(/^daybook-\d{4}-\d{2}-\d{2}-markdown\.zip$/);

  // …and serve this user's data. (Browser downloads don't carry Playwright's
  // test-user header, so the content is checked through the API client.)
  const zip = await context.request.get((await md.getAttribute('href')) as string);
  const files = unzipSync(new Uint8Array(await zip.body()));
  const [day] = Object.values(files);
  expect(strFromU8(day as Uint8Array)).toContain(
    '- [ ] Renew Vodacom TLS certificate #vodacom _(Work)_',
  );
  const json = page.getByRole('link', { name: 'JSON' });
  const data = await (
    await context.request.get((await json.getAttribute('href')) as string)
  ).json();
  expect(data.entries.map((e: { body: string }) => e.body)).toEqual([
    'Renew Vodacom TLS certificate #vodacom',
  ]);
});

test('PWA: manifest, icons and service worker are served', async ({ page, request }) => {
  await page.goto('/');
  const link = page.locator('link[rel="manifest"]');
  await expect(link).toHaveAttribute('crossorigin', 'use-credentials');
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'Daybook', display: 'standalone', start_url: '/' });
  for (const icon of manifest.icons as { src: string }[]) {
    expect((await request.get(icon.src)).status()).toBe(200);
  }
  expect((await request.get('/icons/apple-touch-icon.png')).status()).toBe(200);
  const sw = await request.get('/sw.js');
  expect(sw.status()).toBe(200);
  expect(await sw.text()).toContain("url.pathname.startsWith('/api/')");
});
