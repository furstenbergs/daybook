// Hard deletes. Entries are soft-deleted first (deleted_at) and purged after
// 30 days by the nightly cron (SPEC §5), or when their space is deleted.
// Raw D1 statements in one batch (one transaction); `where` selects the
// doomed entries and must not depend on rows the batch changes before the
// final DELETE.

export function purgeStatements(
  d1: D1Database,
  where: string,
  params: (string | number)[],
): D1PreparedStatement[] {
  const doomed = `SELECT id FROM entries WHERE ${where}`;
  /** Binds `params` once per `${doomed}`/`where` occurrence in the query. */
  const run = (q: string, times = 1) =>
    d1.prepare(q).bind(...Array.from({ length: times }, () => params).flat());
  return [
    // Live entries may point at a doomed one as their follow-up source.
    run(`UPDATE entries SET follows_up_id = NULL WHERE follows_up_id IN (${doomed})`),
    // Defensive: a live child of a doomed parent becomes top level.
    run(
      `UPDATE entries SET parent_id = NULL
       WHERE parent_id IN (${doomed}) AND id NOT IN (${doomed})`,
      2,
    ),
    run(`DELETE FROM entries_fts WHERE rowid IN (
           SELECT rowid FROM entries_fts_map WHERE entry_id IN (${doomed}))`),
    run(`DELETE FROM entries_fts_map WHERE entry_id IN (${doomed})`),
    run(`DELETE FROM entry_tags WHERE entry_id IN (${doomed})`),
    run(`DELETE FROM entry_events WHERE entry_id IN (${doomed})`),
    run(`DELETE FROM entries WHERE ${where}`),
  ];
}

/** Tags no entry uses any more. */
export const orphanTags = (d1: D1Database) =>
  d1.prepare('DELETE FROM tags WHERE id NOT IN (SELECT tag_id FROM entry_tags)');

/** Nightly: purge entries soft-deleted before `cutoff` (ISO timestamp). */
export async function purgeDeleted(d1: D1Database, cutoff: string): Promise<number> {
  const count = await d1
    .prepare('SELECT count(*) AS n FROM entries WHERE deleted_at IS NOT NULL AND deleted_at < ?')
    .bind(cutoff)
    .first<{ n: number }>();
  if (!count?.n) return 0;
  await d1.batch([
    ...purgeStatements(d1, 'deleted_at IS NOT NULL AND deleted_at < ?', [cutoff]),
    orphanTags(d1),
  ]);
  return count.n;
}
