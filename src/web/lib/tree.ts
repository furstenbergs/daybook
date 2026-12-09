import type { DayDto, EntryDto } from '../../shared/api';

// Pure helpers for updating cached day trees optimistically.

export function mapTree(list: EntryDto[], fn: (e: EntryDto) => EntryDto | null): EntryDto[] {
  const out: EntryDto[] = [];
  for (const e of list) {
    const next = fn(e);
    if (next) out.push({ ...next, children: mapTree(next.children, fn) });
  }
  return out;
}

export function findEntry(list: EntryDto[], id: string): EntryDto | null {
  for (const e of list) {
    if (e.id === id) return e;
    const hit = findEntry(e.children, id);
    if (hit) return hit;
  }
  return null;
}

/** Every top-level list of a day (carried, planned, departed tasks and notes). */
export const allRoots = (day: DayDto) => [
  ...day.carried,
  ...day.tasks,
  ...day.departed,
  ...day.notes,
];

function mapDay(day: DayDto, f: (e: EntryDto) => EntryDto | null): DayDto {
  return {
    ...day,
    carried: mapTree(day.carried, f),
    tasks: mapTree(day.tasks, f),
    departed: mapTree(day.departed, f),
    notes: mapTree(day.notes, f),
  };
}

export function updateInDay(day: DayDto, id: string, fn: (e: EntryDto) => EntryDto): DayDto {
  return mapDay(day, (e) => (e.id === id ? fn(e) : e));
}

export function removeFromDay(day: DayDto, id: string): DayDto {
  return mapDay(day, (e) => (e.id === id ? null : e));
}

export function addChild(day: DayDto, parentId: string, child: EntryDto): DayDto {
  return updateInDay(day, parentId, (p) => ({ ...p, children: [...p.children, child] }));
}

/** Moves `id` within its sibling list to sit after `afterId` (or first if null). */
export function reorderSiblings(list: EntryDto[], id: string, afterId: string | null): EntryDto[] {
  const idx = list.findIndex((e) => e.id === id);
  if (idx >= 0) {
    const copy = list.filter((e) => e.id !== id);
    const at = afterId ? copy.findIndex((e) => e.id === afterId) + 1 : 0;
    copy.splice(at, 0, list[idx] as EntryDto);
    return copy;
  }
  return list.map((e) => ({ ...e, children: reorderSiblings(e.children, id, afterId) }));
}

export const subtaskStats = (e: EntryDto) => {
  const subs = e.children.filter((c) => c.type === 'task');
  return {
    total: subs.length,
    done: subs.filter((c) => c.status === 'done').length,
    notes: e.children.filter((c) => c.type === 'note').length,
  };
};
