import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { EntryDto, Me, SpaceDto } from '../../src/shared/api';
import { addDays } from '../../src/shared/date';
import { as } from './helpers';

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
  const post = async (body: Record<string, unknown>) =>
    (await (
      await call('/entries', {
        method: 'POST',
        body: JSON.stringify({ type: 'task', spaceId: spaces[0]?.id, day: me.today, ...body }),
      })
    ).json()) as EntryDto;
  return { call, me, spaces, post };
}

describe('export', () => {
  it('JSON has everything I can see, nothing deleted, nothing of others', async () => {
    const u = await user('ex-json@example.com');
    const other = await user('ex-other@example.com');
    const t = await u.post({ body: 'Renew cert #vodacom' });
    await u.post({ type: 'note', parentId: t.id, body: 'CSR sent' });
    const gone = await u.post({ body: 'Deleted one' });
    await u.call(`/entries/${gone.id}`, { method: 'DELETE' });
    await other.post({ body: 'Not mine' });

    const res = await u.call('/export?format=json');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(
      /attachment; filename="daybook-.*\.json"/,
    );
    const data = (await res.json()) as {
      format: string;
      entries: { body: string; tags: string[]; parentId: string | null }[];
      events: { kind: string }[];
      spaces: { name: string }[];
    };
    expect(data.format).toBe('daybook-export');
    expect(data.spaces.map((s) => s.name)).toEqual(['Work', 'Personal']);
    expect(data.entries.map((e) => e.body)).toEqual(['Renew cert #vodacom', 'CSR sent']);
    expect(data.entries[0]?.tags).toEqual(['vodacom']);
    expect(data.entries[1]?.parentId).toBe(t.id);
    expect(data.events.map((e) => e.kind)).toContain('note_added');
  });

  it('Markdown zip: one readable file per day', async () => {
    const u = await user('ex-md@example.com');
    const yesterday = addDays(u.me.today, -1);
    const t = await u.post({ body: 'Renew Vodacom TLS certificate #vodacom', important: true });
    await u.post({ parentId: t.id, body: 'Generate CSR' });
    await u.post({ type: 'note', parentId: t.id, body: 'Needs to be live\nby 15 Dec' });
    const done = await u.post({ body: 'Review billing PR' });
    await u.call(`/entries/${done.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done' }),
    });
    await u.post({
      type: 'log',
      spaceId: u.spaces[1]?.id,
      body: 'Dinner with the neighbours',
      time: '19:00',
    });
    await u.post({ type: 'note', body: 'Yesterday note', day: yesterday });

    const res = await u.call('/export?format=md');
    expect(res.headers.get('content-type')).toBe('application/zip');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const names = Object.keys(files).sort();
    const y = u.me.today.slice(0, 4);
    expect(names).toEqual(
      [`daybook/${yesterday.slice(0, 4)}/${yesterday}.md`, `daybook/${y}/${u.me.today}.md`].sort(),
    );
    const today = strFromU8(files[`daybook/${y}/${u.me.today}.md`] as Uint8Array);
    expect(today).toMatch(/^# \w+day,? \d+ \w+ \d{4}\n/);
    expect(today).toContain('## Tasks');
    expect(today).toContain('- [ ] **!** Renew Vodacom TLS certificate #vodacom _(Work)_');
    expect(today).toContain('  - [ ] Generate CSR');
    expect(today).toMatch(/ {2}- Note \(.+\): Needs to be live\n {4}by 15 Dec/);
    expect(today).toContain('- [x] Review billing PR _(Work)_');
    expect(today).toContain('## Notes and log');
    expect(today).toContain('- 19:00 Dinner with the neighbours _(Personal)_');
  });

  it('rejects unknown formats', async () => {
    const u = await user('ex-bad@example.com');
    expect((await u.call('/export?format=pdf')).status).toBe(400);
  });
});
