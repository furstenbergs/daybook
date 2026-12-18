import { expect, test } from '@playwright/test';
import { taskBox } from './helpers';

// The in-place editors behind the Task / Note / Log add buttons.

test.beforeEach(async ({ page }, info) => {
  await page.setExtraHTTPHeaders({
    'x-daybook-dev-user': `e2e-composer-${info.retry}-${Date.now()}@example.com`,
  });
});

test('task, note and log editors', async ({ page }) => {
  await page.goto('/');
  const tasks = page.locator('.task-list > [data-sort-id]');

  // Task: Enter saves and keeps the editor open, focused and empty.
  await page.getByRole('button', { name: 'New task' }).click();
  await expect(taskBox(page)).toBeFocused();
  await taskBox(page).fill('First');
  await taskBox(page).press('Enter');
  await expect(taskBox(page)).toHaveValue('');
  await expect(taskBox(page)).toBeFocused();
  await taskBox(page).fill('Second');
  await taskBox(page).press('Enter');
  await expect(tasks).toHaveCount(2);

  // Day chip: plan for tomorrow without any syntax.
  await taskBox(page).fill('Tomorrow thing');
  await page.locator('.composer__day').getByRole('button', { name: 'Tomorrow' }).click();
  await taskBox(page).press('Enter');
  await expect(tasks).toHaveCount(2);
  await expect(page.getByRole('button', { name: /Upcoming · 1 task/ })).toBeVisible();

  // Space chips: the entry goes to the chosen space.
  await taskBox(page).fill('Private errand');
  await page.locator('.composer__spaces').getByRole('button', { name: 'Personal' }).click();
  await taskBox(page).press('Enter');
  await expect(page.locator('.row', { hasText: 'Private errand' })).toContainText('Personal');

  // Cancel discards and closes.
  await taskBox(page).fill('Never mind');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(taskBox(page)).toHaveCount(0);
  await expect(page.locator('.row', { hasText: 'Never mind' })).toHaveCount(0);

  // Note: Enter is a new line, Cmd/Ctrl+Enter saves and closes.
  await page.getByRole('button', { name: 'New note' }).click();
  const note = page.getByRole('textbox', { name: /Write a note/ });
  await note.pressSequentially('Line one');
  await note.press('Enter');
  await note.pressSequentially('Line two');
  await expect(note).toHaveValue('Line one\nLine two');
  await note.press('ControlOrMeta+Enter');
  await expect(note).toHaveCount(0);
  const saved = page.locator('.note-list .row', { hasText: 'Line one' });
  await expect(saved).toContainText('Line two');

  // Log: the time defaults to now; a leading HH:MM wins.
  await page.getByRole('button', { name: 'New log' }).click();
  await expect(page.locator('.composer__time input')).toHaveValue(/^\d{2}:\d{2}$/);
  const log = page.getByRole('textbox', { name: /What happened/ });
  await log.fill('07:30 Early call with Vodacom');
  await expect(page.locator('.composer__time input')).toHaveValue('07:30');
  await page.getByRole('button', { name: 'Save log' }).click();
  await expect(page.locator('.note-list .row').first()).toContainText('07:30');
});
