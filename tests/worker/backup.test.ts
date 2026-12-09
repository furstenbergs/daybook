import { env } from 'cloudflare:test';
import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { EntryDto, Me, SearchDto, SpaceDto } from '../../src/shared/api';
import { BACKUP_TABLES, buildDump, runBackup } from '../../src/worker/backup';
import { runCron } from '../../src/worker/cron';
import { purgeDeleted } from '../../src/worker/repo/purge';
import { as, testDb } from './helpers';

async function seed(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const [space] = (await (await call('/spaces')).json()) as SpaceDto[];
  const post = async (body: Record<string, unknown>) =>
    (await (
      await call('/entries', {
        method: 'POST',
        body: JSON.stringify({ type: 'task', spaceId: space?.id, day: me.today, ...body }),
      })
    ).json()) as EntryDto;
  return { call, me, post };
}

const counts = async () => {
  const out: Record<string, number> = {};
  for (const t of BACKUP_TABLES) {
    const r = await env.DB.prepare(`SELECT count(*) AS n FROM ${t}`).first<{ n: number }>();
    out[t] = r?.n ?? 0;
  }
  return out;
};

describe('backup', () => {
  it('dumps every table as replayable SQL and restores into an empty database', async () => {
    const u = await seed('bk@example.com');
    const t = await u.post({ body: "Renew Müller's cert #vodacom" });
    await u.post({ type: 'note', parentId: t.id, body: "Line one\nLine 'two'\r\nend" });
    await u.post({ body: 'Follow me', plannedDay: u.me.today });
    await u.call(`/entries/${t.id}/follow-up`, {
      method: 'POST',
      body: JSON.stringify({ plannedDay: u.me.today }),
    });
    const before = await counts();
    const dump = await buildDump(env.DB);
    expect(dump.split('\n').filter((l) => l.startsWith('INSERT INTO entries ')).length).toBe(
      before.entries,
    );

    // Wipe everything (children first), then replay the dump line by line.
    for (const table of [...BACKUP_TABLES].reverse()) await env.DB.exec(`DELETE FROM ${table}`);
    await env.DB.exec('DELETE FROM entries_fts');
    const statements = dump.split('\n').filter((l) => l && !l.startsWith('--'));
    await env.DB.batch(statements.map((s) => env.DB.prepare(s)));

    expect(await counts()).toEqual(before);
    const res = await u.call('/search?q=muller');
    expect(((await res.json()) as SearchDto).results.length).toBeGreaterThan(0);
    const note = await env.DB.prepare("SELECT body FROM entries WHERE type = 'note'").first<{
      body: string;
    }>();
    expect(note?.body).toBe("Line one\nLine 'two'\r\nend");
  });

  it('writes a gzipped dump to R2, and is a no-op without the binding', async () => {
    await seed('bk-r2@example.com');
    const now = new Date('2026-12-10T02:00:00Z');
    const res = await runBackup(env.DB, env.BACKUPS, now);
    expect(res).toMatchObject({ key: 'daybook-2026-12-10.sql.gz' });
    const obj = await env.BACKUPS.get('daybook-2026-12-10.sql.gz');
    expect(obj).not.toBeNull();
    const text = await new Response(
      (obj as R2ObjectBody).body.pipeThrough(new DecompressionStream('gzip')),
    ).text();
    expect(text).toContain('INSERT INTO users');
    expect(await runBackup(env.DB, undefined, now)).toEqual({ skipped: 'no R2 binding' });
  });
});

describe('purge and nightly cron', () => {
  it('hard-deletes entries soft-deleted more than 30 days ago, with their traces', async () => {
    const u = await seed('pg@example.com');
    const old = await u.post({ body: 'Old #stale' });
    await u.post({ type: 'note', parentId: old.id, body: 'old child' });
    const follow = (await (
      await u.call(`/entries/${old.id}/follow-up`, {
        method: 'POST',
        body: JSON.stringify({ plannedDay: u.me.today, body: 'Check later' }),
      })
    ).json()) as EntryDto;
    const recent = await u.post({ body: 'Recent' });
    await u.call(`/entries/${old.id}`, { method: 'DELETE' });
    await u.call(`/entries/${recent.id}`, { method: 'DELETE' });
    // Age the first deletion.
    await testDb().run(
      sql`UPDATE entries SET deleted_at = '2026-01-01T00:00:00Z' WHERE deleted_at IS NOT NULL AND id != ${recent.id}`,
    );

    const n = await purgeDeleted(env.DB, '2026-06-01T00:00:00Z');
    expect(n).toBe(2);
    const ids = await env.DB.prepare('SELECT id, follows_up_id FROM entries WHERE author_id = ?')
      .bind(u.me.id)
      .all<{
        id: string;
        follows_up_id: string | null;
      }>();
    expect(ids.results.map((r) => r.id).sort()).toEqual([follow.id, recent.id].sort());
    expect(ids.results.find((r) => r.id === follow.id)?.follows_up_id).toBeNull();
    const orphans = await env.DB.prepare(
      'SELECT count(*) AS n FROM entry_events WHERE entry_id NOT IN (SELECT id FROM entries)',
    ).first<{ n: number }>();
    expect(orphans?.n).toBe(0);
    const tag = await env.DB.prepare("SELECT count(*) AS n FROM tags WHERE name = 'stale'").first<{
      n: number;
    }>();
    expect(tag?.n).toBe(0);
  });

  it('runs backup + purge only in the 02:00 UTC run', async () => {
    await seed('cron-m5@example.com');
    const at1 = await runCron(env, new Date('2026-12-11T01:00:00Z'));
    expect(at1.backup).toBeUndefined();
    const at2 = await runCron(env, new Date('2026-12-11T02:00:00Z'));
    expect(at2.backup).toMatchObject({ key: 'daybook-2026-12-11.sql.gz' });
    expect(at2.purged).toBe(0);
  });
});
