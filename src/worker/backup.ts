// Nightly D1 backup to R2 (SPEC §4 Ops, DECISIONS.md #2).
//
// Format: a gzipped SQL dump, restorable with
//   wrangler d1 execute <db> --remote --file daybook-YYYY-MM-DD.sql
// into a database that has had the migrations applied (see README).
// One statement per line; newlines inside text are written as char(10), so
// the file is easy to read, diff and replay. The FTS index is not dumped; the
// last statements rebuild it. Retention (30 days) is an R2 lifecycle rule.

/** Parents before children, so foreign keys hold while replaying. */
export const BACKUP_TABLES = [
  'users',
  'spaces',
  'space_members',
  'entries',
  'entry_events',
  'tags',
  'entry_tags',
  'entries_fts_map',
  'day_snapshots',
  'integrations',
  'leave_periods',
] as const;

function literal(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (typeof v === 'boolean') return v ? '1' : '0';
  const s = String(v);
  return (
    s
      .split(/(\r\n|\n|\r)/)
      .map((part) =>
        part === '\r\n'
          ? 'char(13, 10)'
          : part === '\n'
            ? 'char(10)'
            : part === '\r'
              ? 'char(13)'
              : `'${part.replaceAll("'", "''")}'`,
      )
      .filter((p) => p !== "''")
      .join(' || ') || "''"
  );
}

export async function buildDump(d1: D1Database, now = new Date()): Promise<string> {
  const out = [`-- Daybook backup ${now.toISOString()}`, 'PRAGMA defer_foreign_keys = true;'];
  for (const table of BACKUP_TABLES) {
    // Entries: parents first (a child is always created after its parent).
    const order = table === 'entries' ? ' ORDER BY created_at, id' : '';
    const { results } = await d1.prepare(`SELECT * FROM ${table}${order}`).all();
    for (const row of results) {
      const cols = Object.keys(row);
      out.push(
        `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((c) => literal(row[c])).join(', ')});`,
      );
    }
  }
  out.push(
    'DELETE FROM entries_fts;',
    `INSERT INTO entries_fts (rowid, body, tags) SELECT m.rowid, e.body, coalesce((SELECT group_concat(t.name, ' ') FROM entry_tags et JOIN tags t ON t.id = et.tag_id WHERE et.entry_id = e.id), '') FROM entries_fts_map m JOIN entries e ON e.id = m.entry_id WHERE e.deleted_at IS NULL;`,
  );
  return `${out.join('\n')}\n`;
}

export async function gzip(text: string): Promise<ArrayBuffer> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export type BackupResult = { key: string; bytes: number } | { skipped: string };

export async function runBackup(
  d1: D1Database,
  bucket: R2Bucket | undefined,
  now = new Date(),
): Promise<BackupResult> {
  if (!bucket) {
    console.log('backup: no R2 binding (BACKUPS), skipping');
    return { skipped: 'no R2 binding' };
  }
  const key = `daybook-${now.toISOString().slice(0, 10)}.sql.gz`;
  const body = await gzip(await buildDump(d1, now));
  await bucket.put(key, body, {
    httpMetadata: { contentType: 'application/sql', contentEncoding: 'gzip' },
  });
  return { key, bytes: body.byteLength };
}
