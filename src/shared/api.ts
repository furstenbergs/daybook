import { z } from 'zod';

// Shared API contracts (Zod schemas + inferred types) used by worker and web.

export const LOCALES = ['en', 'de'] as const;
export const THEMES = ['system', 'light', 'dark'] as const;
export const SPACE_COLOURS = ['blue', 'orange', 'green', 'purple', 'teal', 'red', 'grey'] as const;
export const ROLES = ['owner', 'editor', 'viewer'] as const;

export type Locale = (typeof LOCALES)[number];
export type Theme = (typeof THEMES)[number];
export type SpaceColour = (typeof SPACE_COLOURS)[number];
export type Role = (typeof ROLES)[number];

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  timezone: z.string(),
  locale: z.enum(LOCALES),
  theme: z.enum(THEMES),
  today: z.string(),
});
export type Me = z.infer<typeof meSchema>;

export const patchMeSchema = z
  .object({
    locale: z.enum(LOCALES),
    theme: z.enum(THEMES),
    timezone: z.string().min(1).max(64),
  })
  .partial()
  .strict();
export type PatchMe = z.infer<typeof patchMeSchema>;

export const spaceSchema = z.object({
  id: z.string(),
  name: z.string(),
  colour: z.enum(SPACE_COLOURS),
  position: z.string(),
  role: z.enum(ROLES),
  archivedAt: z.string().nullable(),
});
export type SpaceDto = z.infer<typeof spaceSchema>;

export type ApiError = {
  error: { code: string; message: string; details?: unknown };
};

// ---------- Entries ----------

export const ENTRY_TYPES = ['task', 'note', 'log'] as const;
export const STATUSES = ['open', 'doing', 'done', 'dropped'] as const;
export type EntryType = (typeof ENTRY_TYPES)[number];
export type Status = (typeof STATUSES)[number];

/** Max depth of nested tasks: a task, its sub-task and a sub-sub-task (SPEC T-3). */
export const MAX_TASK_DEPTH = 3;

const ulidSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Invalid id');
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid day');
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Invalid time');
const bodySchema = z.string().trim().min(1).max(20_000);

export const createEntrySchema = z
  .object({
    /** Client-generated ULID, so optimistic updates can use the final id. */
    id: ulidSchema.optional(),
    type: z.enum(ENTRY_TYPES),
    spaceId: ulidSchema,
    parentId: ulidSchema.nullish(),
    body: bodySchema,
    /** The day page the entry was written on. */
    day: daySchema,
    plannedDay: daySchema.nullish(),
    time: timeSchema.nullish(),
    important: z.boolean().optional(),
  })
  .strict();
export type CreateEntry = z.infer<typeof createEntrySchema>;

export const patchEntrySchema = z
  .object({
    body: bodySchema,
    status: z.enum(STATUSES),
    plannedDay: daySchema,
    time: timeSchema.nullable(),
    important: z.boolean(),
    spaceId: ulidSchema,
    /**
     * The page the change was made on. Ticking done/dropped on a past day's
     * page means "done that day": the task moves back to that day.
     */
    onDay: daySchema,
  })
  .partial()
  .strict();
export type PatchEntry = z.infer<typeof patchEntrySchema>;

export const moveEntrySchema = z
  .object({
    /** New parent; null = top level. */
    parentId: ulidSchema.nullable(),
    /** Place directly after this sibling (null/omitted = first if beforeId given, else last). */
    afterId: ulidSchema.nullish(),
    /** Place directly before this sibling. */
    beforeId: ulidSchema.nullish(),
  })
  .strict();
export type MoveEntry = z.infer<typeof moveEntrySchema>;

export type EntryDto = {
  id: string;
  spaceId: string;
  parentId: string | null;
  type: EntryType;
  body: string;
  status: Status | null;
  originDay: string;
  plannedDay: string | null;
  time: string | null;
  position: string;
  important: boolean;
  followsUpId: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** ISO time the task last went to "doing", if it is doing. */
  doingSince: string | null;
  /** Day view only: carried into this day from an earlier one. */
  carried: boolean;
  /** Day view of a past day only: the task has since moved on to another day. */
  departed: Departed | null;
  children: EntryDto[];
};

export type Departed = { kind: 'carried' | 'rescheduled' | 'planned'; to: string };

export type DayDto = {
  day: string;
  today: string;
  /** Open tasks carried into this day from earlier days. */
  carried: EntryDto[];
  /** Other top-level tasks planned for this day, with nested children. */
  tasks: EntryDto[];
  /** Past days only: tasks that were on this day and have moved on since. */
  departed: EntryDto[];
  /** Top-level notes and logs written on this day. */
  notes: EntryDto[];
  /** Top-level entries on this day per space id (ignores the space filter). */
  counts: Record<string, number>;
};

export const EVENT_KINDS = [
  'created',
  'status',
  'carried',
  'rescheduled',
  'edited',
  'note_added',
  'followed_up',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export type EventDto = {
  id: string;
  kind: EventKind;
  fromValue: string | null;
  toValue: string | null;
  day: string;
  at: string;
};

/** A linked entry (follow-up source or target), as far as the user can see it. */
export type EntryLink = {
  id: string;
  type: EntryType;
  body: string;
  status: Status | null;
  originDay: string;
  plannedDay: string | null;
};

export type EntryDetailDto = {
  entry: EntryDto;
  /** The entry this one follows up on. */
  followsUp: EntryLink | null;
  /** Follow-ups created from this entry. */
  followUps: EntryLink[];
  events: EventDto[];
  role: Role;
  /** 1 = top level; sub-tasks are 2 and 3. */
  depth: number;
};

export const followUpSchema = z
  .object({
    /** Defaults to the original entry's text. */
    body: bodySchema.optional(),
    plannedDay: daySchema,
  })
  .strict();
export type FollowUp = z.infer<typeof followUpSchema>;

export type UpcomingDto = {
  today: string;
  /** Top-level tasks planned after today, by day then order. */
  tasks: EntryDto[];
};

// ---------- Search and tags ----------

const csv = (item: z.ZodType<string>) =>
  z
    .string()
    .optional()
    .transform((v, ctx) => {
      const parts = (v ?? '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
      for (const p of parts) {
        const r = item.safeParse(p);
        if (!r.success) {
          ctx.addIssue({ code: 'custom', message: `Invalid value ${p}` });
          return z.NEVER;
        }
      }
      return parts;
    });

export const searchQuerySchema = z.object({
  q: z.string().max(200).default(''),
  spaces: csv(ulidSchema),
  tags: csv(z.string().regex(/^[\p{L}\p{N}_-]+$/u)),
  type: z.enum(ENTRY_TYPES).optional(),
  status: z.enum(STATUSES).optional(),
  from: daySchema.optional(),
  to: daySchema.optional(),
});
export type SearchQuery = z.input<typeof searchQuerySchema>;

export type SearchResult = {
  id: string;
  type: EntryType;
  status: Status | null;
  spaceId: string;
  /** The day page the entry belongs to (open it there). */
  day: string;
  /** Body excerpt; matches wrapped in \u0002…\u0003 (see shared/search.ts). */
  snippet: string;
  /** For sub-tasks and notes on tasks: the parent's text, for context. */
  parentBody: string | null;
  time: string | null;
};

export type SearchDto = { results: SearchResult[]; hasMore: boolean };

export type TagDto = { name: string; count: number };
