import { and, asc, eq } from 'drizzle-orm';
import type { SpaceColour, SpaceDto } from '../../shared/api';
import { spaceMembers, spaces } from '../db/schema';
import type { Db } from '../env';

/** Spaces the user is a member of, in display order. */
export async function listSpaces(db: Db, userId: string): Promise<SpaceDto[]> {
  const rows = await db
    .select({
      id: spaces.id,
      name: spaces.name,
      colour: spaces.colour,
      position: spaces.position,
      archivedAt: spaces.archivedAt,
      role: spaceMembers.role,
    })
    .from(spaces)
    .innerJoin(
      spaceMembers,
      and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, userId)),
    )
    .orderBy(asc(spaces.position));
  return rows.map((r) => ({ ...r, colour: r.colour as SpaceColour }));
}
