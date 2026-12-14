import { and, asc, eq, sql } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import { ulid } from 'ulidx';
import type { CreateSpace, PatchSpace, SpaceColour, SpaceDto } from '../../shared/api';
import { spaceMembers, spaces } from '../db/schema';
import type { Db } from '../env';
import { AppError } from '../errors';
import { requireSpaceRole } from './access';
import { orphanTags, purgeStatements } from './purge';

// Space management (SPEC TG-2). Only owners rename, recolour, archive or
// delete. Every user keeps at least one active space to write into.

/** Spaces the user is a member of, in display order. */
export async function listSpaces(db: Db, userId: string): Promise<SpaceDto[]> {
  const rows = await db
    .select({
      id: spaces.id,
      name: spaces.name,
      colour: spaces.colour,
      position: spaces.position,
      archivedAt: spaces.archivedAt,
      work: spaces.isWork,
      role: spaceMembers.role,
      entryCount: sql<number>`(
        SELECT count(*) FROM entries e WHERE e.space_id = ${spaces.id} AND e.deleted_at IS NULL
      )`,
    })
    .from(spaces)
    .innerJoin(
      spaceMembers,
      and(eq(spaceMembers.spaceId, spaces.id), eq(spaceMembers.userId, userId)),
    )
    .orderBy(asc(spaces.position));
  return rows.map((r) => ({ ...r, colour: r.colour as SpaceColour }));
}

async function getSpace(db: Db, userId: string, id: string): Promise<SpaceDto> {
  const s = (await listSpaces(db, userId)).find((x) => x.id === id);
  if (!s) throw new AppError(404, 'not_found', 'Space not found');
  return s;
}

/** Throws unless the user keeps another active space after removing `id`. */
async function requireAnotherActive(db: Db, userId: string, id: string) {
  const others = (await listSpaces(db, userId)).filter(
    (s) => s.id !== id && !s.archivedAt && s.role !== 'viewer',
  );
  if (!others.length) {
    throw new AppError(400, 'last_space', 'You need at least one active space');
  }
}

export async function createSpace(db: Db, userId: string, input: CreateSpace): Promise<SpaceDto> {
  const last = (await listSpaces(db, userId)).at(-1);
  const id = ulid();
  const now = new Date().toISOString();
  await db.batch([
    db.insert(spaces).values({
      id,
      name: input.name,
      colour: input.colour,
      isWork: input.work ?? false,
      ownerId: userId,
      position: generateKeyBetween(last?.position ?? null, null),
      createdAt: now,
    }),
    db.insert(spaceMembers).values({ spaceId: id, userId, role: 'owner', addedAt: now }),
  ]);
  return getSpace(db, userId, id);
}

export async function updateSpace(
  db: Db,
  userId: string,
  id: string,
  patch: PatchSpace,
): Promise<SpaceDto> {
  await requireSpaceRole(db, userId, id, 'owner');
  const set: Partial<typeof spaces.$inferInsert> = {};
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.colour !== undefined) set.colour = patch.colour;
  if (patch.work !== undefined) set.isWork = patch.work;
  if (patch.archived === true) {
    await requireAnotherActive(db, userId, id);
    set.archivedAt = new Date().toISOString();
  } else if (patch.archived === false) {
    set.archivedAt = null;
  }
  if (Object.keys(set).length) await db.update(spaces).set(set).where(eq(spaces.id, id));
  return getSpace(db, userId, id);
}

/**
 * Deletes a space. With live entries it needs `moveTo`: every entry (also
 * soft-deleted ones) moves there and tags merge by name. Without live
 * entries, its soft-deleted entries are purged.
 */
export async function deleteSpace(
  db: Db,
  userId: string,
  id: string,
  moveTo: string | undefined,
): Promise<void> {
  await requireSpaceRole(db, userId, id, 'owner');
  await requireAnotherActive(db, userId, id);
  const space = await getSpace(db, userId, id);
  if (moveTo === id) throw new AppError(400, 'invalid_target', 'Choose another space');
  if (space.entryCount > 0 && !moveTo) {
    throw new AppError(409, 'space_not_empty', 'Move the entries to another space first', {
      count: space.entryCount,
    });
  }

  const d1 = db.$client;
  const stmts: D1PreparedStatement[] = [];
  if (moveTo) {
    await requireSpaceRole(db, userId, moveTo, 'editor');
    stmts.push(
      // Tags present in both spaces: link entries to the target's tag.
      d1
        .prepare(
          `INSERT OR IGNORE INTO entry_tags (entry_id, tag_id)
           SELECT et.entry_id, t2.id FROM entry_tags et
           JOIN tags t1 ON t1.id = et.tag_id AND t1.space_id = ?
           JOIN tags t2 ON t2.space_id = ? AND t2.name = t1.name`,
        )
        .bind(id, moveTo),
      d1
        .prepare(
          `DELETE FROM entry_tags WHERE tag_id IN (
             SELECT t1.id FROM tags t1 WHERE t1.space_id = ?
             AND t1.name IN (SELECT name FROM tags WHERE space_id = ?))`,
        )
        .bind(id, moveTo),
      d1
        .prepare(
          `DELETE FROM tags WHERE space_id = ?
           AND name IN (SELECT name FROM tags WHERE space_id = ?)`,
        )
        .bind(id, moveTo),
      // The rest of the tags simply change space.
      d1.prepare('UPDATE tags SET space_id = ? WHERE space_id = ?').bind(moveTo, id),
      d1.prepare('UPDATE entries SET space_id = ? WHERE space_id = ?').bind(moveTo, id),
    );
  } else {
    stmts.push(...purgeStatements(d1, 'space_id = ?', [id]), orphanTags(d1));
    stmts.push(d1.prepare('DELETE FROM tags WHERE space_id = ?').bind(id));
  }
  stmts.push(
    d1.prepare('DELETE FROM space_members WHERE space_id = ?').bind(id),
    d1.prepare('DELETE FROM spaces WHERE id = ?').bind(id),
  );
  await d1.batch(stmts);
}
