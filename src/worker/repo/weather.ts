import { and, eq } from 'drizzle-orm';
import { ulid } from 'ulidx';
import { addDays, daysBetween, todayIn } from '../../shared/date';
import type { WeatherDto, WeatherPlace } from '../../shared/weather';
import { daySnapshots, integrations, type User, users } from '../db/schema';
import type { Bindings, Db } from '../env';

// Weather (v2, first slice; DECISIONS.md "After the MVP").
//
// - The place is a plain per-user setting in `integrations` (kind 'weather'):
//   town-level coordinates, nothing secret, so not encrypted.
// - Today's weather is fetched from Open-Meteo (free, no key) and kept in
//   day_snapshots (source 'weather'), refreshed at most hourly. After the day
//   it is fetched once more and marked final; then it stays with that day.
// - Only the Worker talks to Open-Meteo, and only with coordinates.

const SOURCE = 'weather';
/** Open-Meteo's forecast API serves past days only this far back. */
const MAX_PAST_DAYS = 90;
const REFRESH_MS = 60 * 60 * 1000;

type Fetch = typeof fetch;
type Env = Pick<Bindings, 'OPEN_METEO_URL' | 'OPEN_METEO_GEOCODING_URL'>;

const round2 = (n: number) => Math.round(n * 100) / 100;

// ---------- Place ----------

export async function getPlace(db: Db, userId: string): Promise<WeatherPlace | null> {
  const row = await db
    .select({ config: integrations.config })
    .from(integrations)
    .where(and(eq(integrations.userId, userId), eq(integrations.kind, SOURCE)))
    .get();
  if (!row) return null;
  try {
    return (JSON.parse(row.config) as { place: WeatherPlace }).place;
  } catch {
    return null;
  }
}

export async function setPlace(db: Db, userId: string, place: WeatherPlace | null) {
  const remove = db
    .delete(integrations)
    .where(and(eq(integrations.userId, userId), eq(integrations.kind, SOURCE)));
  if (!place) {
    await remove;
    return;
  }
  const stored: WeatherPlace = {
    ...place,
    latitude: round2(place.latitude),
    longitude: round2(place.longitude),
  };
  await db.batch([
    remove,
    db.insert(integrations).values({
      id: ulid(),
      userId,
      kind: SOURCE,
      config: JSON.stringify({ v: 1, place: stored }),
      enabled: true,
    }),
    // A new place: today's snapshot no longer matches it.
    db
      .delete(daySnapshots)
      .where(
        and(
          eq(daySnapshots.userId, userId),
          eq(daySnapshots.source, SOURCE),
          eq(daySnapshots.day, todayIn((await userTz(db, userId)) ?? 'UTC')),
        ),
      ),
  ]);
}

async function userTz(db: Db, userId: string) {
  return (await db.select({ tz: users.timezone }).from(users).where(eq(users.id, userId)).get())
    ?.tz;
}

// ---------- Open-Meteo ----------

type GeoResult = {
  name: string;
  admin1?: string;
  country?: string;
  latitude: number;
  longitude: number;
};

/** Place search (Open-Meteo geocoding), proxied so the browser talks only to us. */
export async function searchPlaces(
  env: Env,
  q: string,
  language: string,
  doFetch: Fetch = fetch,
): Promise<WeatherPlace[]> {
  const url = new URL('/v1/search', env.OPEN_METEO_GEOCODING_URL);
  url.searchParams.set('name', q);
  url.searchParams.set('count', '8');
  url.searchParams.set('language', language);
  url.searchParams.set('format', 'json');
  const res = await doFetch(url);
  if (!res.ok) throw new Error(`geocoding ${res.status}`);
  const data = (await res.json()) as { results?: GeoResult[] };
  return (data.results ?? []).map((r) => ({
    name: r.name,
    admin1: r.admin1 ?? null,
    country: r.country ?? null,
    latitude: round2(r.latitude),
    longitude: round2(r.longitude),
  }));
}

type Forecast = {
  daily?: {
    weather_code?: number[];
    temperature_2m_max?: number[];
    temperature_2m_min?: number[];
    precipitation_sum?: number[];
    precipitation_probability_max?: (number | null)[];
  };
  hourly?: {
    time?: string[];
    temperature_2m?: number[];
    weather_code?: number[];
    precipitation_probability?: (number | null)[];
  };
};

/** One day's weather at `place`, in the user's time zone. */
export async function fetchDay(
  env: Env,
  place: WeatherPlace,
  timezone: string,
  day: string,
  doFetch: Fetch = fetch,
): Promise<Omit<WeatherDto, 'capturedAt' | 'final'>> {
  const url = new URL('/v1/forecast', env.OPEN_METEO_URL);
  const p = url.searchParams;
  p.set('latitude', String(place.latitude));
  p.set('longitude', String(place.longitude));
  p.set('timezone', timezone);
  p.set('start_date', day);
  p.set('end_date', day);
  p.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max',
  );
  p.set('hourly', 'temperature_2m,weather_code,precipitation_probability');
  const res = await doFetch(url);
  if (!res.ok) throw new Error(`forecast ${res.status}`);
  const f = (await res.json()) as Forecast;
  const d = f.daily ?? {};
  const h = f.hourly ?? {};
  if (d.weather_code?.[0] === undefined || d.temperature_2m_max?.[0] === undefined) {
    throw new Error('forecast: no daily values');
  }
  return {
    day,
    place: place.name,
    daily: {
      code: d.weather_code[0],
      max: d.temperature_2m_max[0],
      min: d.temperature_2m_min?.[0] ?? d.temperature_2m_max[0],
      precip: d.precipitation_sum?.[0] ?? 0,
      precipProb: d.precipitation_probability_max?.[0] ?? null,
    },
    hourly: (h.time ?? []).map((t, i) => ({
      time: t.slice(11, 16),
      temp: h.temperature_2m?.[i] ?? 0,
      code: h.weather_code?.[i] ?? 0,
      precipProb: h.precipitation_probability?.[i] ?? null,
    })),
  };
}

// ---------- Snapshots ----------

async function loadSnapshot(db: Db, userId: string, day: string): Promise<WeatherDto | null> {
  const row = await db
    .select()
    .from(daySnapshots)
    .where(
      and(
        eq(daySnapshots.userId, userId),
        eq(daySnapshots.day, day),
        eq(daySnapshots.source, SOURCE),
      ),
    )
    .get();
  if (!row) return null;
  return {
    ...(JSON.parse(row.data) as Omit<WeatherDto, 'capturedAt'>),
    capturedAt: row.capturedAt,
  };
}

async function saveSnapshot(db: Db, userId: string, w: WeatherDto) {
  const { capturedAt, ...data } = w;
  await db
    .insert(daySnapshots)
    .values({ userId, day: w.day, source: SOURCE, data: JSON.stringify(data), capturedAt })
    .onConflictDoUpdate({
      target: [daySnapshots.userId, daySnapshots.day, daySnapshots.source],
      set: { data: JSON.stringify(data), capturedAt },
    });
}

/**
 * Weather for a day page, or null (no place set, a future day, or a past day
 * with nothing recorded). Today: refreshed when older than an hour. A past day
 * recorded while it was still ahead: fetched once more, then final.
 * Open-Meteo errors fall back to what is stored.
 */
export async function getWeather(
  db: Db,
  env: Env,
  user: User,
  day: string,
  opts: { now?: Date; fetch?: Fetch; maxAgeMs?: number } = {},
): Promise<WeatherDto | null> {
  const now = opts.now ?? new Date();
  const today = todayIn(user.timezone, now);
  if (day > today) return null;
  const place = await getPlace(db, user.id);
  if (!place) return null;
  const stored = await loadSnapshot(db, user.id, day);

  const isToday = day === today;
  const stale =
    isToday &&
    (!stored ||
      now.getTime() - new Date(stored.capturedAt).getTime() > (opts.maxAgeMs ?? REFRESH_MS));
  const finalize =
    !isToday && stored !== null && !stored.final && daysBetween(day, today) <= MAX_PAST_DAYS;
  if (!stale && !finalize) return stored;

  try {
    const fresh: WeatherDto = {
      ...(await fetchDay(env, place, user.timezone, day, opts.fetch)),
      capturedAt: now.toISOString(),
      final: !isToday,
    };
    await saveSnapshot(db, user.id, fresh);
    return fresh;
  } catch (err) {
    console.warn(JSON.stringify({ weather: 'fetch failed', day, error: String(err) }));
    return stored;
  }
}

/**
 * Cron: for everyone with a place, keep today's snapshot (refresh when older
 * than 3 hours) and finalize yesterday's, so days get weather even when the
 * app is not opened.
 */
export async function captureWeather(db: Db, env: Env, now: Date, doFetch: Fetch = fetch) {
  const rows = await db
    .select({ user: users })
    .from(integrations)
    .innerJoin(users, eq(users.id, integrations.userId))
    .where(eq(integrations.kind, SOURCE));
  let fetched = 0;
  for (const { user } of rows) {
    const today = todayIn(user.timezone, now);
    for (const day of [addDays(today, -1), today]) {
      const before = await loadSnapshot(db, user.id, day);
      const after = await getWeather(db, env, user, day, {
        now,
        fetch: doFetch,
        maxAgeMs: 3 * REFRESH_MS,
      });
      if (after && after.capturedAt !== before?.capturedAt) fetched += 1;
    }
  }
  return { users: rows.length, fetched };
}
