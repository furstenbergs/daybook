import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  formatDay,
  isoWeek,
  isValidDay,
  isValidTimeZone,
  monthGrid,
  todayIn,
} from '../../src/shared/date';

describe('todayIn', () => {
  it('uses the user time zone, not UTC', () => {
    // 23:30 UTC on 7 Dec is already 8 Dec in Zurich (UTC+1).
    const now = new Date('2026-12-07T23:30:00Z');
    expect(todayIn('Europe/Zurich', now)).toBe('2026-12-08');
    expect(todayIn('UTC', now)).toBe('2026-12-07');
    expect(todayIn('America/New_York', now)).toBe('2026-12-07');
  });

  it('handles the DST switch (CEST is UTC+2)', () => {
    expect(todayIn('Europe/Zurich', new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
    expect(todayIn('Europe/Zurich', new Date('2026-07-01T21:30:00Z'))).toBe('2026-07-01');
  });
});

describe('day arithmetic', () => {
  it('adds days across month, year and DST boundaries', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(daysBetween('2026-12-03', '2026-12-07')).toBe(4);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });

  it('validates days and time zones', () => {
    expect(isValidDay('2026-12-07')).toBe(true);
    expect(isValidDay('2026-02-30')).toBe(false);
    expect(isValidDay('2026-1-07')).toBe(false);
    expect(isValidTimeZone('Europe/Zurich')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});

describe('isoWeek', () => {
  it('matches ISO 8601', () => {
    expect(isoWeek('2026-12-07')).toEqual({ year: 2026, week: 50 });
    expect(isoWeek('2027-01-01')).toEqual({ year: 2026, week: 53 });
    expect(isoWeek('2026-01-01')).toEqual({ year: 2026, week: 1 });
  });
});

describe('monthGrid', () => {
  it('pads to Monday-first weeks', () => {
    const weeks = monthGrid('2026-12-07');
    expect(weeks[0]).toEqual([
      null,
      '2026-12-01',
      '2026-12-02',
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
    ]);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
  });
});

describe('formatDay', () => {
  it('localises weekday and month', () => {
    const opts = { weekday: 'long', day: 'numeric', month: 'long' } as const;
    expect(formatDay('2026-12-07', 'en', opts)).toBe('Monday 7 December');
    expect(formatDay('2026-12-07', 'de', opts)).toBe('Montag, 7. Dezember');
  });
});
