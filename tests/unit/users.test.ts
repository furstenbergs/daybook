import { describe, expect, it } from 'vitest';
import { localeFromAcceptLanguage, parseDefaultSpaces } from '../../src/worker/repo/users';

describe('parseDefaultSpaces', () => {
  it('parses name:colour pairs', () => {
    expect(parseDefaultSpaces('Work:blue, Personal:green,Family:orange')).toEqual([
      { name: 'Work', colour: 'blue' },
      { name: 'Personal', colour: 'green' },
      { name: 'Family', colour: 'orange' },
    ]);
  });

  it('drops invalid entries and falls back when empty', () => {
    expect(parseDefaultSpaces('Work:neon')).toEqual([
      { name: 'Work', colour: 'blue' },
      { name: 'Personal', colour: 'green' },
    ]);
    expect(parseDefaultSpaces(undefined)).toHaveLength(2);
  });
});

describe('localeFromAcceptLanguage', () => {
  it('picks German for de-*', () => {
    expect(localeFromAcceptLanguage('de-CH,de;q=0.9,en;q=0.8')).toBe('de');
    expect(localeFromAcceptLanguage('en-GB,de;q=0.5')).toBe('en');
    expect(localeFromAcceptLanguage(undefined)).toBe('en');
  });
});
