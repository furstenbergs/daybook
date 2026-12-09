import { describe, expect, it } from 'vitest';
import { parseSearch, toFtsQuery } from '../../src/shared/search';

describe('parseSearch', () => {
  it('splits words and #tags', () => {
    expect(parseSearch('  RDS snapshots #aws #AWS ')).toEqual({
      terms: ['RDS', 'snapshots'],
      tags: ['aws'],
    });
  });

  it('drops quotes and punctuation-only words', () => {
    expect(parseSearch('"cert" - ( ) * müller')).toEqual({ terms: ['cert', 'müller'], tags: [] });
  });
});

describe('toFtsQuery', () => {
  it('quotes every word and prefix-matches the last', () => {
    expect(toFtsQuery(['rds'])).toBe('"rds"*');
    expect(toFtsQuery(['renew', 'cert'])).toBe('"renew" "cert"*');
  });

  it('treats FTS operators as text', () => {
    expect(toFtsQuery(['NOT', 'OR', 'NEAR(a'])).toBe('"NOT" "OR" "NEAR(a"*');
    expect(toFtsQuery(['a)'])).toBe('"a)"');
  });

  it('returns null without terms', () => {
    expect(toFtsQuery([])).toBeNull();
  });
});
