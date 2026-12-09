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
  // Input bar is pinned to the bottom.
  const bar = await page.locator('.input-bar').boundingBox();
  const vp = page.viewportSize();
  expect(bar && vp && bar.y + bar.height).toBeGreaterThan((vp?.height ?? 0) - 5);

  // The empty state names the box, not where it is (bottom on phones, top on desktop).
  await expect(page.locator('.empty').first()).toHaveText(
    'Nothing here yet. Type in the “Add a task…” box and press Enter.',
  );

  // The page is never wider than the phone (chips rows scroll instead).
  const widths = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  expect(widths[0]).toBeLessThanOrEqual(widths[1] as number);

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
