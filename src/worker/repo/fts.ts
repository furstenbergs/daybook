import { eq, inArray, sql } from 'drizzle-orm';
import { extractTags } from '../../shared/parse';
import { entriesFts } from '../db/fts';
import { entriesFtsMap } from '../db/schema';
import type { Db } from '../env';

// Keeps entries_fts in sync (SPEC M4). Statements are returned, not run, so
// callers put them in the same D1 batch (one transaction) as the entry write.
// entries_fts.rowid = entries_fts_map.rowid, a stable integer per entry.

type BatchItem = Parameters<Db['batch']>[0][number];

const tagText = (body: string) => extractTags(body).join(' ');

const rowidOf = (db: Db, entryIds: string[]) =>
  db
    .select({ rowid: entriesFtsMap.rowid })
    .from(entriesFtsMap)
    .where(inArray(entriesFtsMap.entryId, entryIds));

export function ftsInsert(db: Db, entryId: string, body: string): BatchItem[] {
  return [
    db.insert(entriesFtsMap).values({ entryId }).onConflictDoNothing(),
    db.insert(entriesFts).select(
      db
        .select({
          rowid: entriesFtsMap.rowid,
          body: sql<string>`${body}`.as('body'),
          tags: sql<string>`${tagText(body)}`.as('tags'),
        })
        .from(entriesFtsMap)
        .where(eq(entriesFtsMap.entryId, entryId)),
    ),
  ];
}

export function ftsUpdate(db: Db, entryId: string, body: string): BatchItem[] {
  return [
    db
      .update(entriesFts)
      .set({ body, tags: tagText(body) })
      .where(inArray(entriesFts.rowid, rowidOf(db, [entryId]))),
  ];
}

export function ftsDelete(db: Db, entryIds: string[]): BatchItem[] {
  return [db.delete(entriesFts).where(inArray(entriesFts.rowid, rowidOf(db, entryIds)))];
}
