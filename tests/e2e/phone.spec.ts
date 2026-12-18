import { expect, type Page, test } from '@playwright/test';
import { addTask as add, taskBox } from './helpers';

// Each test (and each retry) runs as its own fresh user, so data never leaks
// between tests. The header is honoured only when ENVIRONMENT=development.
test.beforeEach(async ({ page }, info) => {
  const id = `${info.project.name}-${info.testId}-${info.retry}-${Date.now()}`;
  await page.setExtraHTTPHeaders({ 'x-daybook-dev-user': `e2e-${id}@example.com` });
});

// Phone width: input at the bottom, bottom sheet, swipe gestures.

const row = (page: Page, text: string) => page.locator('.row', { hasText: text }).first();

/**
 * Swipe a row with touch-type pointer events dispatched on the row itself.
 * (Raw CDP touch events left Chrome on the Linux CI runner with a touch still
 * "down", so the next tap counted as a second finger and never clicked.)
 */
async function swipe(page: Page, text: string, dx: number) {
  await row(page, text).evaluate(async (el, dx) => {
    const r = el.getBoundingClientRect();
    const y = r.top + r.height / 2;
    const x0 = r.left + r.width / 2;
    const fire = (type: string, x: number) =>
      el.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          pointerId: 7,
          pointerType: 'touch',
          isPrimary: true,
          clientX: x,
          clientY: y,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
        }),
      );
    const frame = () => new Promise((res) => requestAnimationFrame(res));
    fire('pointerdown', x0);
    for (let i = 1; i <= 10; i++) {
      await frame();
      fire('pointermove', x0 + (dx * i) / 10);
    }
    await frame();
    fire('pointerup', x0 + dx);
  }, dx);
}

/** Waits until a row's slide animation has finished (no tapping a moving target). */
async function settled(page: Page, text: string, x: number) {
  await expect(row(page, text)).toHaveCSS('transform', x ? `matrix(1, 0, 0, 1, ${x}, 0)` : 'none');
}

test('phone: add, tick, sheet with sub-task, swipe', async ({ page }) => {
  await page.goto('/');
  // Same as desktop: an empty day with the add row under it, nothing open.
  await expect(page.locator('.empty').first()).toHaveText('No tasks yet.');
  await expect(taskBox(page)).toHaveCount(0);
  // One row of three add buttons; no empty "Notes and log" section.
  await expect(page.locator('.add-row').getByRole('button')).toHaveText(['Task', 'Note', 'Log']);
  await expect(page.getByRole('heading', { name: 'Notes and log' })).toHaveCount(0);

  // The page is never wider than the phone (chips rows scroll instead).
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1] as number);

  await add(page, 'Book winter tyre change');
  await add(page, 'Order printer toner #house');
  await add(page, 'Move RDS snapshots');
  await taskBox(page).press('Escape');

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

  // Swipe left reveals Tomorrow / Someday / Pick day; Tomorrow moves the task.
  await swipe(page, 'Move RDS snapshots', -200);
  const tomorrow = page.getByRole('button', { name: 'Tomorrow' });
  await expect(tomorrow).toBeVisible();
  // On slow CI runners the row is still sliding; a tap then hits the row.
  await settled(page, 'Move RDS snapshots', -288);
  await tomorrow.tap();
  await expect(row(page, 'Move RDS snapshots')).toHaveCount(0);
  await page.getByRole('button', { name: 'Next day' }).tap();
  await expect(row(page, 'Move RDS snapshots')).toBeVisible();

  // Swipe left, Someday: off the day, onto the Someday list.
  await swipe(page, 'Move RDS snapshots', -200);
  await settled(page, 'Move RDS snapshots', -288);
  await page.getByRole('button', { name: 'Someday', exact: true }).tap();
  await expect(row(page, 'Move RDS snapshots')).toHaveCount(0);
  await page.goto('/someday');
  await expect(row(page, 'Move RDS snapshots')).toContainText('added today');
});

test('phone: the menu holds search, settings and the space filter', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.sidebar')).toBeHidden();

  // Open the menu; filtering by a space closes it and shows a removable chip.
  await page.getByRole('button', { name: 'Menu' }).tap();
  const menu = page.locator('#menu');
  await expect(menu.getByRole('button', { name: /Search/ })).toBeVisible();
  await expect(menu.getByRole('button', { name: 'Settings' })).toBeVisible();
  await menu.getByRole('button', { name: /Personal/ }).tap();
  await expect(menu).toBeHidden();
  const chip = page.getByRole('button', { name: 'Remove filter: Personal' });
  await expect(chip).toBeVisible();
  await chip.tap();
  await expect(chip).toHaveCount(0);

  // The backdrop and Esc close it too; Search opens the search page.
  await page.getByRole('button', { name: 'Menu' }).tap();
  await page.getByRole('button', { name: 'Close menu' }).tap({ position: { x: 370, y: 400 } });
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).tap();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).tap();
  await menu.getByRole('button', { name: /Search/ }).tap();
  await expect(page).toHaveURL(/\/search/);
});
