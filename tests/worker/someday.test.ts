import { eq } from 'drizzle-orm';
import { strFromU8, unzipSync } from 'fflate';
import { ulid } from 'ulidx';
import { describe, expect, it } from 'vitest';
import type {
  DayDto,
  EntryDetailDto,
  EntryDto,
  Me,
  SearchDto,
  SomedayDto,
  SpaceDto,
} from '../../src/shared/api';
import { addDays } from '../../src/shared/date';
import { entries, entryEvents, users } from '../../src/worker/db/schema';
import { rolloverUser } from '../../src/worker/repo/rollover';
import { as, testDb } from './helpers';

// Someday (DECISIONS.md, 2026-12-11): top-level tasks with no planned day.

const db = testDb();

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
  const space = (spaces[0] as SpaceDto).id;
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await call(path, init);
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
  };
  const add = async (body: string, extra: Record<string, unknown> = {}) => {
    const res = await json<EntryDto>('/entries', {
      method: 'POST',
      body: JSON.stringify({ type: 'task', spaceId: space, body, day: me.today, ...extra }),
    });
    expect(res.status).toBe(201);
    return res.body;
  };
  const patch = (id: string, body: unknown) =>
    json<EntryDetailDto>(`/entries/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
  const someday = async () => (await json<SomedayDto>('/someday')).body.tasks;
  const day = async (d = me.today) => (await json<DayDto>(`/days/${d}`)).body;
  return { call, json, me, space, add, patch, someday, day };
}

/** A top-level task inserted directly, as if written on an earlier day. */
async function insertTask(
  userId: string,
  spaceId: string,
  o: { planned: string | null; origin: string; parentId?: string },
) {
  const id = ulid();
  const now = new Date().toISOString();
  await db.insert(entries).values({
    id,
    spaceId,
    authorId: userId,
    parentId: o.parentId ?? null,
    type: 'task',
    body: `task ${id}`,
    status: 'open',
    originDay: o.origin,
    plannedDay: o.planned,
    position: 'a0',
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

describe('someday', () => {
  it('creates a task without a day: listed in Someday, not on any day page', async () => {
    const u = await user('sd-create@example.com');
    const t = await u.add('Sort the photo archive', { someday: true });
    expect(t).toMatchObject({ plannedDay: null, originDay: u.me.today });

    const list = await u.someday();
    expect(list.map((x) => [x.id, x.plannedDay, x.somedaySince])).toEqual([
      [t.id, null, u.me.today],
    ]);
    const d = await u.day();
    expect([...d.carried, ...d.tasks, ...d.departed]).toEqual([]);

    const det = (await u.json<EntryDetailDto>(`/entries/${t.id}`)).body;
    expect(det.events.map((e) => [e.kind, e.toValue])).toEqual([['created', null]]);

    // `someday` only applies to top-level tasks.
    const note = await u.add('Just a note', { type: 'note', someday: true });
    expect(note.originDay).toBe(u.me.today);
    const sub = await u.add('Scan 2019', { parentId: t.id, someday: true });
    expect(sub.plannedDay).toBeNull();
    expect((await u.someday()).map((x) => x.children.map((c) => c.id))).toEqual([[sub.id]]);
  });

  it('moves a task to Someday and back, with history; past pages say where it went', async () => {
    const u = await user('sd-move@example.com');
    const yesterday = addDays(u.me.today, -1);
    const me = (await db.select().from(users).where(eq(users.email, 'sd-move@example.com')))[0];
    const t = await insertTask(me?.id ?? '', u.space, { planned: yesterday, origin: yesterday });

    const res = await u.patch(t, { plannedDay: null });
    expect(res.status).toBe(200);
    expect(res.body.entry).toMatchObject({ plannedDay: null, somedaySince: u.me.today });
    expect(res.body.events.map((e) => [e.kind, e.fromValue, e.toValue])).toEqual([
      ['rescheduled', yesterday, null],
    ]);
    expect((await u.someday()).map((x) => x.id)).toEqual([t]);

    // Yesterday's page: the task moved on, to Someday.
    const y = await u.day(yesterday);
    expect(y.departed.map((x) => [x.id, x.departed])).toEqual([
      [t, { kind: 'rescheduled', to: null }],
    ]);
    expect(y.tasks).toEqual([]);

    const back = await u.patch(t, { plannedDay: u.me.today });
    expect(back.body.entry).toMatchObject({ plannedDay: u.me.today, somedaySince: null });
    expect((await u.day()).tasks.map((x) => x.id)).toEqual([t]);
    expect(await u.someday()).toEqual([]);
  });

  it('a task written on a past page straight into Someday shows "planned for Someday" there', async () => {
    const u = await user('sd-past@example.com');
    const earlier = addDays(u.me.today, -3);
    const t = await u.add('Idea from Monday', { day: earlier, someday: true });
    expect(t).toMatchObject({ plannedDay: null, originDay: earlier });
    const d = await u.day(earlier);
    expect(d.departed.map((x) => x.departed)).toEqual([{ kind: 'planned', to: null }]);
    // Not carried: it has no day.
    expect((await u.someday()).map((x) => x.id)).toEqual([t.id]);
  });

  it('somedaySince is the day it last went there', async () => {
    const u = await user('sd-since@example.com');
    const me = (await db.select().from(users).where(eq(users.email, 'sd-since@example.com')))[0];
    const uid = me?.id ?? '';
    // No event at all (e.g. outdented): falls back to the day it was written.
    const t = await insertTask(uid, u.space, { planned: null, origin: '2026-10-01' });
    expect((await u.someday())[0]?.somedaySince).toBe('2026-10-01');

    const move = (day: string, at: string, to: string | null) =>
      db.insert(entryEvents).values({
        id: ulid(),
        entryId: t,
        actorId: uid,
        kind: 'rescheduled',
        fromValue: to ? null : '2026-10-01',
        toValue: to,
        day,
        at,
      });
    await move('2026-10-05', '2026-10-05T09:00:00Z', null);
    await move('2026-11-02', '2026-11-02T09:00:00Z', '2026-11-03');
    await move('2026-11-20', '2026-11-20T09:00:00Z', null);
    expect((await u.someday())[0]?.somedaySince).toBe('2026-11-20');
  });

  it('rollover leaves Someday tasks alone', async () => {
    const u = await user('sd-roll@example.com');
    const me = (await db.select().from(users).where(eq(users.email, 'sd-roll@example.com')))[0];
    if (!me) throw new Error('no user');
    const t = await insertTask(me.id, u.space, { planned: null, origin: '2026-12-01' });
    const n = await rolloverUser(
      db,
      { ...me, lastRolloverDay: null },
      new Date('2026-12-09T08:00:00Z'),
    );
    expect(n).toBe(0);
    const row = await db.select().from(entries).where(eq(entries.id, t)).get();
    expect(row?.plannedDay).toBeNull();
  });

  it('finishing a Someday task puts it on today, done', async () => {
    const u = await user('sd-done@example.com');
    const t = await u.add('Fix the shed door', { someday: true });
    const res = await u.patch(t.id, { status: 'done', onDay: u.me.today });
    expect(res.body.entry).toMatchObject({ status: 'done', plannedDay: u.me.today });
    expect(res.body.events.map((e) => [e.kind, e.fromValue, e.toValue])).toEqual([
      ['created', null, null],
      ['status', 'open', 'done'],
      ['rescheduled', null, u.me.today],
    ]);
    expect(await u.someday()).toEqual([]);
    expect((await u.day()).tasks.map((x) => [x.id, x.status])).toEqual([[t.id, 'done']]);

    const dropped = await u.add('Learn the banjo', { someday: true });
    await u.patch(dropped.id, { status: 'dropped' });
    expect(await u.someday()).toEqual([]);
  });

  it('reorders within Someday; an outdented sub-task stays in Someday', async () => {
    const u = await user('sd-order@example.com');
    const a = await u.add('A', { someday: true });
    const b = await u.add('B', { someday: true });
    const c = await u.add('C', { someday: true });
    // A task on today does not count as a Someday sibling.
    await u.add('Today task');
    expect((await u.someday()).map((x) => x.body)).toEqual(['A', 'B', 'C']);

    await u.json(`/entries/${c.id}/move`, {
      method: 'POST',
      body: JSON.stringify({ parentId: null, beforeId: a.id }),
    });
    expect((await u.someday()).map((x) => x.body)).toEqual(['C', 'A', 'B']);

    const sub = await u.add('B.1', { parentId: b.id });
    const out = await u.json<EntryDetailDto>(`/entries/${sub.id}/move`, {
      method: 'POST',
      body: JSON.stringify({ parentId: null }),
    });
    expect(out.body.entry).toMatchObject({ parentId: null, plannedDay: null });
    expect((await u.someday()).map((x) => x.body)).toEqual(['C', 'A', 'B', 'B.1']);
    expect((await u.day()).tasks.map((x) => x.body)).toEqual(['Today task']);
  });

  it('only lists my own spaces; others cannot move my tasks to Someday', async () => {
    const u = await user('sd-mine@example.com');
    const other = await user('sd-other@example.com');
    const mine = await u.add('Mine', { someday: true });
    await other.add('Theirs', { someday: true });
    expect((await u.someday()).map((x) => x.body)).toEqual(['Mine']);

    const today = await u.add('On today');
    expect((await other.patch(today.id, { plannedDay: null })).status).toBe(404);
    expect((await other.patch(mine.id, { plannedDay: u.me.today })).status).toBe(404);
    expect((await u.someday()).map((x) => x.body)).toEqual(['Mine']);
  });

  it('search opens Someday tasks on the Someday list (day null)', async () => {
    const u = await user('sd-search@example.com');
    await u.add('quartz someday', { someday: true });
    await u.add('quartz today');
    const res = (await u.json<SearchDto>('/search?q=quartz')).body.results;
    expect(res.map((r) => r.day)).toEqual([u.me.today, null]);
  });

  it('Markdown export puts Someday tasks in someday.md', async () => {
    const u = await user('sd-export@example.com');
    await u.add('Paint the fence', { someday: true });
    const res = await u.call('/export?format=md');
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(Object.keys(files)).toEqual(['daybook/someday.md']);
    const md = strFromU8(files['daybook/someday.md'] as Uint8Array);
    expect(md).toBe('# Someday\n\n- [ ] Paint the fence _(Work)_\n');
  });
});
