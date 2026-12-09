import { env } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ApiError, Me } from '../../src/shared/api';
import { addDays, todayIn } from '../../src/shared/date';
import type { WeatherDto, WeatherPlace } from '../../src/shared/weather';
import { daySnapshots, users } from '../../src/worker/db/schema';
import { captureWeather, getWeather } from '../../src/worker/repo/weather';
import { as, testDb } from './helpers';

const db = testDb();
const ZURICH: WeatherPlace = {
  name: 'Zürich',
  admin1: 'Zurich',
  country: 'Switzerland',
  latitude: 47.36667,
  longitude: 8.55,
};

/** A fake Open-Meteo: records requests and answers with a rainy day. */
function fakeOpenMeteo(opts: { fail?: boolean; max?: number } = {}) {
  const calls: URL[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url);
    if (opts.fail) return new Response('down', { status: 503 });
    if (url.pathname === '/v1/search') {
      return Response.json({
        results: [
          {
            name: 'Zürich',
            admin1: 'Zurich',
            country: 'Switzerland',
            latitude: 47.36667,
            longitude: 8.55,
          },
        ],
      });
    }
    const day = url.searchParams.get('start_date') as string;
    return Response.json({
      daily: {
        weather_code: [61],
        temperature_2m_max: [opts.max ?? 7.2],
        temperature_2m_min: [2.6],
        precipitation_sum: [3.4],
        precipitation_probability_max: [80],
      },
      hourly: {
        time: Array.from({ length: 24 }, (_, h) => `${day}T${String(h).padStart(2, '0')}:00`),
        temperature_2m: Array.from({ length: 24 }, (_, h) => 3 + h / 6),
        weather_code: Array.from({ length: 24 }, () => 61),
        precipitation_probability: Array.from({ length: 24 }, () => 70),
      },
    });
  });
  return { calls, spy };
}

afterEach(() => vi.restoreAllMocks());

async function user(email: string) {
  const call = as(email);
  const me = (await (await call('/me')).json()) as Me;
  const json = async <T>(path: string, init?: RequestInit) => {
    const res = await call(path, init);
    return { status: res.status, body: (await res.json()) as T };
  };
  const setPlace = (place: WeatherPlace | null) =>
    json<Me>('/me', { method: 'PATCH', body: JSON.stringify({ weatherPlace: place }) });
  const row = async () => {
    const u = await db.select().from(users).where(eq(users.id, me.id)).get();
    if (!u) throw new Error('no user');
    return u;
  };
  return { me, json, setPlace, row };
}

describe('weather place', () => {
  it('is searched through the Worker and stored rounded', async () => {
    const u = await user('w-place@example.com');
    const fake = fakeOpenMeteo();
    const found = await u.json<WeatherPlace[]>('/places?q=Zurich');
    expect(found.body[0]).toMatchObject({
      name: 'Zürich',
      country: 'Switzerland',
      latitude: 47.37,
    });
    expect(fake.calls[0]?.hostname).toBe('geocoding-api.open-meteo.com');
    expect(fake.calls[0]?.searchParams.get('language')).toBe('en');

    expect(u.me.weatherPlace).toBeNull();
    const set = await u.setPlace(ZURICH);
    expect(set.body.weatherPlace).toEqual({ ...ZURICH, latitude: 47.37, longitude: 8.55 });
    expect((await u.json<Me>('/me')).body.weatherPlace?.name).toBe('Zürich');
    expect((await u.setPlace(null)).body.weatherPlace).toBeNull();
    expect((await u.json('/places?q=Z')).status).toBe(400);
  });

  it('reports a failing place search as 502', async () => {
    const u = await user('w-place-fail@example.com');
    fakeOpenMeteo({ fail: true });
    const res = await u.json<ApiError>('/places?q=Zurich');
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe('upstream');
  });
});

describe('weather for a day', () => {
  it('is null without a place, and for future days', async () => {
    const u = await user('w-none@example.com');
    const fake = fakeOpenMeteo();
    expect((await u.json(`/weather/${u.me.today}`)).body).toBeNull();
    await u.setPlace(ZURICH);
    expect((await u.json(`/weather/${addDays(u.me.today, 1)}`)).body).toBeNull();
    expect(fake.calls).toHaveLength(0);
  });

  it("fetches today's weather once and caches it for an hour", async () => {
    const u = await user('w-today@example.com');
    await u.setPlace(ZURICH);
    const fake = fakeOpenMeteo();
    const res = await u.json<WeatherDto>(`/weather/${u.me.today}`);
    expect(res.body).toMatchObject({
      day: u.me.today,
      place: 'Zürich',
      daily: { code: 61, min: 2.6, max: 7.2, precip: 3.4, precipProb: 80 },
      final: false,
    });
    expect(res.body.hourly).toHaveLength(24);
    expect(res.body.hourly[13]).toMatchObject({ time: '13:00', code: 61, precipProb: 70 });
    const q = fake.calls[0]?.searchParams;
    expect(q?.get('latitude')).toBe('47.37');
    expect(q?.get('timezone')).toBe('Europe/Zurich');
    expect(q?.get('start_date')).toBe(u.me.today);

    await u.json(`/weather/${u.me.today}`);
    expect(fake.calls).toHaveLength(1);

    // An hour later it refreshes.
    const later = new Date(Date.now() + 61 * 60 * 1000);
    await getWeather(db, env, await u.row(), todayIn('Europe/Zurich', later), { now: later });
    expect(fake.calls).toHaveLength(2);
  });

  it('keeps a past day: finalised once, then never fetched again', async () => {
    const u = await user('w-past@example.com');
    await u.setPlace(ZURICH);
    const yesterday = addDays(u.me.today, -1);
    // Captured yesterday (as the cron or a visit would have done).
    await db.insert(daySnapshots).values({
      userId: u.me.id,
      day: yesterday,
      source: 'weather',
      data: JSON.stringify({
        day: yesterday,
        place: 'Zürich',
        daily: { code: 3, min: 1, max: 5, precip: 0, precipProb: 10 },
        hourly: [],
        final: false,
      }),
      capturedAt: new Date(Date.now() - 20 * 3600 * 1000).toISOString(),
    });
    const fake = fakeOpenMeteo({ max: 6.1 });
    const res = await u.json<WeatherDto>(`/weather/${yesterday}`);
    expect(res.body).toMatchObject({ final: true, daily: { max: 6.1 } });
    await u.json(`/weather/${yesterday}`);
    expect(fake.calls).toHaveLength(1);

    // Days without a record stay empty (no backfill).
    expect((await u.json(`/weather/${addDays(u.me.today, -5)}`)).body).toBeNull();
  });

  it('falls back to what is stored when Open-Meteo fails', async () => {
    const u = await user('w-fail@example.com');
    await u.setPlace(ZURICH);
    fakeOpenMeteo();
    await u.json(`/weather/${u.me.today}`);
    vi.restoreAllMocks();
    fakeOpenMeteo({ fail: true });
    const later = new Date(Date.now() + 2 * 3600 * 1000);
    const w = await getWeather(db, env, await u.row(), todayIn('Europe/Zurich', later), {
      now: later,
    });
    expect(w?.daily.max).toBe(7.2);
  });

  it('changing the place drops today’s snapshot', async () => {
    const u = await user('w-move@example.com');
    await u.setPlace(ZURICH);
    const fake = fakeOpenMeteo();
    await u.json(`/weather/${u.me.today}`);
    await u.setPlace({ ...ZURICH, name: 'Bern', latitude: 46.95, longitude: 7.45 });
    const w = await u.json<WeatherDto>(`/weather/${u.me.today}`);
    expect(w.body.place).toBe('Bern');
    expect(fake.calls.at(-1)?.searchParams.get('latitude')).toBe('46.95');
  });

  it("is per user: nobody sees another user's weather or place", async () => {
    const a = await user('w-a@example.com');
    const b = await user('w-b@example.com');
    await a.setPlace(ZURICH);
    fakeOpenMeteo();
    await a.json(`/weather/${a.me.today}`);
    expect((await b.json(`/weather/${b.me.today}`)).body).toBeNull();
    expect((await b.json<Me>('/me')).body.weatherPlace).toBeNull();
  });
});

describe('weather cron', () => {
  it('captures today and finalises yesterday for users with a place', async () => {
    const u = await user('w-cron@example.com');
    await u.setPlace(ZURICH);
    const fake = fakeOpenMeteo();
    const now = new Date();
    const first = await captureWeather(db, env, now);
    expect(first.fetched).toBeGreaterThanOrEqual(1);
    const today = todayIn('Europe/Zurich', now);
    const row = await db.select().from(daySnapshots).where(eq(daySnapshots.userId, u.me.id));
    expect(row.map((r) => r.day)).toContain(today);
    // Within 3 hours: nothing to fetch again.
    const n = fake.calls.length;
    await captureWeather(db, env, new Date(now.getTime() + 60 * 60 * 1000));
    expect(fake.calls.length).toBe(n);
  });
});
