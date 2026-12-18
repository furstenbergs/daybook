import type { Page } from '@playwright/test';

// Adding entries through the the Task / Note / Log add buttons buttons and the
// in-place editor (post-MVP UX, see DECISIONS.md).

export const taskBox = (page: Page) => page.getByRole('textbox', { name: /What needs doing/ });

/** Opens the task editor if needed, types, Enter. The editor stays open. */
export async function addTask(page: Page, text: string) {
  if (!(await taskBox(page).isVisible())) {
    await page.getByRole('button', { name: 'New task' }).click();
  }
  await taskBox(page).fill(text);
  await taskBox(page).press('Enter');
}

/** Opens the note or log editor, types, Cmd/Ctrl+Enter. The editor closes. */
export async function addNote(page: Page, text: string, kind: 'note' | 'log' = 'note') {
  await page.getByRole('button', { name: kind === 'note' ? 'New note' : 'New log' }).click();
  const box = page.getByRole('textbox', {
    name: kind === 'note' ? /Write a note/ : /What happened/,
  });
  await box.fill(text);
  await box.press('ControlOrMeta+Enter');
}
