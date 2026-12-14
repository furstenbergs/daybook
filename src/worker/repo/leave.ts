import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { ulid } from 'ulidx';
import type { CreateLeave, LeaveDto } from '../../shared/api';
import { isValidDay, isWorkDay } from '../../shared/date';
import { leavePeriods, type User } from '../db/schema';
import type { Db } from '../env';
import { AppError, notFound } from '../errors';

// Work days and leave (DECISIONS.md, 2026-12-14). Leave periods belong to
// one user and are never shared, so they are scoped by user id, not space.

/** users.work_days ('12345') → [1, 2, 3, 4, 5]. */
export function parseWorkDays(raw: string): number[] {
  return [...raw].map(Number).filter((d) => d >= 1 && d <= 7);
}

export function listLeave(db: Db, userId: string): Promise<LeaveDto[]> {
  return db
    .select({ id: leavePeriods.id, startDay: leavePeriods.startDay, endDay: leavePeriods.endDay })
    .from(leavePeriods)
    .where(eq(leavePeriods.userId, userId))
    .orderBy(asc(leavePeriods.startDay), asc(leavePeriods.endDay));
}

export async function createLeave(db: Db, userId: string, input: CreateLeave): Promise<LeaveDto> {
  if (!isValidDay(input.startDay) || !isValidDay(input.endDay)) {
    throw new AppError(400, 'invalid_day', 'Day must be a real YYYY-MM-DD date');
  }
  const row = { id: ulid(), userId, ...input, createdAt: new Date().toISOString() };
  await db.insert(leavePeriods).values(row);
  return { id: row.id, startDay: row.startDay, endDay: row.endDay };
}

export async function deleteLeave(db: Db, userId: string, id: string): Promise<void> {
  const gone = await db
    .delete(leavePeriods)
    .where(and(eq(leavePeriods.id, id), eq(leavePeriods.userId, userId)))
    .returning({ id: leavePeriods.id });
  if (!gone.length) throw notFound('Leave period not found');
}

/** Whether work spaces are "on" for `user` on `day` (a work weekday, not on leave). */
export async function isUserWorkDay(db: Db, user: User, day: string): Promise<boolean> {
  const workDays = parseWorkDays(user.workDays);
  if (!isWorkDay(day, workDays, [])) return false;
  const onLeave = await db
    .select({ id: leavePeriods.id })
    .from(leavePeriods)
    .where(
      and(
        eq(leavePeriods.userId, user.id),
        lte(leavePeriods.startDay, day),
        gte(leavePeriods.endDay, day),
      ),
    )
    .get();
  return !onLeave;
}
