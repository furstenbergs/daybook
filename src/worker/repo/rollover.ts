import { sql } from 'drizzle-orm';
import { ulid } from 'ulidx';
import { todayIn } from '../../shared/date';
import { type User, users } from '../db/schema';
import type { Db } from '../env';
import { isUserWorkDay } from './leave';

// Carry-over (SPEC §6). For a user whose local date has changed since
// last_rollover_day, every open/doing top-level task planned before today
// moves to today, with one `carried` event per task (from old day → today).
//
// Work spaces rest on days off (weekends by the user's work days, and leave):
// on such a day their tasks stay where they are, and the next work day's
// rollover carries them in one step (Fri → Mon). DECISIONS.md 2026-12-14.
//
// Runs lazily on the first request of a new local day and from the hourly
// cron. Safe to run twice at once: each event insert and update is
// conditional on the task still being on its old day, and a D1 batch is one
// transaction, so a task is carried (and logged) exactly once.

/** D1 allows 100 bound parameters per statement. */
const CHUNK = 30;

export async function rolloverUser(db: Db, user: User, now: Date = new Date()): Promise<number> {
  const today = todayIn(user.timezone, now);
  if (user.lastRolloverDay === today) return 0;
  const workDay = await isUserWorkDay(db, user, today);

  const overdue = await db.all<{ id: string; planned_day: string }>(sql`
    SELECT e.id, e.planned_day FROM entries e
    WHERE e.deleted_at IS NULL AND e.parent_id IS NULL AND e.type = 'task'
      AND e.status IN ('open', 'doing') AND e.planned_day < ${today}
      AND e.space_id IN (
        SELECT space_id FROM space_members
        WHERE user_id = ${user.id} AND role IN ('owner', 'editor')
      )
      AND (${workDay ? 1 : 0} = 1 OR e.space_id NOT IN (SELECT id FROM spaces WHERE is_work = 1))`);

  // Raw D1 statements: Drizzle's raw-SQL runner cannot take part in a batch.
  const d1 = db.$client;
  const at = now.toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (let i = 0; i < overdue.length; i += CHUNK) {
    const chunk = overdue.slice(i, i + CHUNK);
    // Event first, only if the task is still on its old day (not carried yet).
    stmts.push(
      d1
        .prepare(
          `INSERT INTO entry_events (id, entry_id, actor_id, kind, from_value, to_value, day, at)
           SELECT v.column1, v.column2, ?, 'carried', v.column3, ?, ?, ?
           FROM (VALUES ${chunk.map(() => '(?, ?, ?)').join(', ')}) AS v
           WHERE EXISTS (
             SELECT 1 FROM entries e
             WHERE e.id = v.column2 AND e.planned_day = v.column3
               AND e.status IN ('open', 'doing') AND e.deleted_at IS NULL
           )`,
        )
        .bind(
          user.id,
          today,
          today,
          at,
          ...chunk.flatMap((t) => [ulid(now.getTime()), t.id, t.planned_day]),
        ),
      d1
        .prepare(
          `UPDATE entries SET planned_day = ?, updated_at = ?
           WHERE id IN (${chunk.map(() => '?').join(', ')})
             AND planned_day < ? AND status IN ('open', 'doing') AND deleted_at IS NULL`,
        )
        .bind(today, at, ...chunk.map((t) => t.id), today),
    );
  }
  stmts.push(
    d1.prepare('UPDATE users SET last_rollover_day = ? WHERE id = ?').bind(today, user.id),
  );
  await d1.batch(stmts);
  return overdue.length;
}

/** Cron: roll over every user whose local date changed since their last run. */
export async function rolloverDueUsers(db: Db, now: Date = new Date()) {
  const all = await db.select().from(users);
  let carried = 0;
  let rolled = 0;
  for (const user of all) {
    if (user.lastRolloverDay === todayIn(user.timezone, now)) continue;
    carried += await rolloverUser(db, user, now);
    rolled += 1;
  }
  return { users: rolled, carried };
}
