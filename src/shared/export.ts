import { formatDay } from './date';

// Markdown export (SPEC U-2): one readable file per day, no app needed.
// Tasks are listed on the day they are planned for (where they show up), with
// sub-tasks and dated notes nested; notes and logs on the day they were written.
// Tasks without a day go to someday.md.

export type ExportEntry = {
  id: string;
  spaceId: string;
  parentId: string | null;
  type: 'task' | 'note' | 'log';
  body: string;
  status: 'open' | 'doing' | 'done' | 'dropped' | null;
  originDay: string;
  plannedDay: string | null;
  time: string | null;
  position: string;
  important: boolean;
  createdAt: string;
};

export type ExportSpace = { id: string; name: string };

const LABELS = {
  en: {
    tasks: 'Tasks',
    notes: 'Notes and log',
    note: 'Note',
    doing: 'doing',
    dropped: 'dropped',
    someday: 'Someday',
  },
  de: {
    someday: 'Irgendwann',
    tasks: 'Aufgaben',
    notes: 'Notizen und Log',
    note: 'Notiz',
    doing: 'in Arbeit',
    dropped: 'verworfen',
  },
} as const;

/** Indents every line after the first, so multi-line bodies stay inside their list item. */
const indentRest = (text: string, pad: string) => text.replace(/\n/g, `\n${pad}`);

const byPosition = (a: ExportEntry, b: ExportEntry) =>
  Number(b.important) - Number(a.important) || (a.position < b.position ? -1 : 1);

export function exportMarkdown(
  entries: ExportEntry[],
  spaces: ExportSpace[],
  locale: 'en' | 'de',
): Map<string, string> {
  const L = LABELS[locale];
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
  const children = new Map<string, ExportEntry[]>();
  for (const e of entries) {
    if (e.parentId) children.set(e.parentId, [...(children.get(e.parentId) ?? []), e]);
  }
  const days = new Map<string, { tasks: ExportEntry[]; notes: ExportEntry[] }>();
  const dayOf = (d: string) => {
    let v = days.get(d);
    if (!v) {
      v = { tasks: [], notes: [] };
      days.set(d, v);
    }
    return v;
  };
  const someday: ExportEntry[] = [];
  for (const e of entries) {
    if (e.parentId) continue;
    if (e.type === 'task' && !e.plannedDay) someday.push(e);
    else if (e.type === 'task') dayOf(e.plannedDay ?? e.originDay).tasks.push(e);
    else dayOf(e.originDay).notes.push(e);
  }

  const shortDay = (d: string) =>
    formatDay(d, locale, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

  const taskLines = (t: ExportEntry, depth: number): string[] => {
    const pad = '  '.repeat(depth);
    const box = t.status === 'done' ? '[x]' : '[ ]';
    let text = t.status === 'dropped' ? `~~${t.body}~~` : t.body;
    if (t.status === 'doing') text += ` _(${L.doing})_`;
    if (t.status === 'dropped') text += ` _(${L.dropped})_`;
    if (t.important) text = `**!** ${text}`;
    if (depth === 0) text += ` _(${spaceName.get(t.spaceId) ?? ''})_`;
    const out = [`${pad}- ${box} ${indentRest(text, `${pad}  `)}`];
    const kids = children.get(t.id) ?? [];
    for (const c of kids.filter((k) => k.type === 'task').sort(byPosition)) {
      out.push(...taskLines(c, depth + 1));
    }
    for (const n of kids
      .filter((k) => k.type === 'note')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
      out.push(
        `${pad}  - ${L.note} (${shortDay(n.originDay)}): ${indentRest(n.body, `${pad}    `)}`,
      );
    }
    return out;
  };

  const files = new Map<string, string>();
  for (const day of [...days.keys()].sort()) {
    const { tasks, notes } = days.get(day) as { tasks: ExportEntry[]; notes: ExportEntry[] };
    const lines = [
      `# ${formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
      '',
    ];
    if (tasks.length) {
      lines.push(`## ${L.tasks}`, '');
      for (const t of tasks.sort(byPosition)) lines.push(...taskLines(t, 0));
      lines.push('');
    }
    if (notes.length) {
      lines.push(`## ${L.notes}`, '');
      const key = (e: ExportEntry) => e.time ?? e.createdAt.slice(11, 16);
      for (const n of notes.sort((a, b) => key(a).localeCompare(key(b)))) {
        const time = n.time ? `${n.time} ` : '';
        lines.push(`- ${time}${indentRest(n.body, '  ')} _(${spaceName.get(n.spaceId) ?? ''})_`);
      }
      lines.push('');
    }
    files.set(`${day.slice(0, 4)}/${day}.md`, lines.join('\n'));
  }
  if (someday.length) {
    const lines = [`# ${L.someday}`, ''];
    for (const t of someday.sort(byPosition)) lines.push(...taskLines(t, 0));
    files.set('someday.md', `${lines.join('\n')}\n`);
  }
  return files;
}
