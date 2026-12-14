import { sql } from 'drizzle-orm';
import { strToU8, zipSync } from 'fflate';
import { type ExportEntry, exportMarkdown } from '../../shared/export';
import type { User } from '../db/schema';
import type { Db } from '../env';
import { listLeave, parseWorkDays } from './leave';
import { listSpaces } from './spaces';

// Export everything the user can see (SPEC U-2): JSON (complete, for
// re-import or other tools) or Markdown (one file per day, zipped).
// Soft-deleted entries are left out.

type Raw = {
  id: string;
  space_id: string;
  parent_id: string | null;
  type: ExportEntry['type'];
  body: string;
  status: ExportEntry['status'];
  origin_day: string;
  planned_day: string | null;
  time: string | null;
  position: string;
  important: number;
  follows_up_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  tags: string | null;
};

async function load(db: Db, user: User) {
  const spaces = await listSpaces(db, user.id);
  const rows = await db.all<Raw>(sql`
    SELECT e.id, e.space_id, e.parent_id, e.type, e.body, e.status, e.origin_day,
      e.planned_day, e.time, e.position, e.important, e.follows_up_id, e.completed_at,
      e.created_at, e.updated_at,
      (SELECT group_concat(t.name, ' ') FROM entry_tags et JOIN tags t ON t.id = et.tag_id
       WHERE et.entry_id = e.id) AS tags
    FROM entries e
    WHERE e.deleted_at IS NULL
      AND e.space_id IN (SELECT space_id FROM space_members WHERE user_id = ${user.id})
    ORDER BY e.created_at`);
  return { spaces, rows };
}

export async function exportJson(db: Db, user: User) {
  const { spaces, rows } = await load(db, user);
  const events = await db.all<Record<string, unknown>>(sql`
    SELECT ev.entry_id AS entryId, ev.kind, ev.from_value AS fromValue, ev.to_value AS toValue,
      ev.day, ev.at
    FROM entry_events ev JOIN entries e ON e.id = ev.entry_id
    WHERE e.deleted_at IS NULL
      AND e.space_id IN (SELECT space_id FROM space_members WHERE user_id = ${user.id})
    ORDER BY ev.at`);
  return {
    format: 'daybook-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    user: {
      email: user.email,
      timezone: user.timezone,
      locale: user.locale,
      workDays: parseWorkDays(user.workDays),
    },
    spaces: spaces.map(({ id, name, colour, archivedAt, work }) => ({
      id,
      name,
      colour,
      archivedAt,
      work,
    })),
    leave: (await listLeave(db, user.id)).map(({ startDay, endDay }) => ({ startDay, endDay })),
    entries: rows.map((r) => ({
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
      tags: r.tags ? r.tags.split(' ') : [],
    })),
    events,
  };
}

/** Zip of YYYY/YYYY-MM-DD.md files (stored, not compressed: cheap on CPU). */
export async function exportMarkdownZip(db: Db, user: User): Promise<Uint8Array> {
  const { spaces, rows } = await load(db, user);
  const files = exportMarkdown(
    rows.map((r) => ({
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
      createdAt: r.created_at,
    })),
    spaces,
    user.locale,
  );
  const zip: Record<string, Uint8Array> = {};
  for (const [path, text] of files) zip[`daybook/${path}`] = strToU8(text);
  return zipSync(zip, { level: 0 });
}
