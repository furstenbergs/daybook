import { addDays, type Day, dayToUtcDate, isValidDay } from './date';

// Input-line parsing (SPEC.md §6). Syntax is optional: anything that does not
// parse stays in the body as plain text.

export type EntryType = 'task' | 'note' | 'log';

export type ParsedLine = {
  /** Text to store: `>date`, a log's leading `HH:MM` and a trailing `!` removed; `#tags` kept. */
  body: string;
  tags: string[];
  plannedDay: Day | null;
  /** `>someday` / `>irgendwann`: no day, goes to the Someday list. */
  someday: boolean;
  /** The `>…` text as written, so a chip can remove it again. */
  plannedRaw: string | null;
  time: string | null;
  important: boolean;
};

// biome-ignore format: compact lookup table
const WEEKDAYS: Record<string, number> = {
  // 0 = Sunday … 6 = Saturday (Date#getUTCDay)
  sun: 0, sunday: 0, so: 0, sonntag: 0,
  mon: 1, monday: 1, mo: 1, montag: 1,
  tue: 2, tues: 2, tuesday: 2, di: 2, dienstag: 2,
  wed: 3, wednesday: 3, mi: 3, mittwoch: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, do: 4, donnerstag: 4,
  fri: 5, friday: 5, fr: 5, freitag: 5,
  sat: 6, saturday: 6, sa: 6, samstag: 6,
};

// biome-ignore format: compact lookup table
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, januar: 1, jän: 1, jaenner: 1, jänner: 1,
  feb: 2, february: 2, februar: 2,
  mar: 3, march: 3, mär: 3, märz: 3, maerz: 3, mrz: 3,
  apr: 4, april: 4,
  may: 5, mai: 5,
  jun: 6, june: 6, juni: 6,
  jul: 7, july: 7, juli: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, okt: 10, oktober: 10,
  nov: 11, november: 11,
  dec: 12, december: 12, dez: 12, dezember: 12,
};

// biome-ignore format: compact lookup table
const RELATIVE: Record<string, number> = {
  today: 0, heute: 0,
  tomorrow: 1, tmr: 1, tmrw: 1, morgen: 1,
  übermorgen: 2, uebermorgen: 2,
};

const SOMEDAY = new Set(['someday', 'irgendwann']);

const pad = (n: number) => String(n).padStart(2, '0');

function makeDay(y: number, m: number, d: number): Day | null {
  const day = `${y}-${pad(m)}-${pad(d)}`;
  return isValidDay(day) ? day : null;
}

/** Day+month without a year: the next occurrence on or after today. */
function nextDayMonth(m: number, d: number, today: Day): Day | null {
  const year = Number(today.slice(0, 4));
  // Up to 8 years ahead so 29 Feb finds the next leap year.
  for (let y = year; y <= year + 8; y++) {
    const day = makeDay(y, m, d);
    if (day && day >= today) return day;
  }
  return null;
}

/**
 * Parses the text after `>`: today/tomorrow (en/de), a weekday (next
 * occurrence, never today), "15 jan", "15. Januar 2027", "15.1.", "15.01.2027"
 * or an ISO date. Returns null if it is not a date.
 */
export function parsePlanDate(raw: string, today: Day): Day | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (s in RELATIVE) return addDays(today, RELATIVE[s] as number);

  const wd = WEEKDAYS[s.replace(/\.$/, '')];
  if (wd !== undefined) {
    const current = dayToUtcDate(today).getUTCDay();
    const diff = (wd - current + 7) % 7 || 7;
    return addDays(today, diff);
  }

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return makeDay(Number(m[1]), Number(m[2]), Number(m[3]));

  m = /^(\d{1,2})\.?\s?([a-zäöü]+)\.?(?:\s(\d{4}))?$/.exec(s);
  if (m) {
    const month = MONTHS[m[2] as string];
    if (!month) return null;
    return m[3]
      ? makeDay(Number(m[3]), month, Number(m[1]))
      : nextDayMonth(month, Number(m[1]), today);
  }

  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})?$/.exec(s);
  if (m) {
    return m[3]
      ? makeDay(Number(m[3]), Number(m[2]), Number(m[1]))
      : nextDayMonth(Number(m[2]), Number(m[1]), today);
  }
  return null;
}

const TAG_RE = /(^|[^\p{L}\p{N}_&/#])#([\p{L}\p{N}_-]*\p{L}[\p{L}\p{N}_-]*)/gu;

/** Lower-cased, de-duplicated `#tags` in a body. A tag needs at least one letter (so "#1" is not a tag). */
export function extractTags(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(TAG_RE)) out.add((m[2] as string).toLowerCase());
  return [...out];
}

// `>` followed by a multi-word date ("15 jan", "15. Januar 2027") or a single token.
const PLAN_RES = [
  /(^|\s)>(\d{1,2}\.?\s[a-zäöüA-ZÄÖÜ]+\.?(?:\s\d{4})?)(?=\s|$)/,
  /(^|\s)>([^\s>]+)(?=\s|$)/,
];

function takePlan(body: string, today: Day) {
  for (const re of PLAN_RES) {
    const m = re.exec(body);
    if (!m) continue;
    const someday = SOMEDAY.has((m[2] as string).toLowerCase());
    const day = someday ? null : parsePlanDate(m[2] as string, today);
    if (!day && !someday) continue;
    const rest = body.slice(0, m.index) + (m[1] as string) + body.slice(m.index + m[0].length);
    return { day, someday, raw: `>${m[2]}`, body: rest.replace(/\s{2,}/g, ' ').trim() };
  }
  return null;
}

export function parseInputLine(text: string, type: EntryType, today: Day): ParsedLine {
  let body = text.trim();
  let time: string | null = null;
  let plannedDay: Day | null = null;
  let someday = false;
  let plannedRaw: string | null = null;
  let important = false;

  if (type === 'log') {
    const m = /^(\d{1,2}):(\d{2})(?:\s+|$)/.exec(body);
    if (m && Number(m[1]) < 24 && Number(m[2]) < 60) {
      time = `${pad(Number(m[1]))}:${m[2]}`;
      body = body.slice(m[0].length);
    }
  }

  if (type === 'task') {
    const plan = takePlan(body, today);
    if (plan) {
      plannedDay = plan.day;
      someday = plan.someday;
      plannedRaw = plan.raw;
      body = plan.body;
    }
    if (/\s*!$/.test(body) && !/!!$/.test(body)) {
      important = true;
      body = body.replace(/\s*!$/, '');
    }
  }

  return {
    body: body.trim(),
    tags: extractTags(body),
    plannedDay,
    someday,
    plannedRaw,
    time,
    important,
  };
}
