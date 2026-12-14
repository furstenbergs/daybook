// The one module for day/date logic (SPEC.md §11). A "day" is a YYYY-MM-DD
// string in the user's time zone. Never derive "today" from UTC.

export type Day = string;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

function dayFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = dayFormatters.get(timeZone);
  if (!f) {
    // en-CA formats as YYYY-MM-DD.
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormatters.set(timeZone, f);
  }
  return f;
}

/** The local calendar day in `timeZone` at instant `now`. */
export function todayIn(timeZone: string, now: Date = new Date()): Day {
  return dayFormatter(timeZone).format(now);
}

export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function isValidDay(day: string): day is Day {
  if (!DAY_RE.test(day)) return false;
  const d = dayToUtcDate(day);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(day);
}

/** Noon UTC on `day`: a safe anchor for calendar arithmetic and formatting. */
export function dayToUtcDate(day: Day): Date {
  return new Date(`${day}T12:00:00Z`);
}

function utcDateToDay(d: Date): Day {
  return d.toISOString().slice(0, 10);
}

export function addDays(day: Day, n: number): Day {
  const d = dayToUtcDate(day);
  d.setUTCDate(d.getUTCDate() + n);
  return utcDateToDay(d);
}

/** Whole days from `a` to `b` (positive if b is later). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((dayToUtcDate(b).getTime() - dayToUtcDate(a).getTime()) / 86_400_000);
}

/** ISO 8601 week number and week-year. */
export function isoWeek(day: Day): { year: number; week: number } {
  const d = dayToUtcDate(day);
  const dow = d.getUTCDay() || 7; // Mon=1 … Sun=7
  d.setUTCDate(d.getUTCDate() + 4 - dow); // Thursday of this week
  const year = d.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1);
  const week = Math.ceil(((d.getTime() - jan1) / 86_400_000 + 1) / 7);
  return { year, week };
}

/** Days of the month containing `day`, padded to whole Mon–Sun weeks (null = padding). */
export function monthGrid(day: Day): (Day | null)[][] {
  const [y, m] = day.split('-').map(Number) as [number, number];
  const first = new Date(Date.UTC(y, m - 1, 1, 12));
  const daysInMonth = new Date(Date.UTC(y, m, 0, 12)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const cells: (Day | null)[] = Array.from({ length: lead }, () => null);
  for (let i = 0; i < daysInMonth; i++) cells.push(addDays(utcDateToDay(first), i));
  while (cells.length % 7) cells.push(null);
  const weeks: (Day | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** UI language → Intl locale. British English ("Monday 7 December") and Swiss German. */
export function intlLocale(uiLocale: string): string {
  return uiLocale.startsWith('de') ? 'de-CH' : 'en-GB';
}

/** Format a day in the UI language. Uses UTC so the calendar day never shifts. */
export function formatDay(day: Day, uiLocale: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(intlLocale(uiLocale), { ...options, timeZone: 'UTC' }).format(
    dayToUtcDate(day),
  );
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

/** Local wall-clock time "HH:MM" in `timeZone` at instant `at`. */
export function timeIn(timeZone: string, at: Date = new Date()): string {
  let f = timeFormatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    timeFormatters.set(timeZone, f);
  }
  return f.format(at);
}

// ---------- Work days and leave ----------

/** ISO weekday of `day`: Mon = 1 … Sun = 7. */
export function isoWeekday(day: Day): number {
  return dayToUtcDate(day).getUTCDay() || 7;
}

/** A run of days, first and last day inclusive. */
export type DayRange = { startDay: Day; endDay: Day };

/** The range containing `day`, if any. */
export function rangeContaining<R extends DayRange>(day: Day, ranges: readonly R[]): R | null {
  return ranges.find((r) => r.startDay <= day && day <= r.endDay) ?? null;
}

/**
 * Whether work spaces are "on" on `day`: one of the user's work weekdays and
 * not a leave day. On other days, work tasks don't carry over.
 */
export function isWorkDay(day: Day, workDays: readonly number[], leave: readonly DayRange[]) {
  return workDays.includes(isoWeekday(day)) && !rangeContaining(day, leave);
}
