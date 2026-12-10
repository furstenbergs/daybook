import type { EntryDto } from './api';

type Sortable = Pick<EntryDto, 'status' | 'important' | 'position'>;

const isClosed = (e: Sortable) => e.status === 'done' || e.status === 'dropped';

/**
 * Tasks: open ones before done/dropped ones, then important first, then manual
 * order. Done tasks sink without changing their position, so unticking one
 * puts it back where it was.
 */
export const compareTasks = (a: Sortable, b: Sortable) =>
  Number(isClosed(a)) - Number(isClosed(b)) ||
  Number(b.important) - Number(a.important) ||
  (a.position < b.position ? -1 : a.position > b.position ? 1 : 0);
