import { eq } from 'drizzle-orm';
import { ulid } from 'ulidx';
import { describe, expect, it } from 'vitest';
import type {
  DayDto,
  EntryDetailDto,
  EntryDto,
  Me,
  SpaceDto,
  UpcomingDto,
} from '../../src/shared/api';
import { addDays, todayIn } from '../../src/shared/date';
import { entries, entryEvents, users } from '../../src/worker/db/schema';
import { rolloverDueUsers, rolloverUser } from '../../src/worker/repo/rollover';
import { as, testDb } from './helpers';

const db = testDb();

async function makeUser(email: string, timezone = 'Europe/Zurich') {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  if (timezone !== me.timezone) {
    await call('/me', { method: 'PATCH', body: JSON.stringify({ timezone }) });
  }
  const spaces = (await (await call('/spaces')).json()) as SpaceDto[];
  // Creating the user already ran a rollover with the real clock; start clean
  // so the simulated clocks below don't depend on today's real date.
  await db.update(users).set({ lastRolloverDay: null }).where(eq(users.id, me.id));
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await call(path, init);
    return { status: res.status, body: (await res.json()) as T };
  };
  return { call, json, id: me.id, space: (spaces[0] as SpaceDto).id };
}

const loadUser = async (id: string) => {
  const u = await db.select().from(users).where(eq(users.id, id)).get();
  if (!u) throw new Error('no user');
  return u;
};

/** Insert a task directly (bypassing carry-on-save) as if written on an earlier day. */
async function insertTask(
  userId: string,
  spaceId: string,
  o: {
    planned: string | null;
    origin?: string;
    status?: 'open' | 'doing' | 'done' | 'dropped';
    parentId?: string;
    deleted?: boolean;
    body?: string;
  },
) {
  const id = ulid();
  const now = new Date().toISOString();
  await db.insert(entries).values({
    id,
    spaceId,
    authorId: userId,
    parentId: o.parentId ?? null,
    type: 'task',
    body: o.body ?? `task ${id}`,
    status: o.status ?? 'open',
    originDay: o.origin ?? o.planned ?? '2026-01-01',
    plannedDay: o.planned,
    position: 'a0',
    createdAt: now,
    updatedAt: now,
    deletedAt: o.deleted ? now : null,
  });
  return id;
}

const plannedOf = async (id: string) =>
  (await db.select().from(entries).where(eq(entries.id, id)).get())?.plannedDay;

const carriedEvents = (id: string) =>
  db
    .select({ from: entryEvents.fromValue, to: entryEvents.toValue, day: entryEvents.day })
    .from(entryEvents)
    .where(eq(entryEvents.entryId, id))
    .then((rows) => rows);

describe('rollover across midnights, time zones and DST', () => {
  it('uses the local date, not UTC', async () => {
    const zh = await makeUser('ro-zh@example.com', 'Europe/Zurich');
    const ny = await makeUser('ro-ny@example.com', 'America/New_York');
    const tZh = await insertTask(zh.id, zh.space, { planned: '2026-12-07' });
    const tNy = await insertTask(ny.id, ny.space, { planned: '2026-12-07' });

    // 23:30 UTC on 7 Dec: already 00:30 on 8 Dec in Zurich, still 18:30 on 7 Dec in New York.
    const now = new Date('2026-12-07T23:30:00Z');
    await rolloverUser(db, await loadUser(zh.id), now);
    await rolloverUser(db, await loadUser(ny.id), now);
    expect(await plannedOf(tZh)).toBe('2026-12-08');
    expect(await plannedOf(tNy)).toBe('2026-12-07');
    expect((await loadUser(zh.id)).lastRolloverDay).toBe('2026-12-08');
    expect((await loadUser(ny.id)).lastRolloverDay).toBe('2026-12-07');

    // New York reaches 8 Dec at 05:00 UTC.
    await rolloverUser(db, await loadUser(ny.id), new Date('2026-12-08T05:00:00Z'));
    expect(await plannedOf(tNy)).toBe('2026-12-08');
  });

  it('spring forward: 23:30 UTC on 28 Mar is 00:30 on 29 Mar (CET)', async () => {
    const u = await makeUser('ro-dst1@example.com');
    const t = await insertTask(u.id, u.space, { planned: '2026-03-28' });
    await rolloverUser(db, await loadUser(u.id), new Date('2026-03-28T22:59:00Z'));
    expect(await plannedOf(t)).toBe('2026-03-28');
    await rolloverUser(db, await loadUser(u.id), new Date('2026-03-28T23:30:00Z'));
    expect(await plannedOf(t)).toBe('2026-03-29');
    // 22:30 UTC on 29 Mar is 00:30 on 30 Mar (CEST, UTC+2).
    await rolloverUser(db, await loadUser(u.id), new Date('2026-03-29T22:30:00Z'));
    expect(await plannedOf(t)).toBe('2026-03-30');
  });

  it('fall back: 22:30 UTC on 24 Oct is 00:30 on 25 Oct (CEST)', async () => {
    const u = await makeUser('ro-dst2@example.com');
    const t = await insertTask(u.id, u.space, { planned: '2026-10-24' });
    await rolloverUser(db, await loadUser(u.id), new Date('2026-10-24T21:59:00Z'));
    expect(await plannedOf(t)).toBe('2026-10-24');
    await rolloverUser(db, await loadUser(u.id), new Date('2026-10-24T22:30:00Z'));
    expect(await plannedOf(t)).toBe('2026-10-25');
    // 25 Oct has 25 hours: 22:30 UTC is still 23:30 local on 25 Oct (CET, UTC+1).
    await rolloverUser(db, await loadUser(u.id), new Date('2026-10-25T22:30:00Z'));
    expect(await plannedOf(t)).toBe('2026-10-25');
    await rolloverUser(db, await loadUser(u.id), new Date('2026-10-25T23:30:00Z'));
    expect(await plannedOf(t)).toBe('2026-10-26');
  });

  it('carries over several missed days in one step, with one event each run', async () => {
    const u = await makeUser('ro-multi@example.com');
    const t = await insertTask(u.id, u.space, { planned: '2026-12-03' });
    await rolloverUser(db, await loadUser(u.id), new Date('2026-12-07T08:00:00Z'));
    await rolloverUser(db, await loadUser(u.id), new Date('2026-12-08T08:00:00Z'));
    expect(await carriedEvents(t)).toEqual([
      { from: '2026-12-03', to: '2026-12-07', day: '2026-12-07' },
      { from: '2026-12-07', to: '2026-12-08', day: '2026-12-08' },
    ]);
  });
});

describe('rollover rules', () => {
  it('only carries open/doing, top-level, non-deleted, past tasks', async () => {
    const u = await makeUser('ro-rules@example.com');
    const past = '2026-12-01';
    const open = await insertTask(u.id, u.space, { planned: past });
    const doing = await insertTask(u.id, u.space, { planned: past, status: 'doing' });
    const done = await insertTask(u.id, u.space, { planned: past, status: 'done' });
    const dropped = await insertTask(u.id, u.space, { planned: past, status: 'dropped' });
    const deleted = await insertTask(u.id, u.space, { planned: past, deleted: true });
    const future = await insertTask(u.id, u.space, { planned: '2026-12-20', origin: past });
    const child = await insertTask(u.id, u.space, { planned: null, origin: past, parentId: open });

    const n = await rolloverUser(db, await loadUser(u.id), new Date('2026-12-09T08:00:00Z'));
    expect(n).toBe(2);
    expect(await plannedOf(open)).toBe('2026-12-09');
    expect(await plannedOf(doing)).toBe('2026-12-09');
    for (const id of [done, dropped, deleted]) expect(await plannedOf(id)).toBe(past);
    expect(await plannedOf(future)).toBe('2026-12-20');
    expect(await plannedOf(child)).toBeNull();
  });

  it('is idempotent, also when two runs race', async () => {
    const u = await makeUser('ro-race@example.com');
    const ids = await Promise.all(
      Array.from({ length: 40 }, () => insertTask(u.id, u.space, { planned: '2026-12-02' })),
    );
    const user = await loadUser(u.id);
    const now = new Date('2026-12-09T08:00:00Z');
    // Both start from the same stale user row (lastRolloverDay not yet set).
    await Promise.all([rolloverUser(db, user, now), rolloverUser(db, user, now)]);
    await rolloverUser(db, await loadUser(u.id), now);
    for (const id of ids) {
      expect(await plannedOf(id)).toBe('2026-12-09');
      expect(await carriedEvents(id)).toHaveLength(1);
    }
  });

  it('does not touch spaces the user can only view', async () => {
    const owner = await makeUser('ro-owner@example.com');
    const viewer = await makeUser('ro-viewer@example.com');
    const { spaceMembers } = await import('../../src/worker/db/schema');
    await db.insert(spaceMembers).values({
      spaceId: owner.space,
      userId: viewer.id,
      role: 'viewer',
      addedAt: new Date().toISOString(),
    });
    const t = await insertTask(owner.id, owner.space, { planned: '2026-12-01' });
    await rolloverUser(db, await loadUser(viewer.id), new Date('2026-12-09T08:00:00Z'));
    expect(await plannedOf(t)).toBe('2026-12-01');
  });

  it('cron rolls over exactly the users whose local day changed', async () => {
    const zh = await makeUser('ro-cron-zh@example.com', 'Europe/Zurich');
    const la = await makeUser('ro-cron-la@example.com', 'America/Los_Angeles');
    // Mark both as rolled over for 9 Dec.
    for (const id of [zh.id, la.id]) {
      await db.update(users).set({ lastRolloverDay: '2026-12-09' }).where(eq(users.id, id));
    }
    const tZh = await insertTask(zh.id, zh.space, { planned: '2026-12-09' });
    const tLa = await insertTask(la.id, la.space, { planned: '2026-12-09' });

    // 23:00 UTC on 9 Dec: Zurich is on 10 Dec, Los Angeles still on 9 Dec.
    await rolloverDueUsers(db, new Date('2026-12-09T23:00:00Z'));
    expect(await plannedOf(tZh)).toBe('2026-12-10');
    expect(await plannedOf(tLa)).toBe('2026-12-09');
    // 08:00 UTC on 10 Dec: Los Angeles is on 10 Dec now.
    await rolloverDueUsers(db, new Date('2026-12-10T08:00:00Z'));
    expect(await plannedOf(tLa)).toBe('2026-12-10');
  });
});

describe('carry-over through the API', () => {
  const today = todayIn('Europe/Zurich');
  const yesterday = addDays(today, -1);
  const earlier = addDays(today, -4);

  it('runs lazily on the first request of a new day', async () => {
    const u = await makeUser('ro-lazy@example.com');
    const t = await insertTask(u.id, u.space, { planned: earlier });
    await db.update(users).set({ lastRolloverDay: yesterday }).where(eq(users.id, u.id));
    await u.call('/me');
    expect(await plannedOf(t)).toBe(today);
  });

  it('shows carried tasks with their origin; earlier pages mark them carried', async () => {
    const u = await makeUser('ro-view@example.com');
    const t = await insertTask(u.id, u.space, { planned: earlier, body: 'Renew cert' });
    const fresh = (
      await u.json<EntryDto>('/entries', {
        method: 'POST',
        body: JSON.stringify({ type: 'task', spaceId: u.space, body: 'New today', day: today }),
      })
    ).body;
    await db.update(users).set({ lastRolloverDay: yesterday }).where(eq(users.id, u.id));

    const d = (await u.json<DayDto>(`/days/${today}`)).body;
    expect(d.carried.map((x) => [x.id, x.originDay, x.carried])).toEqual([[t, earlier, true]]);
    expect(d.tasks.map((x) => x.id)).toEqual([fresh.id]);
    expect(d.departed).toEqual([]);

    const past = (await u.json<DayDto>(`/days/${earlier}`)).body;
    expect(past.tasks).toEqual([]);
    expect(past.departed.map((x) => [x.id, x.departed])).toEqual([
      [t, { kind: 'carried', to: today }],
    ]);
  });

  it('a task added to a past page is carried to today at once', async () => {
    const u = await makeUser('ro-past@example.com');
    const res = await u.json<EntryDto>('/entries', {
      method: 'POST',
      body: JSON.stringify({ type: 'task', spaceId: u.space, body: 'Forgot this', day: yesterday }),
    });
    expect(res.body).toMatchObject({ plannedDay: today, originDay: yesterday });
    const det = (await u.json<EntryDetailDto>(`/entries/${res.body.id}`)).body;
    expect(det.events.map((e) => [e.kind, e.fromValue, e.toValue])).toEqual([
      ['created', null, yesterday],
      ['carried', yesterday, today],
    ]);
    const y = (await u.json<DayDto>(`/days/${yesterday}`)).body;
    expect(y.departed.map((x) => x.departed)).toEqual([{ kind: 'carried', to: today }]);
    const d = (await u.json<DayDto>(`/days/${today}`)).body;
    expect(d.carried.map((x) => x.id)).toEqual([res.body.id]);

    // Back-filling something already done on that day stays on that day.
    const done = await insertTask(u.id, u.space, { planned: yesterday, status: 'done' });
    await u.call(`/entries/${done}`, { method: 'PATCH', body: JSON.stringify({ body: 'edited' }) });
    expect(await plannedOf(done)).toBe(yesterday);
  });

  it('ticking done on a past page means done that day (back-filling)', async () => {
    const u = await makeUser('ro-backfill@example.com');
    const created = (
      await u.json<EntryDto>('/entries', {
        method: 'POST',
        body: JSON.stringify({ type: 'task', spaceId: u.space, body: 'Did this', day: yesterday }),
      })
    ).body;
    expect(created.plannedDay).toBe(today);
    const res = await u.json<EntryDetailDto>(`/entries/${created.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done', onDay: yesterday }),
    });
    expect(res.body.entry).toMatchObject({ status: 'done', plannedDay: yesterday });
    const y = (await u.json<DayDto>(`/days/${yesterday}`)).body;
    expect(y.tasks.map((x) => [x.id, x.status])).toEqual([[created.id, 'done']]);
    expect(y.departed).toEqual([]);
    const d = (await u.json<DayDto>(`/days/${today}`)).body;
    expect([...d.carried, ...d.tasks]).toEqual([]);

    // Ticked on today's page: stays on today.
    const t2 = await insertTask(u.id, u.space, { planned: today, origin: earlier });
    await u.call(`/entries/${t2}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done', onDay: today }),
    });
    expect(await plannedOf(t2)).toBe(today);
    // A page before the task existed is ignored.
    const t3 = await insertTask(u.id, u.space, { planned: today, origin: yesterday });
    await u.call(`/entries/${t3}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'done', onDay: earlier }),
    });
    expect(await plannedOf(t3)).toBe(today);
  });

  it('reopening a done task from an earlier day carries it to today', async () => {
    const u = await makeUser('ro-reopen@example.com');
    const t = await insertTask(u.id, u.space, { planned: earlier, status: 'done' });
    const res = await u.json<EntryDetailDto>(`/entries/${t}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'open' }),
    });
    expect(res.body.entry.plannedDay).toBe(today);
    expect(res.body.events.map((e) => e.kind)).toEqual(['status', 'carried']);
  });

  it('rescheduling to a future day is not carried; past pages show "moved"', async () => {
    const u = await makeUser('ro-move@example.com');
    const t = await insertTask(u.id, u.space, { planned: today, origin: earlier });
    const fri = addDays(today, 3);
    await u.call(`/entries/${t}`, { method: 'PATCH', body: JSON.stringify({ plannedDay: fri }) });
    expect(await plannedOf(t)).toBe(fri);
    const past = (await u.json<DayDto>(`/days/${earlier}`)).body;
    expect(past.departed.map((x) => x.departed)).toEqual([{ kind: 'planned', to: fri }]);
  });
});

describe('follow-ups', () => {
  it('creates a linked task on a later day; both sides show the link', async () => {
    const u = await makeUser('fu@example.com');
    const note = (
      await u.json<EntryDto>('/entries', {
        method: 'POST',
        body: JSON.stringify({
          type: 'note',
          spaceId: u.space,
          body: 'Vodacom wants the cert by 15 Dec',
          day: todayIn('Europe/Zurich'),
        }),
      })
    ).body;
    const later = addDays(todayIn('Europe/Zurich'), 2);
    const res = await u.json<EntryDto>(`/entries/${note.id}/follow-up`, {
      method: 'POST',
      body: JSON.stringify({ plannedDay: later }),
    });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      type: 'task',
      body: 'Vodacom wants the cert by 15 Dec',
      plannedDay: later,
      followsUpId: note.id,
      spaceId: u.space,
    });

    const src = (await u.json<EntryDetailDto>(`/entries/${note.id}`)).body;
    expect(src.followUps.map((f) => [f.id, f.plannedDay])).toEqual([[res.body.id, later]]);
    expect(src.events.map((e) => [e.kind, e.toValue])).toContainEqual(['followed_up', res.body.id]);
    const dst = (await u.json<EntryDetailDto>(`/entries/${res.body.id}`)).body;
    expect(dst.followsUp?.id).toBe(note.id);

    const custom = await u.json<EntryDto>(`/entries/${note.id}/follow-up`, {
      method: 'POST',
      body: JSON.stringify({ plannedDay: later, body: 'Chase Vodacom' }),
    });
    expect(custom.body.body).toBe('Chase Vodacom');
  });

  it("cannot follow up someone else's entry", async () => {
    const a = await makeUser('fu-a@example.com');
    const b = await makeUser('fu-b@example.com');
    const t = await insertTask(a.id, a.space, { planned: '2026-12-01' });
    const res = await b.json(`/entries/${t}/follow-up`, {
      method: 'POST',
      body: JSON.stringify({ plannedDay: '2027-01-01' }),
    });
    expect(res.status).toBe(404);
  });
});

describe('upcoming', () => {
  it('lists planned tasks after today within the window, by day', async () => {
    const u = await makeUser('up@example.com');
    const other = await makeUser('up-other@example.com');
    const today = todayIn('Europe/Zurich');
    const d2 = await insertTask(u.id, u.space, { planned: addDays(today, 2), origin: today });
    const d1 = await insertTask(u.id, u.space, { planned: addDays(today, 1), origin: today });
    await insertTask(u.id, u.space, { planned: today });
    await insertTask(u.id, u.space, { planned: addDays(today, 40), origin: today });
    await insertTask(other.id, other.space, { planned: addDays(today, 1), origin: today });

    const res = (await u.json<UpcomingDto>('/upcoming?days=30')).body;
    expect(res.tasks.map((t) => t.id)).toEqual([d1, d2]);
    expect((await u.json<UpcomingDto>('/upcoming?days=60')).body.tasks).toHaveLength(3);
    expect((await u.json('/upcoming?days=0')).status).toBe(400);
  });
});
