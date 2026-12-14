import { sql } from 'drizzle-orm';
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core';

// Mirrors SPEC.md §5. The FTS5 table lives in a hand-written migration
// (drizzle-kit cannot generate virtual tables), see migrations/0001_*.sql.

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name'),
  timezone: text('timezone').notNull().default('Europe/Zurich'),
  locale: text('locale', { enum: ['en', 'de'] })
    .notNull()
    .default('en'),
  theme: text('theme', { enum: ['system', 'light', 'dark'] })
    .notNull()
    .default('system'),
  lastRolloverDay: text('last_rollover_day'),
  /** ISO weekdays (1 = Mon … 7 = Sun) when work spaces carry over, e.g. '12345'. */
  workDays: text('work_days').notNull().default('12345'),
  createdAt: text('created_at').notNull(),
});

export const spaces = sqliteTable('spaces', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  colour: text('colour').notNull(),
  ownerId: text('owner_id')
    .notNull()
    .references(() => users.id),
  position: text('position').notNull(),
  createdAt: text('created_at').notNull(),
  archivedAt: text('archived_at'),
  /** Work space: its tasks rest on days off (weekends, leave) and hide during leave. */
  isWork: integer('is_work', { mode: 'boolean' }).notNull().default(false),
});

export const spaceMembers = sqliteTable(
  'space_members',
  {
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    role: text('role', { enum: ['owner', 'editor', 'viewer'] }).notNull(),
    addedAt: text('added_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.spaceId, t.userId] }),
    index('space_members_user').on(t.userId),
    check('space_members_role', sql`${t.role} IN ('owner','editor','viewer')`),
  ],
);

export const entries = sqliteTable(
  'entries',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id),
    authorId: text('author_id')
      .notNull()
      .references(() => users.id),
    parentId: text('parent_id').references((): AnySQLiteColumn => entries.id),
    type: text('type', { enum: ['task', 'note', 'log'] }).notNull(),
    body: text('body').notNull(),
    status: text('status', { enum: ['open', 'doing', 'done', 'dropped'] }),
    originDay: text('origin_day').notNull(),
    plannedDay: text('planned_day'),
    time: text('time'),
    position: text('position').notNull(),
    important: integer('important', { mode: 'boolean' }).notNull().default(false),
    followsUpId: text('follows_up_id').references((): AnySQLiteColumn => entries.id),
    remindAt: text('remind_at'),
    recurrence: text('recurrence'),
    completedAt: text('completed_at'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    index('entries_space_planned').on(t.spaceId, t.plannedDay).where(sql`${t.deletedAt} IS NULL`),
    index('entries_space_origin').on(t.spaceId, t.originDay).where(sql`${t.deletedAt} IS NULL`),
    index('entries_parent').on(t.parentId),
    index('entries_follows_up').on(t.followsUpId),
    check('entries_type', sql`${t.type} IN ('task','note','log')`),
    check('entries_status', sql`${t.status} IN ('open','doing','done','dropped')`),
  ],
);

export const entryEvents = sqliteTable(
  'entry_events',
  {
    id: text('id').primaryKey(),
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id),
    actorId: text('actor_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind', {
      enum: ['created', 'status', 'carried', 'rescheduled', 'edited', 'note_added', 'followed_up'],
    }).notNull(),
    fromValue: text('from_value'),
    toValue: text('to_value'),
    day: text('day').notNull(),
    at: text('at').notNull(),
  },
  (t) => [index('entry_events_entry').on(t.entryId, t.at)],
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    spaceId: text('space_id')
      .notNull()
      .references(() => spaces.id),
    name: text('name').notNull(),
  },
  (t) => [unique('tags_space_name').on(t.spaceId, t.name)],
);

export const entryTags = sqliteTable(
  'entry_tags',
  {
    entryId: text('entry_id')
      .notNull()
      .references(() => entries.id),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id),
  },
  (t) => [primaryKey({ columns: [t.entryId, t.tagId] }), index('entry_tags_tag').on(t.tagId)],
);

// v2: created now so later features need no table rewrite.
export const daySnapshots = sqliteTable(
  'day_snapshots',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    day: text('day').notNull(),
    source: text('source').notNull(),
    data: text('data').notNull(),
    capturedAt: text('captured_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.day, t.source] })],
);

export const integrations = sqliteTable('integrations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id),
  kind: text('kind').notNull(),
  config: text('config').notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
});

// Leave / holidays: days off from work spaces, first and last day inclusive.
// Belongs to the user, never shared (like snapshots).
export const leavePeriods = sqliteTable(
  'leave_periods',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    startDay: text('start_day').notNull(),
    endDay: text('end_day').notNull(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [
    index('leave_periods_user').on(t.userId, t.startDay),
    check('leave_periods_range', sql`${t.startDay} <= ${t.endDay}`),
  ],
);

// Stable integer rowids for the FTS index (entries.rowid is implicit and can
// change on dump/restore). DECISIONS.md #1.
export const entriesFtsMap = sqliteTable('entries_fts_map', {
  rowid: integer('rowid').primaryKey({ autoIncrement: true }),
  entryId: text('entry_id')
    .notNull()
    .unique()
    .references(() => entries.id),
});

export type User = typeof users.$inferSelect;
export type Space = typeof spaces.$inferSelect;
