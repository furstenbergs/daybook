import { and, eq, inArray, isNull, type SQL, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { ulid } from 'ulidx';
import {
  type CreateEntry,
  type DayDto,
  type EntryDetailDto,
  type EntryDto,
  type EntryLink,
  type EventDto,
  type FollowUp,
  MAX_TASK_DEPTH,
  type MoveEntry,
  type PatchEntry,
  type SomedayDto,
  type UpcomingDto,
} from '../../shared/api';
import { addDays, timeIn, todayIn } from '../../shared/date';
import { compareTasks } from '../../shared/order';
import { extractTags } from '../../shared/parse';
import { entries, entryEvents, entryTags, spaces, tags, type User } from '../db/schema';
import type { Db } from '../env';
import { AppError } from '../errors';
import { type EntryRow, requireEntryRole, requireSpaceRole } from './access';
import { ftsDelete, ftsInsert, ftsUpdate } from './fts';
import { isUserWorkDay } from './leave';

// All entry reads/writes. Every function takes the signed-in user and goes
// through requireSpaceRole/requireEntryRole or a space_members join.

const badRequest = (code: string, message: string) => new AppError(400, code, message);

type BatchItem = Parameters<Db['batch']>[0][number];

// ---------- Row mapping ----------

type RawRow = {
  id: string;
  space_id: string;
  parent_id: string | null;
  type: EntryDto['type'];
  body: string;
  status: EntryDto['status'];
  origin_day: string;
  planned_day: string | null;
  time: string | null;
  position: string;
  important: number;
  follows_up_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  doing_since: string | null;
  someday_since: string | null;
  depth: number;
  carried_in?: number;
  departed_kind?: 'carried' | 'rescheduled' | 'planned' | null;
  departed_to?: string | null;
};

function rawToDto(r: RawRow): EntryDto {
  return {
    id: r.id,
    spaceId: r.space_id,
    parentId: r.parent_id,
    type: r.type,
    body: r.body,
    status: r.status,
    originDay: r.origin_day,
    plannedDay: r.planned_day,
    time: r.time,
    position: r.position,
    important: Boolean(r.important),
    followsUpId: r.follows_up_id,
    completedAt: r.completed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    doingSince: r.doing_since,
    somedaySince: r.someday_since,
    carried: Boolean(r.carried_in),
    // departed_to '' or null = moved to Someday.
    departed: r.departed_kind ? { kind: r.departed_kind, to: r.departed_to || null } : null,
    children: [],
  };
}

export function rowToDto(r: EntryRow): EntryDto {
  return {
    id: r.id,
    spaceId: r.spaceId,
    parentId: r.parentId,
    type: r.type,
    body: r.body,
    status: r.status,
    originDay: r.originDay,
    plannedDay: r.plannedDay,
    time: r.time,
    position: r.position,
    important: r.important,
    followsUpId: r.followsUpId,
    completedAt: r.completedAt,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    doingSince: null,
    somedaySince: null,
    carried: false,
    departed: null,
    children: [],
  };
}

/** Children: sub-tasks (manual order) before notes (oldest first). */
function compareChildren(a: EntryDto, b: EntryDto) {
  if (a.type !== b.type) return a.type === 'task' ? -1 : 1;
  return a.type === 'task' ? compareTasks(a, b) : a.createdAt.localeCompare(b.createdAt);
}

/** Nests rows under their parents; returns the roots (rows whose parent is not in the set). */
function buildTree(rows: EntryDto[]): EntryDto[] {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const roots: EntryDto[] = [];
  for (const r of rows) {
    const parent = r.parentId ? byId.get(r.parentId) : undefined;
    if (parent) parent.children.push(r);
    else roots.push(r);
  }
  for (const r of rows) r.children.sort(compareChildren);
  return roots;
}

const DOING_SINCE = sql`CASE WHEN tree.status = 'doing' THEN (
  SELECT max(ev.at) FROM entry_events ev
  WHERE ev.entry_id = tree.id AND ev.kind = 'status' AND ev.to_value = 'doing'
) END AS doing_since`;

/** Top-level task without a day: the local day it last went to Someday. */
const SOMEDAY_SINCE = sql`CASE WHEN tree.parent_id IS NULL AND tree.type = 'task'
  AND tree.planned_day IS NULL THEN coalesce((
    SELECT ev.day FROM entry_events ev
    WHERE ev.entry_id = tree.id AND ev.kind IN ('created', 'rescheduled') AND ev.to_value IS NULL
    ORDER BY ev.at DESC LIMIT 1
  ), tree.origin_day) END AS someday_since`;

/**
 * Rows matching `rootWhere` (alias e) plus all their non-deleted descendants.
 * `extra` adds computed columns over `tree`.
 */
async function selectTrees(db: Db, rootWhere: SQL, extra: SQL = sql``): Promise<RawRow[]> {
  return db.all<RawRow>(sql`
    WITH RECURSIVE tree AS (
      SELECT e.*, 0 AS depth FROM entries e WHERE e.deleted_at IS NULL AND ${rootWhere}
      UNION ALL
      SELECT c.*, tree.depth + 1 FROM entries c JOIN tree ON c.parent_id = tree.id
      WHERE c.deleted_at IS NULL AND tree.depth < 6
    )
    SELECT tree.*, ${DOING_SINCE}, ${SOMEDAY_SINCE} ${extra} FROM tree`);
}

/**
 * The first carried/rescheduled event that took a task away from `day`.
 * A move to Someday has no to_value; it comes back as '' to tell it apart
 * from "no such event".
 */
const leftDay = (day: string, col: 'kind' | 'to_value') => sql`(
  SELECT ${col === 'kind' ? sql`ev.kind` : sql`coalesce(ev.to_value, '')`} FROM entry_events ev
  WHERE ev.entry_id = tree.id AND ev.kind IN ('carried', 'rescheduled') AND ev.from_value = ${day}
  ORDER BY ev.at LIMIT 1
)`;

const memberSpaces = (userId: string) =>
  sql`e.space_id IN (SELECT space_id FROM space_members WHERE user_id = ${userId})`;

// ---------- Day view ----------

export async function getDay(
  db: Db,
  user: User,
  day: string,
  spaceFilter: string[] | null,
): Promise<DayDto> {
  const today = todayIn(user.timezone);
  const isPast = day < today;
  const rows = await selectTrees(
    db,
    sql`e.parent_id IS NULL AND ${memberSpaces(user.id)} AND (
      (e.type = 'task' AND e.planned_day = ${day}) OR
      (e.type IN ('note', 'log') AND e.origin_day = ${day}) OR
      (${isPast ? 1 : 0} = 1 AND e.type = 'task' AND e.planned_day IS NOT ${day} AND (
        e.origin_day = ${day} OR EXISTS (
          SELECT 1 FROM entry_events ev WHERE ev.entry_id = e.id
          AND ev.kind IN ('carried', 'rescheduled') AND ev.from_value = ${day}
        )
      ))
    )`,
    sql`,
    CASE WHEN tree.depth = 0 AND tree.type = 'task' AND tree.planned_day = ${day}
      AND tree.origin_day < ${day} AND EXISTS (
        SELECT 1 FROM entry_events ev
        WHERE ev.entry_id = tree.id AND ev.kind = 'carried' AND ev.to_value = ${day}
      ) THEN 1 ELSE 0 END AS carried_in,
    CASE WHEN tree.depth = 0 AND tree.type = 'task' AND tree.planned_day IS NOT ${day}
      THEN coalesce(${leftDay(day, 'kind')}, 'planned') END AS departed_kind,
    CASE WHEN tree.depth = 0 AND tree.type = 'task' AND tree.planned_day IS NOT ${day}
      THEN coalesce(${leftDay(day, 'to_value')}, tree.planned_day) END AS departed_to`,
  );
  const roots = buildTree(rows.map(rawToDto));

  const counts: Record<string, number> = {};
  for (const r of roots) counts[r.spaceId] = (counts[r.spaceId] ?? 0) + 1;

  const visible = spaceFilter?.length
    ? roots.filter((r) => spaceFilter.includes(r.spaceId))
    : roots;
  const tasks = visible.filter((r) => r.type === 'task');

  const noteKey = (e: EntryDto) => e.time ?? timeIn(user.timezone, new Date(e.createdAt));
  return {
    day,
    today,
    carried: tasks.filter((t) => t.carried).sort(compareTasks),
    tasks: tasks.filter((t) => !t.carried && !t.departed).sort(compareTasks),
    departed: tasks.filter((t) => t.departed).sort(compareTasks),
    notes: visible
      .filter((r) => r.type !== 'task')
      .sort(
        (a, b) => noteKey(a).localeCompare(noteKey(b)) || a.createdAt.localeCompare(b.createdAt),
      ),
    counts,
  };
}

// ---------- Upcoming ----------

export async function getUpcoming(db: Db, user: User, days: number): Promise<UpcomingDto> {
  const today = todayIn(user.timezone);
  const rows = await selectTrees(
    db,
    sql`e.parent_id IS NULL AND e.type = 'task' AND ${memberSpaces(user.id)}
      AND e.planned_day > ${today} AND e.planned_day <= ${addDays(today, days)}`,
  );
  const tasks = buildTree(rows.map(rawToDto)).sort(
    (a, b) => (a.plannedDay ?? '').localeCompare(b.plannedDay ?? '') || compareTasks(a, b),
  );
  return { today, tasks };
}

// ---------- Someday ----------

/** Top-level tasks without a day (the Someday list). */
export async function getSomeday(db: Db, user: User): Promise<SomedayDto> {
  const rows = await selectTrees(
    db,
    sql`e.parent_id IS NULL AND e.type = 'task' AND e.planned_day IS NULL AND ${memberSpaces(user.id)}`,
  );
  return { today: todayIn(user.timezone), tasks: buildTree(rows.map(rawToDto)).sort(compareTasks) };
}

// ---------- Detail ----------

export async function getEntryDetail(db: Db, user: User, id: string): Promise<EntryDetailDto> {
  const { role } = await requireEntryRole(db, user.id, id, 'viewer');
  const rows = await selectTrees(db, sql`e.id = ${id}`);
  const [entry] = buildTree(rows.map(rawToDto));
  if (!entry) throw new AppError(404, 'not_found', 'Entry not found');
  const [events, line, links] = await Promise.all([
    db.select().from(entryEvents).where(eq(entryEvents.entryId, id)).orderBy(entryEvents.at),
    lineage(db, id),
    db.all<{
      id: string;
      type: EntryLink['type'];
      body: string;
      status: EntryLink['status'];
      origin_day: string;
      planned_day: string | null;
      follows_up_id: string | null;
    }>(sql`
      SELECT e.id, e.type, e.body, e.status, e.origin_day, e.planned_day, e.follows_up_id
      FROM entries e
      WHERE e.deleted_at IS NULL AND ${memberSpaces(user.id)}
        AND (e.id = ${entry.followsUpId ?? ''} OR e.follows_up_id = ${id})
      ORDER BY e.created_at`),
  ]);
  const toLink = (l: (typeof links)[number]): EntryLink => ({
    id: l.id,
    type: l.type,
    body: l.body,
    status: l.status,
    originDay: l.origin_day,
    plannedDay: l.planned_day,
  });
  const source = links.find((l) => l.id === entry.followsUpId);
  return {
    entry,
    role,
    followsUp: source ? toLink(source) : null,
    followUps: links.filter((l) => l.follows_up_id === id).map(toLink),
    depth: line.length,
    events: events.map(
      (e): EventDto => ({
        id: e.id,
        kind: e.kind,
        fromValue: e.fromValue,
        toValue: e.toValue,
        day: e.day,
        at: e.at,
      }),
    ),
  };
}

// ---------- Helpers for writes ----------

/** Ancestors from the entry itself upwards (index 0 = the entry). */
async function lineage(db: Db, id: string) {
  return db.all<{ id: string; parent_id: string | null; planned_day: string | null }>(sql`
    WITH RECURSIVE up(id, parent_id, planned_day, n) AS (
      SELECT id, parent_id, planned_day, 0 FROM entries WHERE id = ${id}
      UNION ALL
      SELECT e.id, e.parent_id, e.planned_day, up.n + 1 FROM entries e JOIN up ON e.id = up.parent_id
      WHERE up.n < 10
    )
    SELECT id, parent_id, planned_day FROM up ORDER BY n`);
}

/** Height of the task subtree rooted at `id` (1 = no sub-tasks). */
async function taskHeight(db: Db, id: string): Promise<number> {
  const row = await db.get<{ h: number }>(sql`
    WITH RECURSIVE down(id, n) AS (
      SELECT id, 1 FROM entries WHERE id = ${id}
      UNION ALL
      SELECT e.id, down.n + 1 FROM entries e JOIN down ON e.parent_id = down.id
      WHERE e.type = 'task' AND e.deleted_at IS NULL AND down.n < 10
    )
    SELECT max(n) AS h FROM down`);
  return row?.h ?? 1;
}

async function subtreeIds(db: Db, id: string): Promise<{ id: string; body: string }[]> {
  return db.all<{ id: string; body: string }>(sql`
    WITH RECURSIVE down(id, body) AS (
      SELECT id, body FROM entries WHERE id = ${id}
      UNION ALL
      SELECT e.id, e.body FROM entries e JOIN down ON e.parent_id = down.id
      WHERE e.deleted_at IS NULL
    )
    SELECT id, body FROM down`);
}

/** Where a new or moved entry sits among siblings. */
type SiblingScope =
  | { parentId: string }
  /** null = the Someday list. */
  | { topLevelTasksOn: string | null; userId: string }
  | { topLevelNotesOn: string; userId: string };

function siblingWhere(scope: SiblingScope): SQL {
  if ('parentId' in scope) return sql`e.parent_id = ${scope.parentId}`;
  if ('topLevelTasksOn' in scope) {
    return sql`e.parent_id IS NULL AND e.type = 'task' AND e.planned_day IS ${scope.topLevelTasksOn} AND ${memberSpaces(scope.userId)}`;
  }
  return sql`e.parent_id IS NULL AND e.type IN ('note', 'log') AND e.origin_day = ${scope.topLevelNotesOn} AND ${memberSpaces(scope.userId)}`;
}

async function positionAtEnd(db: Db, scope: SiblingScope, excludeId?: string): Promise<string> {
  const row = await db.get<{ p: string | null }>(sql`
    SELECT max(e.position) AS p FROM entries e
    WHERE e.deleted_at IS NULL AND ${siblingWhere(scope)} AND e.id != ${excludeId ?? ''}`);
  return generateKeyBetween(row?.p ?? null, null);
}

async function positionBetween(
  db: Db,
  scope: SiblingScope,
  movingId: string,
  afterId?: string | null,
  beforeId?: string | null,
): Promise<string> {
  const sibs = await db.all<{ id: string; position: string }>(sql`
    SELECT e.id, e.position FROM entries e
    WHERE e.deleted_at IS NULL AND ${siblingWhere(scope)} AND e.id != ${movingId}
    ORDER BY e.position`);
  const ai = afterId ? sibs.findIndex((s) => s.id === afterId) : -1;
  const bi = beforeId ? sibs.findIndex((s) => s.id === beforeId) : -1;
  let lo: string | null = null;
  let hi: string | null = null;
  if (ai >= 0) {
    lo = sibs[ai]?.position ?? null;
    hi = sibs[ai + 1]?.position ?? null;
  } else if (bi >= 0) {
    hi = sibs[bi]?.position ?? null;
    lo = sibs[bi - 1]?.position ?? null;
  } else {
    lo = sibs.at(-1)?.position ?? null;
  }
  try {
    return generateKeyBetween(lo, hi);
  } catch {
    // Duplicate positions (e.g. concurrent inserts): fall back to the end.
    return generateKeyBetween(sibs.at(-1)?.position ?? null, null);
  }
}

/** Statements that make entry_tags match the #tags in `body`. */
function tagStatements(db: Db, entryId: string, spaceId: string, body: string): BatchItem[] {
  const names = extractTags(body);
  const stmts: BatchItem[] = [db.delete(entryTags).where(eq(entryTags.entryId, entryId))];
  if (names.length) {
    stmts.push(
      db
        .insert(tags)
        .values(names.map((name) => ({ id: ulid(), spaceId, name })))
        .onConflictDoNothing(),
      db
        .insert(entryTags)
        .select(
          db
            .select({ entryId: sql<string>`${entryId}`.as('entry_id'), tagId: tags.id })
            .from(tags)
            .where(and(eq(tags.spaceId, spaceId), inArray(tags.name, names))),
        )
        .onConflictDoNothing(),
    );
  }
  return stmts;
}

function event(
  db: Db,
  user: User,
  entryId: string,
  kind: EventDto['kind'],
  from: string | null = null,
  to: string | null = null,
) {
  return db.insert(entryEvents).values({
    id: ulid(),
    entryId,
    actorId: user.id,
    kind,
    fromValue: from,
    toValue: to,
    day: todayIn(user.timezone),
    at: new Date().toISOString(),
  });
}

/** Moves an entry and its descendants to another space, re-linking tags. */
async function moveSubtreeToSpace(db: Db, rootId: string, spaceId: string): Promise<BatchItem[]> {
  const nodes = await subtreeIds(db, rootId);
  const ids = nodes.map((n) => n.id);
  return [
    db.update(entries).set({ spaceId }).where(inArray(entries.id, ids)),
    ...nodes.flatMap((n) => tagStatements(db, n.id, spaceId, n.body)),
  ];
}

async function runBatch(db: Db, stmts: BatchItem[]) {
  const [first, ...rest] = stmts;
  if (first) await db.batch([first, ...rest]);
}

/**
 * Carry-on-save (DECISIONS.md #5): an open/doing top-level task saved with a
 * planned day before today moves to today at once, with a `carried` event,
 * instead of waiting for tomorrow's rollover.
 */
function isOverdue(
  e: Pick<EntryRow, 'type' | 'parentId' | 'status' | 'plannedDay'>,
  today: string,
): boolean {
  return (
    e.type === 'task' &&
    !e.parentId &&
    (e.status === 'open' || e.status === 'doing') &&
    e.plannedDay !== null &&
    e.plannedDay < today
  );
}

/**
 * Work tasks don't carry on a day off (a weekend by the user's work days, or
 * leave): like the rollover, they wait on their day for the next work day.
 */
async function restsToday(db: Db, user: User, spaceId: string, today: string): Promise<boolean> {
  const space = await db
    .select({ isWork: spaces.isWork })
    .from(spaces)
    .where(eq(spaces.id, spaceId))
    .get();
  return Boolean(space?.isWork) && !(await isUserWorkDay(db, user, today));
}

// ---------- Create ----------

export async function createEntry(
  db: Db,
  user: User,
  input: CreateEntry,
  opts: { followsUpId?: string } = {},
): Promise<EntryDto> {
  const today = todayIn(user.timezone);
  const now = new Date().toISOString();
  let spaceId = input.spaceId;
  let parent: EntryRow | null = null;

  if (input.parentId) {
    parent = (await requireEntryRole(db, user.id, input.parentId, 'editor')).entry;
    if (parent.type !== 'task') throw badRequest('invalid_parent', 'Only tasks can have children');
    if (input.type === 'log') throw badRequest('invalid_parent', 'Logs cannot be nested');
    if (input.type === 'task') {
      const depth = (await lineage(db, parent.id)).length;
      if (depth + 1 > MAX_TASK_DEPTH) {
        throw badRequest('too_deep', `Tasks nest at most ${MAX_TASK_DEPTH} levels`);
      }
    }
    spaceId = parent.spaceId;
  } else {
    await requireSpaceRole(db, user.id, spaceId, 'editor');
  }

  const isTask = input.type === 'task';
  const topLevel = !parent;
  const someday = isTask && topLevel && Boolean(input.someday);
  const requestedDay = isTask && topLevel && !someday ? (input.plannedDay ?? input.day) : null;
  // Written on a past page and still open: carried to today right away.
  const carry =
    requestedDay !== null && requestedDay < today && !(await restsToday(db, user, spaceId, today));
  const plannedDay = carry ? today : requestedDay;
  // Tasks: written today at the latest. Top-level notes/logs belong to the page
  // they were written on. Notes on tasks carry the real date (SPEC T-4).
  const earlierDay = input.day < today ? input.day : today;
  const originDay = topLevel ? (isTask ? earlierDay : input.day) : today;
  const time = input.type === 'log' ? (input.time ?? timeIn(user.timezone)) : null;

  const scope: SiblingScope = parent
    ? { parentId: parent.id }
    : isTask
      ? { topLevelTasksOn: plannedDay, userId: user.id }
      : { topLevelNotesOn: originDay, userId: user.id };

  const row: EntryRow = {
    id: input.id ?? ulid(),
    spaceId,
    authorId: user.id,
    parentId: parent?.id ?? null,
    type: input.type,
    body: input.body,
    status: isTask ? 'open' : null,
    originDay,
    plannedDay,
    time,
    position: await positionAtEnd(db, scope),
    important: isTask ? Boolean(input.important) : false,
    followsUpId: opts.followsUpId ?? null,
    remindAt: null,
    recurrence: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  const stmts: BatchItem[] = [
    db.insert(entries).values(row),
    event(db, user, row.id, 'created', null, requestedDay),
    ...tagStatements(db, row.id, spaceId, row.body),
    ...ftsInsert(db, row.id, row.body),
  ];
  if (carry) stmts.push(event(db, user, row.id, 'carried', requestedDay, today));
  if (opts.followsUpId) {
    stmts.push(event(db, user, opts.followsUpId, 'followed_up', null, row.id));
  }
  if (parent && input.type === 'note')
    stmts.push(event(db, user, parent.id, 'note_added', null, row.id));

  try {
    await runBatch(db, stmts);
  } catch (err) {
    if (String(err).includes('UNIQUE constraint failed: entries.id')) {
      throw new AppError(409, 'conflict', 'Entry id already exists');
    }
    throw err;
  }
  return rowToDto(row);
}

// ---------- Update ----------

export async function updateEntry(
  db: Db,
  user: User,
  id: string,
  patch: PatchEntry,
): Promise<EntryDetailDto> {
  const { entry } = await requireEntryRole(db, user.id, id, 'editor');
  const now = new Date().toISOString();
  const set: Partial<EntryRow> = {};
  const stmts: BatchItem[] = [];
  const isTask = entry.type === 'task';

  if (patch.body !== undefined && patch.body !== entry.body) {
    set.body = patch.body;
    stmts.push(event(db, user, id, 'edited'));
  }

  if (patch.status !== undefined && patch.status !== entry.status) {
    if (!isTask) throw badRequest('invalid_field', 'Only tasks have a status');
    set.status = patch.status;
    set.completedAt = patch.status === 'done' ? now : null;
    stmts.push(event(db, user, id, 'status', entry.status, patch.status));
  }

  if (patch.plannedDay !== undefined && patch.plannedDay !== entry.plannedDay) {
    if (!isTask || entry.parentId) {
      throw badRequest('invalid_field', 'Only top-level tasks can be planned');
    }
    set.plannedDay = patch.plannedDay;
    set.position = await positionAtEnd(
      db,
      { topLevelTasksOn: patch.plannedDay, userId: user.id },
      id,
    );
    stmts.push(event(db, user, id, 'rescheduled', entry.plannedDay, patch.plannedDay));
  }

  // Done/dropped on a past day's page = done that day (back-filling, or
  // ticking off on yesterday's page what was carried to today).
  const closing = set.status === 'done' || set.status === 'dropped';
  const today = todayIn(user.timezone);
  const plannedNow = set.plannedDay !== undefined ? set.plannedDay : entry.plannedDay;
  if (closing && isTask && !entry.parentId && plannedNow === null) {
    // Finished from the Someday list: it was done today, so it goes on today's page.
    set.plannedDay = today;
    set.position = await positionAtEnd(db, { topLevelTasksOn: today, userId: user.id }, id);
    stmts.push(event(db, user, id, 'rescheduled', null, today));
  } else if (
    closing &&
    patch.onDay &&
    patch.onDay < today &&
    patch.plannedDay === undefined &&
    isTask &&
    !entry.parentId &&
    entry.plannedDay !== patch.onDay &&
    patch.onDay >= entry.originDay
  ) {
    set.plannedDay = patch.onDay;
    set.position = await positionAtEnd(db, { topLevelTasksOn: patch.onDay, userId: user.id }, id);
    stmts.push(event(db, user, id, 'rescheduled', entry.plannedDay, patch.onDay));
  }

  if (patch.time !== undefined && patch.time !== entry.time) {
    if (entry.type !== 'log') throw badRequest('invalid_field', 'Only logs have a time');
    set.time = patch.time;
  }

  if (patch.important !== undefined && patch.important !== entry.important) {
    if (!isTask) throw badRequest('invalid_field', 'Only tasks can be important');
    set.important = patch.important;
  }

  const after = { ...entry, ...set };
  if (
    isOverdue(after, today) &&
    !(await restsToday(db, user, patch.spaceId ?? entry.spaceId, today))
  ) {
    set.plannedDay = today;
    set.position = await positionAtEnd(db, { topLevelTasksOn: today, userId: user.id }, id);
    stmts.push(event(db, user, id, 'carried', after.plannedDay, today));
  }

  let spaceStmts: BatchItem[] = [];
  if (patch.spaceId !== undefined && patch.spaceId !== entry.spaceId) {
    if (entry.parentId) throw badRequest('invalid_field', 'Sub-entries follow their parent space');
    await requireSpaceRole(db, user.id, patch.spaceId, 'editor');
    spaceStmts = await moveSubtreeToSpace(db, id, patch.spaceId);
  }

  if (Object.keys(set).length || spaceStmts.length) {
    set.updatedAt = now;
    stmts.unshift(db.update(entries).set(set).where(eq(entries.id, id)));
    // Space moves re-tag the whole subtree; otherwise re-tag on body change.
    if (spaceStmts.length) stmts.push(...spaceStmts);
    else if (set.body) stmts.push(...tagStatements(db, id, entry.spaceId, set.body));
    if (set.body) stmts.push(...ftsUpdate(db, id, set.body));
    await runBatch(db, stmts);
  }
  return getEntryDetail(db, user, id);
}

// ---------- Delete (soft) ----------

export async function deleteEntry(db: Db, user: User, id: string): Promise<void> {
  await requireEntryRole(db, user.id, id, 'editor');
  const ids = (await subtreeIds(db, id)).map((n) => n.id);
  await runBatch(db, [
    db
      .update(entries)
      .set({ deletedAt: new Date().toISOString() })
      .where(and(inArray(entries.id, ids), isNull(entries.deletedAt))),
    ...ftsDelete(db, ids),
  ]);
}

// ---------- Move / reorder / reparent ----------

export async function moveEntry(
  db: Db,
  user: User,
  id: string,
  input: MoveEntry,
): Promise<EntryDetailDto> {
  const { entry } = await requireEntryRole(db, user.id, id, 'editor');
  const set: Partial<EntryRow> = { updatedAt: new Date().toISOString() };
  let spaceStmts: BatchItem[] = [];
  let scope: SiblingScope;

  if (input.parentId) {
    const parent = (await requireEntryRole(db, user.id, input.parentId, 'editor')).entry;
    if (parent.type !== 'task') throw badRequest('invalid_parent', 'Only tasks can have children');
    if (entry.type === 'log') throw badRequest('invalid_parent', 'Logs cannot be nested');
    const parentLine = await lineage(db, parent.id);
    if (parentLine.some((a) => a.id === id)) {
      throw badRequest('invalid_parent', 'Cannot move an entry under itself');
    }
    if (entry.type === 'task' && parentLine.length + (await taskHeight(db, id)) > MAX_TASK_DEPTH) {
      throw badRequest('too_deep', `Tasks nest at most ${MAX_TASK_DEPTH} levels`);
    }
    set.parentId = parent.id;
    set.plannedDay = null;
    if (parent.spaceId !== entry.spaceId) {
      spaceStmts = await moveSubtreeToSpace(db, id, parent.spaceId);
    }
    scope = { parentId: parent.id };
  } else {
    set.parentId = null;
    if (entry.type === 'task') {
      // Outdenting to the top: take the day of the task it was under.
      // A root without a day is in Someday, so the outdented task stays there too.
      const line = await lineage(db, id);
      set.plannedDay = entry.parentId ? (line.at(-1)?.planned_day ?? null) : entry.plannedDay;
      scope = { topLevelTasksOn: set.plannedDay ?? null, userId: user.id };
    } else {
      scope = { topLevelNotesOn: entry.originDay, userId: user.id };
    }
  }

  const stmts: BatchItem[] = [];
  const today = todayIn(user.timezone);
  const after = { ...entry, ...set };
  if (isOverdue(after, today) && !(await restsToday(db, user, entry.spaceId, today))) {
    // Outdented from a task on an earlier day: lands on today.
    stmts.push(event(db, user, id, 'carried', after.plannedDay, today));
    set.plannedDay = today;
    scope = { topLevelTasksOn: today, userId: user.id };
  }
  set.position = await positionBetween(db, scope, id, input.afterId, input.beforeId);
  await runBatch(db, [
    db.update(entries).set(set).where(eq(entries.id, id)),
    ...stmts,
    ...spaceStmts,
  ]);
  return getEntryDetail(db, user, id);
}

// ---------- Follow-up ----------

/** New task on a later day linked to a task or note (SPEC T-12). */
export async function createFollowUp(
  db: Db,
  user: User,
  id: string,
  input: FollowUp,
): Promise<EntryDto> {
  const { entry } = await requireEntryRole(db, user.id, id, 'editor');
  if (entry.type === 'log') throw badRequest('invalid_field', 'Logs cannot be followed up');
  return createEntry(
    db,
    user,
    {
      type: 'task',
      spaceId: entry.spaceId,
      body: input.body ?? entry.body,
      day: todayIn(user.timezone),
      plannedDay: input.plannedDay,
    },
    { followsUpId: entry.id },
  );
}
