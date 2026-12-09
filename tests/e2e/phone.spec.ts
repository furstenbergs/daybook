import { expect, type Page, test } from '@playwright/test';

// Each test (and each retry) runs as its own fresh user, so data never leaks
// between tests. The header is honoured only when ENVIRONMENT=development.
test.beforeEach(async ({ page }, info) => {
  const id = `${info.project.name}-${info.testId}-${info.retry}-${Date.now()}`;
  await page.setExtraHTTPHeaders({ 'x-daybook-dev-user': `e2e-${id}@example.com` });
});

// Phone width: input at the bottom, bottom sheet, swipe gestures.

const input = (page: Page) => page.locator('form.input-bar').getByRole('textbox');
const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();

async function add(page: Page, text: string) {
  await input(page).fill(text);
  await input(page).press('Enter');
}

/** Real touch events through CDP so the app sees pointerType "touch". */
async function swipe(page: Page, text: string, dx: number) {
  const box = await row(page, text).boundingBox();
  if (!box) throw new Error('row not visible');
  const cdp = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const x0 = box.x + box.width / 2;
  const point = (x: number) => [{ x, y, id: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(x0) });
  for (let i = 1; i <= 10; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: point(x0 + (dx * i) / 10),
    });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** Waits until a row's slide animation has finished (no tapping a moving target). */
async function settled(page: Page, text: string, x: number) {
  await expect(row(page, text)).toHaveCSS('transform', x ? `matrix(1, 0, 0, 1, ${x}, 0)` : 'none');
}

test('phone: add, tick, sheet with sub-task, swipe', async ({ page }) => {
  await page.goto('/');
  // Input bar is pinned to the bottom.
  const bar = await page.locator('.input-bar').boundingBox();
  const vp = page.viewportSize();
  expect(bar && vp && bar.y + bar.height).toBeGreaterThan((vp?.height ?? 0) - 5);

  await add(page, 'Book winter tyre change');
  await add(page, 'Order printer toner #house');
  await add(page, 'Move RDS snapshots');

  await page.getByRole('checkbox', { name: /Book winter tyre change/ }).tap();
  await expect(row(page, 'Book winter tyre change')).toHaveClass(/is-done/);

  // Tap opens the bottom sheet; add a sub-task there; backdrop closes it.
  await row(page, 'Move RDS snapshots').locator('.row__title').tap();
  const sheet = page.locator('aside.detail');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('textbox', { name: 'Add a sub-task…' }).fill('Update Terraform module');
  await sheet.getByRole('textbox', { name: 'Add a sub-task…' }).press('Enter');
  await expect(sheet.locator('.detail__subtasks li')).toHaveCount(1);
  await page.locator('.sheet-backdrop').click({ position: { x: 20, y: 20 } });
  await expect(sheet).toHaveCount(0);
  await expect(row(page, 'Move RDS snapshots')).toContainText('0 of 1 sub-tasks');

  // Swipe right = done.
  await settled(page, 'Order printer toner', 0);
  await swipe(page, 'Order printer toner', 150);
  await expect(row(page, 'Order printer toner')).toHaveClass(/is-done/);

  // Swipe left reveals Tomorrow / Pick day; Tomorrow moves the task.
  await swipe(page, 'Move RDS snapshots', -200);
  const tomorrow = page.getByRole('button', { name: 'Tomorrow' });
  await expect(tomorrow).toBeVisible();
  // On slow CI runners the row is still sliding; a tap then hits the row.
  await settled(page, 'Move RDS snapshots', -192);
  await tomorrow.tap();
  await expect(row(page, 'Move RDS snapshots')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next day' }).tap();
  await expect(row(page, 'Move RDS snapshots')).toBeVisible();
});
