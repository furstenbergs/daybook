import { describe, expect, it } from 'vitest';
import type { EntryDto, Me, SearchDto, SpaceDto, TagDto } from '../../src/shared/api';
import { addDays } from '../../src/shared/date';
import { MARK_CLOSE, MARK_OPEN } from '../../src/shared/search';
import { as } from './helpers';

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
  const work = (spaces[0] as SpaceDto).id;
  const personal = (spaces[1] as SpaceDto).id;
  const add = async (body: string, extra: Record<string, unknown> = {}) => {
    const res = await call('/entries', {
      method: 'POST',
      body: JSON.stringify({ type: 'task', spaceId: work, body, day: me.today, ...extra }),
    });
    expect(res.status).toBe(201);
    return (await res.json()) as EntryDto;
  };
  const search = async (qs: string) => {
    const res = await call(`/search?${qs}`);
    return { status: res.status, body: (await res.json()) as SearchDto };
  };
  const bodies = async (qs: string) =>
    (await search(qs)).body.results.map((r) =>
      r.snippet.replaceAll(MARK_OPEN, '').replaceAll(MARK_CLOSE, ''),
    );
  return { call, me, work, personal, add, search, bodies };
}

describe('search (M4 acceptance)', () => {
  it('"rds" finds RDS, case-insensitively, with highlighted snippets', async () => {
    const u = await user('s-rds@example.com');
    await u.add('Move RDS snapshots to 14-day retention #aws');
    await u.add('Unrelated thing');
    const res = await u.search('q=rds');
    expect(res.status).toBe(200);
    expect(res.body.results).toHaveLength(1);
    expect(res.body.results[0]?.snippet).toContain(`${MARK_OPEN}RDS${MARK_CLOSE}`);
    // Prefix match on the last word.
    expect(await u.bodies('q=snap')).toHaveLength(1);
    expect(await u.bodies('q=rds%20snap')).toHaveLength(1);
    // Only the last word is a prefix (DECISIONS.md #7): "snap" alone is a whole word.
    expect(await u.bodies('q=snap%20rds')).toHaveLength(0);
  });

  it('"Muller" finds "Müller" and the other way round (diacritic folding)', async () => {
    const u = await user('s-umlaut@example.com');
    await u.add('Call Herr Müller about the Übergabe');
    await u.add('Lunch with Anna Muller');
    expect(await u.bodies('q=Muller')).toHaveLength(2);
    expect(await u.bodies('q=m%C3%BCller')).toHaveLength(2);
    expect(await u.bodies('q=ubergabe')).toEqual(['Call Herr Müller about the Übergabe']);
    expect(await u.bodies('q=CAF%C3%89')).toEqual([]);
  });

  it('"#aws" filters by tag, alone or with words', async () => {
    const u = await user('s-tag@example.com');
    await u.add('Move RDS snapshots #aws');
    await u.add('Rotate IAM keys #AWS #security');
    await u.add('Mentions aws but has no tag');
    expect((await u.bodies('q=%23aws')).sort()).toEqual([
      'Move RDS snapshots #aws',
      'Rotate IAM keys #AWS #security',
    ]);
    expect(await u.bodies('q=%23aws%20%23security')).toEqual(['Rotate IAM keys #AWS #security']);
    expect(await u.bodies('q=rotate%20%23aws')).toEqual(['Rotate IAM keys #AWS #security']);
    expect(await u.bodies('tags=aws,security')).toEqual(['Rotate IAM keys #AWS #security']);
    // The word "aws" also matches by text.
    expect(await u.bodies('q=aws')).toHaveLength(3);
  });
});

describe('search behaviour', () => {
  it('keeps the index in sync with edits and deletes', async () => {
    const u = await user('s-sync@example.com');
    const t = await u.add('Original wording');
    expect(await u.bodies('q=original')).toHaveLength(1);
    await u.call(`/entries/${t.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ body: 'Changed wording #new' }),
    });
    expect(await u.bodies('q=original')).toEqual([]);
    expect(await u.bodies('q=changed')).toEqual(['Changed wording #new']);
    expect(await u.bodies('q=%23new')).toEqual(['Changed wording #new']);
    const child = await u.add('Child note words', { type: 'note', parentId: t.id });
    expect(await u.bodies('q=child')).toHaveLength(1);
    await u.call(`/entries/${t.id}`, { method: 'DELETE' });
    expect(await u.bodies('q=changed')).toEqual([]);
    expect(await u.bodies('q=child')).toEqual([]);
    expect(child.id).toBeTruthy();
  });

  it('notes on tasks carry their parent for context', async () => {
    const u = await user('s-parent@example.com');
    const t = await u.add('Renew Vodacom cert');
    await u.add('CSR sent to security team', { type: 'note', parentId: t.id });
    const r = (await u.search('q=csr')).body.results[0];
    expect(r).toMatchObject({ type: 'note', parentBody: 'Renew Vodacom cert' });
  });

  it('groups by day: newest first; opens tasks on their planned day', async () => {
    const u = await user('s-order@example.com');
    const t0 = u.me.today;
    await u.add('cert one', { day: addDays(t0, -3), type: 'note' });
    await u.add('cert two', { plannedDay: addDays(t0, 2) });
    await u.add('cert three');
    const res = (await u.search('q=cert')).body.results;
    expect(res.map((r) => r.day)).toEqual([addDays(t0, 2), t0, addDays(t0, -3)]);
  });

  it('filters by space, type, status and date range', async () => {
    const u = await user('s-filter@example.com');
    const t = u.me.today;
    const a = await u.add('report alpha');
    await u.add('report beta', { spaceId: u.personal });
    await u.add('report gamma', { type: 'note' });
    await u.add('report delta', { type: 'log', time: '10:00', day: addDays(t, -5) });
    await u.call(`/entries/${a.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'done' }) });

    expect(await u.bodies(`q=report&spaces=${u.personal}`)).toEqual(['report beta']);
    expect(await u.bodies('q=report&type=note')).toEqual(['report gamma']);
    expect(await u.bodies('q=report&status=done')).toEqual(['report alpha']);
    expect(await u.bodies(`q=report&to=${addDays(t, -1)}`)).toEqual(['report delta']);
    expect((await u.bodies(`q=report&from=${t}`)).sort()).toEqual([
      'report alpha',
      'report beta',
      'report gamma',
    ]);
    // Filters alone (no words) work too.
    expect(await u.bodies('type=log')).toEqual(['report delta']);
  });

  it('never finds other users’ entries, deleted entries or nothing-at-all', async () => {
    const a = await user('s-a@example.com');
    const b = await user('s-b@example.com');
    await a.add('Secret plan #private');
    expect(await b.bodies('q=secret')).toEqual([]);
    expect(await b.bodies('q=%23private')).toEqual([]);
    expect(await b.bodies(`q=secret&spaces=${a.work}`)).toEqual([]);
    expect((await b.search('q=')).body.results).toEqual([]);
  });

  it('treats FTS syntax as plain text and validates filters', async () => {
    const u = await user('s-syntax@example.com');
    await u.add('Use NOT and OR in "quotes" (really)');
    expect(await u.bodies('q=NOT%20OR')).toHaveLength(1);
    expect((await u.search('q=%22%22%22%20*%20-')).status).toBe(200);
    expect((await u.search('q=NEAR(a%20b')).status).toBe(200);
    expect((await u.search('type=bogus')).status).toBe(400);
    expect((await u.search('from=yesterday')).status).toBe(400);
    expect((await u.search('spaces=not-an-id')).status).toBe(400);
  });
});

describe('tags', () => {
  it('lists tags in use, most used first, only from my spaces', async () => {
    const u = await user('t-list@example.com');
    const other = await user('t-other@example.com');
    await u.add('one #aws');
    await u.add('two #aws #billing');
    const gone = await u.add('three #deleted');
    await u.call(`/entries/${gone.id}`, { method: 'DELETE' });
    await other.add('mine #secret');
    const res = await u.call('/tags');
    expect((await res.json()) as TagDto[]).toEqual([
      { name: 'aws', count: 2 },
      { name: 'billing', count: 1 },
    ]);
  });
});
