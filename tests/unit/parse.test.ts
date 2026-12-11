import { describe, expect, it } from 'vitest';
import { extractTags, parseInputLine, parsePlanDate } from '../../src/shared/parse';

// 2026-12-09 is a Wednesday.
const TODAY = '2026-12-09';

describe('parsePlanDate', () => {
  it.each([
    ['today', '2026-12-09'],
    ['heute', '2026-12-09'],
    ['tomorrow', '2026-12-10'],
    ['morgen', '2026-12-10'],
    ['Tomorrow', '2026-12-10'],
    ['übermorgen', '2026-12-11'],
  ])('relative %s', (raw, want) => expect(parsePlanDate(raw, TODAY)).toBe(want));

  it.each([
    ['mon', '2026-12-14'],
    ['monday', '2026-12-14'],
    ['mo', '2026-12-14'],
    ['Montag', '2026-12-14'],
    ['thu', '2026-12-10'],
    ['do', '2026-12-10'],
    ['fri', '2026-12-11'],
    ['fr', '2026-12-11'],
    ['sa', '2026-12-12'],
    ['so', '2026-12-13'],
    ['sun', '2026-12-13'],
    ['di', '2026-12-15'],
    // Same weekday as today means next week, never today.
    ['wed', '2026-12-16'],
    ['mi', '2026-12-16'],
  ])('weekday %s → next occurrence', (raw, want) => expect(parsePlanDate(raw, TODAY)).toBe(want));

  it.each([
    ['15 jan', '2027-01-15'],
    ['15 Jan', '2027-01-15'],
    ['15. Januar', '2027-01-15'],
    ['15 januar 2028', '2028-01-15'],
    ['24 dec', '2026-12-24'],
    ['9 dez', '2026-12-09'],
    ['8 dec', '2027-12-08'],
    ['3 märz', '2027-03-03'],
    ['1 okt', '2027-10-01'],
    ['15.1.', '2027-01-15'],
    ['15.01.2027', '2027-01-15'],
    ['2027-01-15', '2027-01-15'],
  ])('date %s', (raw, want) => expect(parsePlanDate(raw, TODAY)).toBe(want));

  it.each(['31 feb', '2026-02-30', 'someday', '15 foo', '', '32.1.'])('rejects %s', (raw) =>
    expect(parsePlanDate(raw, TODAY)).toBeNull(),
  );

  it('handles leap years for 29 feb', () => {
    expect(parsePlanDate('29 feb', TODAY)).toBe('2028-02-29');
  });
});

describe('extractTags', () => {
  it('finds unicode tags, lower-cased and unique', () => {
    expect(extractTags('Renew #Vodacom cert #aws #AWS #büro')).toEqual(['vodacom', 'aws', 'büro']);
  });

  it('ignores numbers, URLs fragments and mid-word hashes', () => {
    expect(extractTags('Issue #123 see https://x.dev/#anchor and C#sharp')).toEqual([]);
    expect(extractTags('#k8s-upgrade')).toEqual(['k8s-upgrade']);
  });
});

describe('parseInputLine', () => {
  it('plain text is a task with no syntax', () => {
    expect(parseInputLine('Book winter tyre change', 'task', TODAY)).toEqual({
      body: 'Book winter tyre change',
      tags: [],
      plannedDay: null,
      someday: false,
      plannedRaw: null,
      time: null,
      important: false,
    });
  });

  it('extracts >date, keeps #tags in the body, trailing ! = important', () => {
    const p = parseInputLine('Renew #vodacom cert >fri !', 'task', TODAY);
    expect(p).toMatchObject({
      body: 'Renew #vodacom cert',
      tags: ['vodacom'],
      plannedDay: '2026-12-11',
      plannedRaw: '>fri',
      important: true,
    });
  });

  it('supports multi-word dates in the middle', () => {
    const p = parseInputLine('Call >15 jan about VAT', 'task', TODAY);
    expect(p.body).toBe('Call about VAT');
    expect(p.plannedDay).toBe('2027-01-15');
  });

  it('falls back to the single-token date when the second word is not a month', () => {
    const p = parseInputLine('Call >15.1. accountant', 'task', TODAY);
    expect(p.body).toBe('Call accountant');
    expect(p.plannedDay).toBe('2027-01-15');
  });

  it('leaves unparseable > text alone', () => {
    const p = parseInputLine('Check a > b and >sometime', 'task', TODAY);
    expect(p.body).toBe('Check a > b and >sometime');
    expect(p.plannedDay).toBeNull();
    expect(p.someday).toBe(false);
  });

  it('>someday / >irgendwann send a task to Someday (no day)', () => {
    expect(parseInputLine('Sort photos >someday #home', 'task', TODAY)).toMatchObject({
      body: 'Sort photos #home',
      plannedDay: null,
      someday: true,
      plannedRaw: '>someday',
    });
    expect(parseInputLine('Keller aufräumen >Irgendwann !', 'task', TODAY)).toMatchObject({
      body: 'Keller aufräumen',
      someday: true,
      plannedRaw: '>Irgendwann',
      important: true,
    });
    expect(parseInputLine('Idea >someday', 'note', TODAY).someday).toBe(false);
  });

  it('only tasks get dates and importance', () => {
    const p = parseInputLine('What a day! >fri', 'note', TODAY);
    expect(p).toMatchObject({ body: 'What a day! >fri', plannedDay: null, important: false });
  });

  it('"!!" at the end is not the importance marker', () => {
    expect(parseInputLine('Wow!!', 'task', TODAY).important).toBe(false);
  });

  it('logs take a leading HH:MM', () => {
    expect(parseInputLine('9:15 Standup #aws', 'log', TODAY)).toMatchObject({
      body: 'Standup #aws',
      time: '09:15',
      tags: ['aws'],
    });
    expect(parseInputLine('25:00 nope', 'log', TODAY).time).toBeNull();
    expect(parseInputLine('19:00 Dinner', 'task', TODAY).time).toBeNull();
  });
});
