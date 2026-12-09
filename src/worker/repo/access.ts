import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Role } from '../../shared/api';
import { entries, spaceMembers } from '../db/schema';
import type { Db } from '../env';
import { forbidden, notFound } from '../errors';

// The single permission layer (SPEC.md §5 "Permission rule"). Every query on
// spaces, entries or tags must be scoped through one of these helpers.

const RANK: Record<Role, number> = { viewer: 0, editor: 1, owner: 2 };

/** Space ids the user may access with at least `minRole`. */
export function memberSpaceIds(db: Db, userId: string, minRole: Role = 'viewer') {
  const allowed = (Object.keys(RANK) as Role[]).filter((r) => RANK[r] >= RANK[minRole]);
  return db
    .select({ id: spaceMembers.spaceId })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, userId), inArray(spaceMembers.role, allowed)));
}

/**
 * Throws 404 if the user is not a member of the space (so ids of other users'
 * spaces are not revealed), 403 if their role is too low. Returns their role.
 */
export async function requireSpaceRole(
  db: Db,
  userId: string,
  spaceId: string,
  minRole: Role,
): Promise<Role> {
  const row = await db
    .select({ role: spaceMembers.role })
    .from(spaceMembers)
    .where(and(eq(spaceMembers.userId, userId), eq(spaceMembers.spaceId, spaceId)))
    .get();
  if (!row) throw notFound('Space not found');
  if (RANK[row.role] < RANK[minRole]) throw forbidden();
  return row.role;
}

export type EntryRow = typeof entries.$inferSelect;

/**
 * Loads a non-deleted entry the user can access with at least `minRole`.
 * 404 if it does not exist or is in a space the user is not a member of.
 */
export async function requireEntryRole(
  db: Db,
  userId: string,
  entryId: string,
  minRole: Role,
): Promise<{ entry: EntryRow; role: Role }> {
  const row = await db
    .select({ entry: entries, role: spaceMembers.role })
    .from(entries)
    .innerJoin(
      spaceMembers,
      and(eq(spaceMembers.spaceId, entries.spaceId), eq(spaceMembers.userId, userId)),
    )
    .where(and(eq(entries.id, entryId), isNull(entries.deletedAt)))
    .get();
  if (!row) throw notFound('Entry not found');
  if (RANK[row.role] < RANK[minRole]) throw forbidden();
  return row;
}
