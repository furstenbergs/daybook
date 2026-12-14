import { expect, test } from '@playwright/test';

// Weather: pick a place in Settings, see today's chip, open the day by hour.
// Open-Meteo is replaced by tests/e2e/fake-open-meteo.mjs.

test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-weather-${info.retry}-${Date.now()}@example.com`,
  });
});

test('set a place, see today’s weather and the hours', async ({ page }) => {
  await page.goto('/');
  // No place yet: no chip.
  await expect(page.locator('.weather__chip')).toHaveCount(0);

  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('searchbox', { name: 'Search a town…' }).fill('Zur');
  await page.getByRole('button', { name: 'Zürich, Zurich, Switzerland' }).click();
  await expect(page.getByText('Weather for Zürich, Zurich, Switzerland')).toBeVisible();

  await page.getByRole('button', { name: 'Today' }).first().click();
  const chip = page.locator('.weather__chip');
  await expect(chip).toHaveText('3° to 7°, rain');
  await chip.click();
  const hours = page.locator('.weather__hours li');
  await expect(hours).toHaveCount(24);
  await expect(page.locator('.weather__hours li.is-now')).toHaveCount(1);
  // The hour list scrolls inside the day column; it does not widen the page.
  const strip = await page.locator('.weather__hours').boundingBox();
  const column = await page.locator('main.day').boundingBox();
  expect((strip?.x ?? 0) + (strip?.width ?? 0)).toBeLessThanOrEqual(
    (column?.x ?? 0) + (column?.width ?? 0) + 1,
  );
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
  await expect(page.locator('.weather__meta')).toContainText('Zürich · 3.4 mm rain');
  await expect(page.getByRole('link', { name: 'Weather data by Open-Meteo.com' })).toBeVisible();

  // German.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Deutsch' }).click();
  await page.getByRole('button', { name: 'Heute' }).first().click();
  await expect(page.locator('.weather__chip')).toHaveText('3° bis 7°, Regen');
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await page.getByRole('button', { name: 'English' }).click();

  // Tomorrow has no chip (today only); turning weather off removes it.
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page.locator('.weather__chip')).toBeVisible();
  await page.getByRole('button', { name: 'Next day' }).click();
  await expect(page).toHaveURL(/\/day\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.locator('.weather__chip')).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Turn off' }).click();
  await page.getByRole('button', { name: 'Today' }).first().click();
  await expect(page.locator('.weather__chip')).toHaveCount(0);
});
