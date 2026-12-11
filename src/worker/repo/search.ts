import { type SQL, sql } from 'drizzle-orm';
import type { SearchDto, SearchQuery, SearchResult, TagDto } from '../../shared/api';
import { parseSearch, toFtsQuery } from '../../shared/search';
import type { Db } from '../env';

// Full-text search (SPEC S-1, S-2) and the tag list (TG-1). Scoped through
// space membership like every other read.

const LIMIT = 100;

type Row = {
  id: string;
  type: SearchResult['type'];
  status: SearchResult['status'];
  space_id: string;
  day: string | null;
  snippet: string;
  parent_body: string | null;
  time: string | null;
};

const list = (items: string[]) =>
  sql.join(
    items.map((x) => sql`${x}`),
    sql`, `,
  );

/**
 * The day page an entry belongs to: tasks where they are planned (NULL for
 * Someday), everything else where written.
 */
const DAY = sql`CASE WHEN e.type = 'task' AND e.parent_id IS NULL
  THEN e.planned_day ELSE e.origin_day END`;

export async function search(
  db: Db,
  userId: string,
  query: Required<Pick<SearchQuery, 'q'>> & {
    spaces: string[];
    tags: string[];
    type?: SearchResult['type'];
    status?: NonNullable<SearchResult['status']>;
    from?: string;
    to?: string;
  },
): Promise<SearchDto> {
  const parsed = parseSearch(query.q);
  const tags = [...new Set([...query.tags.map((t) => t.toLowerCase()), ...parsed.tags])];
  const match = toFtsQuery(parsed.terms);
  if (!match && !tags.length && !query.type && !query.status && !query.from && !query.to) {
    return { results: [], hasMore: false };
  }

  const where: SQL[] = [
    sql`e.deleted_at IS NULL`,
    sql`e.space_id IN (SELECT space_id FROM space_members WHERE user_id = ${userId})`,
  ];
  if (query.spaces.length) where.push(sql`e.space_id IN (${list(query.spaces)})`);
  if (query.type) where.push(sql`e.type = ${query.type}`);
  if (query.status) where.push(sql`e.status = ${query.status}`);
  if (query.from) where.push(sql`${DAY} >= ${query.from}`);
  if (query.to) where.push(sql`${DAY} <= ${query.to}`);
  if (tags.length) {
    where.push(sql`e.id IN (
      SELECT et.entry_id FROM entry_tags et JOIN tags t ON t.id = et.tag_id
      WHERE t.name IN (${list(tags)})
      GROUP BY et.entry_id HAVING count(DISTINCT t.name) = ${tags.length}
    )`);
  }

  const cols = sql`e.id, e.type, e.status, e.space_id, e.time, ${DAY} AS day, p.body AS parent_body`;
  const rows = match
    ? await db.all<Row>(sql`
        SELECT ${cols},
          snippet(entries_fts, 0, char(2), char(3), '…', 24) AS snippet
        FROM entries_fts
        JOIN entries_fts_map m ON m.rowid = entries_fts.rowid
        JOIN entries e ON e.id = m.entry_id
        LEFT JOIN entries p ON p.id = e.parent_id
        WHERE entries_fts MATCH ${match} AND ${sql.join(where, sql` AND `)}
        ORDER BY day DESC, bm25(entries_fts), e.created_at DESC
        LIMIT ${LIMIT + 1}`)
    : await db.all<Row>(sql`
        SELECT ${cols}, substr(e.body, 1, 240) AS snippet
        FROM entries e
        LEFT JOIN entries p ON p.id = e.parent_id
        WHERE ${sql.join(where, sql` AND `)}
        ORDER BY day DESC, e.created_at DESC
        LIMIT ${LIMIT + 1}`);

  return {
    hasMore: rows.length > LIMIT,
    results: rows.slice(0, LIMIT).map((r) => ({
      id: r.id,
      type: r.type,
      status: r.status,
      spaceId: r.space_id,
      day: r.day,
      snippet: r.snippet,
      parentBody: r.parent_body,
      time: r.time,
    })),
  };
}

/** Tags in use in the user's spaces, most used first. */
export async function listTags(db: Db, userId: string, spaces: string[]): Promise<TagDto[]> {
  return db.all<TagDto>(sql`
    SELECT t.name AS name, count(DISTINCT et.entry_id) AS count
    FROM tags t
    JOIN entry_tags et ON et.tag_id = t.id
    JOIN entries e ON e.id = et.entry_id AND e.deleted_at IS NULL
    WHERE t.space_id IN (SELECT space_id FROM space_members WHERE user_id = ${userId})
      ${spaces.length ? sql`AND t.space_id IN (${list(spaces)})` : sql``}
    GROUP BY t.name
    ORDER BY count DESC, t.name`);
}
