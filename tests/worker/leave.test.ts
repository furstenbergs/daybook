import { eq } from 'drizzle-orm';
import { ulid } from 'ulidx';
import { describe, expect, it } from 'vitest';
import type { EntryDetailDto, LeaveDto, Me, SpaceDto } from '../../src/shared/api';
import { addDays, isoWeekday } from '../../src/shared/date';
import { entries, entryEvents, users } from '../../src/worker/db/schema';
import { rolloverUser } from '../../src/worker/repo/rollover';
import { as, testDb } from './helpers';

// Work days and leave (DECISIONS.md 2026-12-14): work spaces rest on days off.

const db = testDb();

async function makeUser(email: string) {
  const call = as(email);
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await call(path, init);
    return { status: res.status, body: (res.status === 204 ? null : await res.json()) as T };
  };
  const me = (await json<Me>('/me')).body;
  const spaces = (await json<SpaceDto[]>('/spaces')).body;
  const work = (spaces[0] as SpaceDto).id;
  const personal = (spaces[1] as SpaceDto).id;
  await json(`/spaces/${work}`, { method: 'PATCH', body: JSON.stringify({ work: true }) });
  await db.update(users).set({ lastRolloverDay: null }).where(eq(users.id, me.id));
  return { call, json, id: me.id, today: me.today, work, personal };
}

const loadUser = async (id: string) => {
  const u = await db.select().from(users).where(eq(users.id, id)).get();
  if (!u) throw new Error('no user');
  return u;
};

async function insertTask(userId: string, spaceId: string, planned: string) {
  const id = ulid();
  const now = new Date().toISOString();
  await db.insert(entries).values({
    id,
    spaceId,
    authorId: userId,
    type: 'task',
    body: `task ${id}`,
    status: 'open',
    originDay: planned,
    plannedDay: planned,
    position: 'a0',
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

const plannedOf = async (id: string) =>
  (await db.select().from(entries).where(eq(entries.id, id)).get())?.plannedDay;

const carriedEvents = (id: string) =>
  db
    .select({ from: entryEvents.fromValue, to: entryEvents.toValue })
    .from(entryEvents)
    .where(eq(entryEvents.entryId, id))
    .then((rows) => rows.filter((r) => r.from !== null));

/** 08:00 UTC on `day` (09:00 in Zurich in winter): safely inside that local day. */
const morning = (day: string) => new Date(`${day}T08:00:00Z`);

async function rollThrough(userId: string, from: string, to: string) {
  for (let d = from; d <= to; d = addDays(d, 1)) {
    await rolloverUser(db, await loadUser(userId), morning(d));
  }
}

describe('weekends', () => {
  it('Friday work tasks wait for Monday; personal tasks carry every day', async () => {
    const u = await makeUser('lv-weekend@example.com');
    const work = await insertTask(u.id, u.work, '2026-12-18'); // Friday
    const personal = await insertTask(u.id, u.personal, '2026-12-18');

    await rollThrough(u.id, '2026-12-19', '2026-12-20'); // Sat, Sun
    expect(await plannedOf(work)).toBe('2026-12-18');
    expect(await plannedOf(personal)).toBe('2026-12-20');

    await rolloverUser(db, await loadUser(u.id), morning('2026-12-21')); // Mon
    expect(await plannedOf(work)).toBe('2026-12-21');
    expect(await carriedEvents(work)).toEqual([{ from: '2026-12-18', to: '2026-12-21' }]);
    expect(await carriedEvents(personal)).toHaveLength(3);
  });

  it('a work task planned for Saturday on purpose also waits for Monday', async () => {
    const u = await makeUser('lv-sat@example.com');
    const t = await insertTask(u.id, u.work, '2026-12-19');
    await rollThrough(u.id, '2026-12-20', '2026-12-21');
    expect(await carriedEvents(t)).toEqual([{ from: '2026-12-19', to: '2026-12-21' }]);
  });

  it('follows the chosen work days', async () => {
    const u = await makeUser('lv-days@example.com');
    const r = await u.json<Me>('/me', {
      method: 'PATCH',
      body: JSON.stringify({ workDays: [4, 1, 2, 3, 3] }),
    });
    expect(r.body.workDays).toEqual([1, 2, 3, 4]);
    const t = await insertTask(u.id, u.work, '2026-12-17'); // Thursday
    await rollThrough(u.id, '2026-12-18', '2026-12-20'); // Fri, Sat, Sun off
    expect(await plannedOf(t)).toBe('2026-12-17');
    await rolloverUser(db, await loadUser(u.id), morning('2026-12-21'));
    expect(await plannedOf(t)).toBe('2026-12-21');
  });

  it('spaces are not work spaces until marked', async () => {
    const u = await makeUser('lv-unmarked@example.com');
    await u.json(`/spaces/${u.work}`, { method: 'PATCH', body: JSON.stringify({ work: false }) });
    const t = await insertTask(u.id, u.work, '2026-12-18');
    await rolloverUser(db, await loadUser(u.id), morning('2026-12-19'));
    expect(await plannedOf(t)).toBe('2026-12-19');
  });
});

describe('leave', () => {
  it('work tasks wait through the leave and come back on the first work day', async () => {
    const u = await makeUser('lv-leave@example.com');
    const created = await u.json<LeaveDto>('/leave', {
      method: 'POST',
      body: JSON.stringify({ startDay: '2026-12-16', endDay: '2027-01-03' }),
    });
    expect(created.status).toBe(201);
    const work = await insertTask(u.id, u.work, '2026-12-15');
    const personal = await insertTask(u.id, u.personal, '2026-12-15');

    await rollThrough(u.id, '2026-12-16', '2027-01-03');
    expect(await plannedOf(work)).toBe('2026-12-15');
    expect(await plannedOf(personal)).toBe('2027-01-03');

    await rolloverUser(db, await loadUser(u.id), morning('2027-01-04'));
    expect(await carriedEvents(work)).toEqual([{ from: '2026-12-15', to: '2027-01-04' }]);
  });

  it('carry-on-save keeps a work task on its day while on leave', async () => {
    const u = await makeUser('lv-save@example.com');
    await u.json('/leave', {
      method: 'POST',
      body: JSON.stringify({ startDay: u.today, endDay: u.today }),
    });
    const yesterday = addDays(u.today, -1);
    const create = (spaceId: string) =>
      u.json<EntryDetailDto['entry']>('/entries', {
        method: 'POST',
        body: JSON.stringify({ type: 'task', spaceId, body: 'late', day: yesterday }),
      });
    expect((await create(u.work)).body.plannedDay).toBe(yesterday);
    expect((await create(u.personal)).body.plannedDay).toBe(u.today);
  });

  it('carry-on-save keeps a reopened work task on its day on a day off', async () => {
    const u = await makeUser('lv-reopen@example.com');
    // Today is not a work day: every weekday but today's.
    const workDays = [1, 2, 3, 4, 5, 6, 7].filter((d) => d !== isoWeekday(u.today));
    await u.json('/me', { method: 'PATCH', body: JSON.stringify({ workDays }) });
    const yesterday = addDays(u.today, -1);
    const id = await insertTask(u.id, u.work, yesterday);
    await db.update(entries).set({ status: 'done' }).where(eq(entries.id, id));
    const r = await u.json<EntryDetailDto>(`/entries/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'open' }),
    });
    expect(r.body.entry.plannedDay).toBe(yesterday);
  });
});

describe('leave and work-day API', () => {
  it('lists leave on /me, earliest first, and deletes it', async () => {
    const u = await makeUser('lv-api@example.com');
    const add = (startDay: string, endDay: string) =>
      u.json<LeaveDto>('/leave', { method: 'POST', body: JSON.stringify({ startDay, endDay }) });
    const later = (await add('2027-07-01', '2027-07-14')).body;
    const sooner = (await add('2026-12-24', '2026-12-26')).body;
    const me = (await u.json<Me>('/me')).body;
    expect(me.leave.map((l) => l.id)).toEqual([sooner.id, later.id]);
    expect(me.workDays).toEqual([1, 2, 3, 4, 5]);

    expect((await u.json(`/leave/${later.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await u.json<LeaveDto[]>('/leave')).body.map((l) => l.id)).toEqual([sooner.id]);
  });

  it('rejects bad ranges and days', async () => {
    const u = await makeUser('lv-bad@example.com');
    const add = (body: unknown) => u.json('/leave', { method: 'POST', body: JSON.stringify(body) });
    expect((await add({ startDay: '2026-12-20', endDay: '2026-12-19' })).status).toBe(400);
    expect((await add({ startDay: '2026-02-30', endDay: '2026-03-02' })).status).toBe(400);
    expect((await add({ startDay: '2026-12-20' })).status).toBe(400);
    const patch = (workDays: unknown) =>
      u.json('/me', { method: 'PATCH', body: JSON.stringify({ workDays }) });
    expect((await patch([])).status).toBe(400);
    expect((await patch([0, 8])).status).toBe(400);
  });

  it("a user can't see or delete someone else's leave", async () => {
    const a = await makeUser('lv-owner@example.com');
    const b = await makeUser('lv-other@example.com');
    const l = (
      await a.json<LeaveDto>('/leave', {
        method: 'POST',
        body: JSON.stringify({ startDay: '2026-12-24', endDay: '2026-12-26' }),
      })
    ).body;
    expect((await b.json<LeaveDto[]>('/leave')).body).toEqual([]);
    expect((await b.json(`/leave/${l.id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await a.json<LeaveDto[]>('/leave')).body).toHaveLength(1);
  });

  it('marks a space as work, owners only', async () => {
    const owner = await makeUser('lv-space-owner@example.com');
    const editor = await makeUser('lv-space-editor@example.com');
    const { spaceMembers } = await import('../../src/worker/db/schema');
    await db.insert(spaceMembers).values({
      spaceId: owner.personal,
      userId: editor.id,
      role: 'editor',
      addedAt: new Date().toISOString(),
    });
    const patch = (who: typeof owner, work: boolean) =>
      who.json<SpaceDto>(`/spaces/${owner.personal}`, {
        method: 'PATCH',
        body: JSON.stringify({ work }),
      });
    expect((await patch(editor, true)).status).toBe(403);
    const r = await patch(owner, true);
    expect(r.status).toBe(200);
    expect(r.body.work).toBe(true);
  });
});
