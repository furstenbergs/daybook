// Plain constants and their types, with no Zod import, so the web app can use
// them without pulling Zod into the browser bundle. api.ts re-exports them.

export const LOCALES = ['en', 'de'] as const;
export const THEMES = ['system', 'light', 'dark'] as const;
export const SPACE_COLOURS = ['blue', 'orange', 'green', 'purple', 'teal', 'red', 'grey'] as const;
export const ROLES = ['owner', 'editor', 'viewer'] as const;
export const ENTRY_TYPES = ['task', 'note', 'log'] as const;
export const STATUSES = ['open', 'doing', 'done', 'dropped'] as const;

export type Locale = (typeof LOCALES)[number];
export type Theme = (typeof THEMES)[number];
export type SpaceColour = (typeof SPACE_COLOURS)[number];
export type Role = (typeof ROLES)[number];
export type EntryType = (typeof ENTRY_TYPES)[number];
export type Status = (typeof STATUSES)[number];

/** Max depth of nested tasks: a task, its sub-task and a sub-sub-task (SPEC T-3). */
export const MAX_TASK_DEPTH = 3;
