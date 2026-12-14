import { z } from 'zod';
import {
  ENTRY_TYPES,
  type EntryType,
  LOCALES,
  ROLES,
  type Role,
  SPACE_COLOURS,
  STATUSES,
  type Status,
  THEMES,
} from './constants';

export * from './constants';

import type { WeatherPlace } from './weather';

// Shared API contracts (Zod schemas + inferred types) used by worker and web.

export const meSchema = z.object({
  id: z.string(),
  email: z.string(),
  displayName: z.string().nullable(),
  timezone: z.string(),
  locale: z.enum(LOCALES),
  theme: z.enum(THEMES),
  today: z.string(),
});
export type Me = z.infer<typeof meSchema> & {
  /** Place for the weather chip, or null when weather is off. */
  weatherPlace: WeatherPlace | null;
  /** ISO weekdays (1 = Mon … 7 = Sun) when work spaces carry over. */
  workDays: number[];
  /** Leave periods, earliest first. Work spaces rest and are hidden on these days. */
  leave: LeaveDto[];
};

export type LeaveDto = { id: string; startDay: string; endDay: string };

export const workDaysSchema = z
  .array(z.number().int().min(1).max(7))
  .min(1)
  .max(7)
  .transform((d) => [...new Set(d)].sort());

export const weatherPlaceSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    admin1: z.string().max(100).nullable(),
    country: z.string().max(100).nullable(),
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
  })
  .strict();

export const patchMeSchema = z
  .object({
    locale: z.enum(LOCALES),
    theme: z.enum(THEMES),
    timezone: z.string().min(1).max(64),
    weatherPlace: weatherPlaceSchema.nullable(),
    workDays: workDaysSchema,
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
  /** Work space: rests on days off (weekends, leave) and is hidden during leave. */
  work: z.boolean(),
  /** Live (not deleted) entries in the space. */
  entryCount: z.number(),
});
export type SpaceDto = z.infer<typeof spaceSchema>;

const spaceName = z.string().trim().min(1).max(40);

export const createSpaceSchema = z
  .object({ name: spaceName, colour: z.enum(SPACE_COLOURS), work: z.boolean().optional() })
  .strict();
export type CreateSpace = z.infer<typeof createSpaceSchema>;

export const patchSpaceSchema = z
  .object({
    name: spaceName,
    colour: z.enum(SPACE_COLOURS),
    archived: z.boolean(),
    work: z.boolean(),
  })
  .partial()
  .strict();
export type PatchSpace = z.infer<typeof patchSpaceSchema>;

export type ApiError = {
  error: { code: string; message: string; details?: unknown };
};

// ---------- Entries ----------

const ulidSchema = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'Invalid id');
const daySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid day');
const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Invalid time');
const bodySchema = z.string().trim().min(1).max(20_000);

/** Leave / holiday: first and last day off, inclusive. */
export const createLeaveSchema = z
  .object({ startDay: daySchema, endDay: daySchema })
  .strict()
  .refine((v) => v.startDay <= v.endDay, {
    message: 'The last day off is before the first',
    path: ['endDay'],
  });
export type CreateLeave = z.infer<typeof createLeaveSchema>;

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
    /** Top-level tasks: no day, goes to the Someday list (wins over plannedDay). */
    someday: z.boolean().optional(),
    time: timeSchema.nullish(),
    important: z.boolean().optional(),
  })
  .strict();
export type CreateEntry = z.infer<typeof createEntrySchema>;

export const patchEntrySchema = z
  .object({
    body: bodySchema,
    status: z.enum(STATUSES),
    /** null = move to Someday (no day). */
    plannedDay: daySchema.nullable(),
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
  /** Top-level tasks in Someday only: the local day it went there. */
  somedaySince: string | null;
  /** Day view only: carried into this day from an earlier one. */
  carried: boolean;
  /** Day view of a past day only: the task has since moved on to another day. */
  departed: Departed | null;
  children: EntryDto[];
};

/** `to` is the day it went to; null = Someday. */
export type Departed = { kind: 'carried' | 'rescheduled' | 'planned'; to: string | null };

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

export type SomedayDto = {
  today: string;
  /** Top-level tasks without a day. Ticking one done moves it to today. */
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
  /** The day page the entry belongs to (open it there); null = the Someday list. */
  day: string | null;
  /** Body excerpt; matches wrapped in \u0002…\u0003 (see shared/search.ts). */
  snippet: string;
  /** For sub-tasks and notes on tasks: the parent's text, for context. */
  parentBody: string | null;
  time: string | null;
};

export type SearchDto = { results: SearchResult[]; hasMore: boolean };

export type TagDto = { name: string; count: number };
