import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { DayDto, EntryDetailDto, EntryDto, Me, SpaceDto } from '../../src/shared/api';
import { addDays } from '../../src/shared/date';
import { entryTags, spaceMembers, tags } from '../../src/worker/db/schema';
import { as, testDb } from './helpers';

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await call(path, init);
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
  };
  const post = <T>(path: string, body: unknown) =>
    json<T>(path, { method: 'POST', body: JSON.stringify(body) });
  const patch = <T>(path: string, body: unknown) =>
    json<T>(path, { method: 'PATCH', body: JSON.stringify(body) });
  const work = spaces[0] as SpaceDto;
  const personal = spaces[1] as SpaceDto;
  const add = async (body: string, extra: Record<string, unknown> = {}) => {
    const res = await post<EntryDto>('/entries', {
      type: 'task',
      spaceId: work.id,
      body,
      day: me.today,
      ...extra,
    });
    expect(res.status).toBe(201);
    return res.body;
  };
  const day = async (d = me.today, q = '') => (await json<DayDto>(`/days/${d}${q}`)).body;
  const detail = async (id: string) => (await json<EntryDetailDto>(`/entries/${id}`)).body;
  return { me, work, personal, json, post, patch, add, day, detail };
}

describe('entries', () => {
  it('creates tasks, notes and logs on the day page', async () => {
    const u = await user('day@example.com');
    const t = await u.add('Review billing PR #billing');
    await u.post('/entries', { type: 'note', spaceId: u.work.id, body: 'A note', day: u.me.today });
    await u.post('/entries', {
      type: 'log',
      spaceId: u.personal.id,
      body: 'Dinner',
      day: u.me.today,
      time: '19:00',
    });
    await u.post('/entries', {
      type: 'log',
      spaceId: u.work.id,
      body: 'Standup',
      day: u.me.today,
      time: '09:15',
    });

    expect(t).toMatchObject({ status: 'open', plannedDay: u.me.today, originDay: u.me.today });
    const d = await u.day();
    expect(d.tasks.map((x) => x.body)).toEqual(['Review billing PR #billing']);
    expect(d.notes.filter((n) => n.type === 'log').map((n) => n.time)).toEqual(['09:15', '19:00']);
    expect(d.counts[u.work.id]).toBe(3);
    expect(d.counts[u.personal.id]).toBe(1);

    const filtered = await u.day(u.me.today, `?spaces=${u.personal.id}`);
    expect(filtered.tasks).toHaveLength(0);
    expect(filtered.notes.map((n) => n.body)).toEqual(['Dinner']);
    expect(filtered.counts[u.work.id]).toBe(3);

    // Tags are linked to the entry, per space.
    const db = testDb();
    const linked = await db
      .select({ name: tags.name })
      .from(entryTags)
      .innerJoin(tags, eq(tags.id, entryTags.tagId))
      .where(eq(entryTags.entryId, t.id));
    expect(linked.map((l) => l.name)).toEqual(['billing']);
  });

  it('logs default to the current local time', async () => {
    const u = await user('logtime@example.com');
    const res = await u.post<EntryDto>('/entries', {
      type: 'log',
      spaceId: u.work.id,
      body: 'Now',
      day: u.me.today,
    });
    expect(res.body.time).toMatch(/^\d{2}:\d{2}$/);
  });

  it('accepts a client id and rejects a duplicate', async () => {
    const u = await user('clientid@example.com');
    const id = '01JF0000000000000000000000';
    expect((await u.add('A', { id })).id).toBe(id);
    const dup = await u.post('/entries', {
      type: 'task',
      spaceId: u.work.id,
      body: 'B',
      day: u.me.today,
      id,
    });
    expect(dup.status).toBe(409);
  });

  it('future-planned tasks only appear on their day', async () => {
    const u = await user('future@example.com');
    const fri = addDays(u.me.today, 3);
    const t = await u.add('Later', { plannedDay: fri });
    expect(t.originDay).toBe(u.me.today);
    expect((await u.day()).tasks).toHaveLength(0);
    expect((await u.day(fri)).tasks.map((x) => x.id)).toEqual([t.id]);
  });

  it('important tasks sort first', async () => {
    const u = await user('important@example.com');
    await u.add('A');
    await u.add('B', { important: true });
    await u.add('C');
    expect((await u.day()).tasks.map((x) => x.body)).toEqual(['B', 'A', 'C']);
  });

  it('ticking writes status events and completed_at; history is kept', async () => {
    const u = await user('tick@example.com');
    const t = await u.add('Tick me');
    let res = await u.patch<EntryDetailDto>(`/entries/${t.id}`, { status: 'doing' });
    expect(res.body.entry.doingSince).toBeTruthy();
    res = await u.patch<EntryDetailDto>(`/entries/${t.id}`, { status: 'done' });
    expect(res.body.entry.completedAt).toBeTruthy();
    res = await u.patch<EntryDetailDto>(`/entries/${t.id}`, {
      body: 'Tick me now',
      status: 'open',
    });
    expect(res.body.entry.completedAt).toBeNull();
    expect(res.body.events.map((e) => [e.kind, e.fromValue, e.toValue])).toEqual([
      ['created', null, u.me.today],
      ['status', 'open', 'doing'],
      ['status', 'doing', 'done'],
      ['edited', null, null],
      ['status', 'done', 'open'],
    ]);
  });

  it('rejects fields that do not fit the entry type', async () => {
    const u = await user('fields@example.com');
    const note = await u.post<EntryDto>('/entries', {
      type: 'note',
      spaceId: u.work.id,
      body: 'n',
      day: u.me.today,
    });
    expect((await u.patch(`/entries/${note.body.id}`, { status: 'done' })).status).toBe(400);
    expect((await u.patch(`/entries/${note.body.id}`, { plannedDay: u.me.today })).status).toBe(
      400,
    );
    expect((await u.patch(`/entries/${note.body.id}`, { time: '10:00' })).status).toBe(400);
    expect((await u.patch(`/entries/${note.body.id}`, { status: 'nope' })).status).toBe(400);
  });

  it('rescheduling moves the task and records it', async () => {
    const u = await user('resched@example.com');
    const t = await u.add('Move me');
    const tomorrow = addDays(u.me.today, 1);
    const res = await u.patch<EntryDetailDto>(`/entries/${t.id}`, { plannedDay: tomorrow });
    expect(res.body.events.at(-1)).toMatchObject({
      kind: 'rescheduled',
      fromValue: u.me.today,
      toValue: tomorrow,
    });
    expect((await u.day()).tasks).toHaveLength(0);
    expect((await u.day(tomorrow)).tasks).toHaveLength(1);
  });

  it('sub-tasks nest up to 3 levels and notes attach to tasks', async () => {
    const u = await user('nest@example.com');
    const a = await u.add('Level 1');
    const b = await u.add('Level 2', { parentId: a.id });
    const c = await u.add('Level 3', { parentId: b.id });
    const tooDeep = await u.post('/entries', {
      type: 'task',
      spaceId: u.work.id,
      body: 'Level 4',
      day: u.me.today,
      parentId: c.id,
    });
    expect(tooDeep.status).toBe(400);

    // Children ignore the given space and inherit the parent's.
    expect(b).toMatchObject({ spaceId: u.work.id, plannedDay: null, parentId: a.id });

    const note = await u.post<EntryDto>('/entries', {
      type: 'note',
      spaceId: u.personal.id,
      body: 'Note on task',
      day: '2020-01-01',
      parentId: a.id,
    });
    expect(note.body).toMatchObject({ spaceId: u.work.id, originDay: u.me.today });

    const d = await u.day();
    expect(d.tasks).toHaveLength(1);
    expect(d.notes).toHaveLength(0);
    const root = d.tasks[0] as EntryDto;
    expect(root.children.map((x) => x.body)).toEqual(['Level 2', 'Note on task']);
    expect(root.children[0]?.children.map((x) => x.body)).toEqual(['Level 3']);

    const det = await u.detail(a.id);
    expect(det.events.map((e) => e.kind)).toEqual(['created', 'note_added']);

    const logChild = await u.post('/entries', {
      type: 'log',
      spaceId: u.work.id,
      body: 'x',
      day: u.me.today,
      parentId: a.id,
    });
    expect(logChild.status).toBe(400);
    const noteUnderNote = await u.post('/entries', {
      type: 'note',
      spaceId: u.work.id,
      body: 'x',
      day: u.me.today,
      parentId: note.body.id,
    });
    expect(noteUnderNote.status).toBe(400);
  });

  it('lists done and dropped tasks after open ones, and back in place when reopened', async () => {
    const u = await user('sink@example.com');
    const a = await u.add('A');
    const b = await u.add('B');
    await u.add('C');
    const order = async () => (await u.day()).tasks.map((x) => x.body);

    await u.patch(`/entries/${a.id}`, { status: 'done' });
    await u.patch(`/entries/${b.id}`, { status: 'dropped' });
    expect(await order()).toEqual(['C', 'A', 'B']);
    await u.patch(`/entries/${a.id}`, { status: 'open' });
    expect(await order()).toEqual(['A', 'C', 'B']);
  });

  it('reorders, nests and outdents with move', async () => {
    const u = await user('move@example.com');
    const a = await u.add('A');
    const b = await u.add('B');
    const c = await u.add('C');
    const order = async () => (await u.day()).tasks.map((x) => x.body);

    await u.post(`/entries/${c.id}/move`, { parentId: null, beforeId: a.id });
    expect(await order()).toEqual(['C', 'A', 'B']);
    await u.post(`/entries/${c.id}/move`, { parentId: null, afterId: a.id });
    expect(await order()).toEqual(['A', 'C', 'B']);

    // Nest B under A (Tab), then outdent again (Shift+Tab).
    let res = await u.post<EntryDetailDto>(`/entries/${b.id}/move`, { parentId: a.id });
    expect(res.body.entry).toMatchObject({ parentId: a.id, plannedDay: null });
    expect(await order()).toEqual(['A', 'C']);
    res = await u.post<EntryDetailDto>(`/entries/${b.id}/move`, { parentId: null, afterId: a.id });
    expect(res.body.entry).toMatchObject({ parentId: null, plannedDay: u.me.today });
    expect(await order()).toEqual(['A', 'B', 'C']);

    // No cycles, no exceeding depth.
    await u.post(`/entries/${b.id}/move`, { parentId: a.id });
    expect((await u.post(`/entries/${a.id}/move`, { parentId: b.id })).status).toBe(400);
    await u.post(`/entries/${c.id}/move`, { parentId: b.id });
    const d = await u.add('D');
    const e = await u.add('E', { parentId: d.id });
    expect(e.parentId).toBe(d.id);
    // D has height 2; under C (depth 3) would be level 5.
    expect((await u.post(`/entries/${d.id}/move`, { parentId: c.id })).status).toBe(400);
  });

  it('moving a task to another space takes its children and tags along', async () => {
    const u = await user('space@example.com');
    const a = await u.add('Parent #alpha');
    const b = await u.add('Child #beta', { parentId: a.id });
    await u.patch(`/entries/${a.id}`, { spaceId: u.personal.id });
    const det = await u.detail(a.id);
    expect(det.entry.spaceId).toBe(u.personal.id);
    expect(det.entry.children[0]).toMatchObject({ id: b.id, spaceId: u.personal.id });
    const db = testDb();
    const rows = await db
      .select({ space: tags.spaceId, name: tags.name })
      .from(entryTags)
      .innerJoin(tags, eq(tags.id, entryTags.tagId))
      .where(eq(entryTags.entryId, b.id));
    expect(rows).toEqual([{ space: u.personal.id, name: 'beta' }]);
    expect((await u.patch(`/entries/${b.id}`, { spaceId: u.work.id })).status).toBe(400);
  });

  it('soft-deletes an entry with its children', async () => {
    const u = await user('delete@example.com');
    const a = await u.add('A');
    const b = await u.add('B', { parentId: a.id });
    expect((await u.json(`/entries/${a.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await u.day()).tasks).toHaveLength(0);
    expect((await u.json(`/entries/${b.id}`)).status).toBe(404);
  });

  it('validates the day parameter', async () => {
    const u = await user('badday@example.com');
    expect((await u.json('/days/2026-13-40')).status).toBe(400);
    expect((await u.json('/days/today')).status).toBe(400);
  });
});

describe('entry permissions', () => {
  it("other users cannot read, write, move under or add to someone's entries", async () => {
    const alice = await user('alice-e@example.com');
    const bob = await user('bob-e@example.com');
    const t = await alice.add('Secret #private');

    expect((await bob.json(`/entries/${t.id}`)).status).toBe(404);
    expect((await bob.patch(`/entries/${t.id}`, { body: 'hacked' })).status).toBe(404);
    expect((await bob.json(`/entries/${t.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await bob.post(`/entries/${t.id}/move`, { parentId: null })).status).toBe(404);

    // Bob cannot write into Alice's space, nor under her task.
    const intoSpace = await bob.post('/entries', {
      type: 'task',
      spaceId: alice.work.id,
      body: 'x',
      day: bob.me.today,
    });
    expect(intoSpace.status).toBe(404);
    const underTask = await bob.post('/entries', {
      type: 'note',
      spaceId: bob.work.id,
      body: 'x',
      day: bob.me.today,
      parentId: t.id,
    });
    expect(underTask.status).toBe(404);

    // Bob cannot move his task under Alice's, or his entry into her space.
    const mine = await bob.add('Mine');
    expect((await bob.post(`/entries/${mine.id}/move`, { parentId: t.id })).status).toBe(404);
    expect((await bob.patch(`/entries/${mine.id}`, { spaceId: alice.work.id })).status).toBe(404);

    // Bob's day never shows Alice's entries, even when filtering by her space.
    const d = await bob.day(bob.me.today, `?spaces=${alice.work.id}`);
    expect(d.tasks).toHaveLength(0);
    expect(d.counts[alice.work.id]).toBeUndefined();

    expect((await alice.detail(t.id)).entry.body).toBe('Secret #private');
  });

  it('viewers can read but not write a shared space', async () => {
    const alice = await user('alice-v@example.com');
    const bob = await user('bob-v@example.com');
    const t = await alice.add('Shared');
    await testDb().insert(spaceMembers).values({
      spaceId: alice.work.id,
      userId: bob.me.id,
      role: 'viewer',
      addedAt: new Date().toISOString(),
    });

    expect((await bob.detail(t.id)).role).toBe('viewer');
    expect((await bob.day(alice.me.today)).tasks.map((x) => x.id)).toContain(t.id);
    expect((await bob.patch(`/entries/${t.id}`, { status: 'done' })).status).toBe(403);
    expect((await bob.json(`/entries/${t.id}`, { method: 'DELETE' })).status).toBe(403);
    const add = await bob.post('/entries', {
      type: 'note',
      spaceId: alice.work.id,
      body: 'x',
      day: bob.me.today,
      parentId: t.id,
    });
    expect(add.status).toBe(403);
  });
});
