import { describe, expect, it } from 'vitest';
import { degrees, weatherKind } from '../../src/shared/weather';

describe('weatherKind', () => {
  it.each([
    [0, 'clear'],
    [1, 'mostlyClear'],
    [2, 'partlyCloudy'],
    [3, 'overcast'],
    [45, 'fog'],
    [53, 'drizzle'],
    [57, 'freezingDrizzle'],
    [61, 'rain'],
    [65, 'rain'],
    [67, 'freezingRain'],
    [73, 'snow'],
    [81, 'showers'],
    [86, 'snowShowers'],
    [95, 'thunder'],
    [99, 'thunderHail'],
    [42, 'overcast'],
  ])('%i → %s', (code, kind) => expect(weatherKind(code)).toBe(kind));
});

describe('degrees', () => {
  it('rounds to whole degrees, with a real minus sign', () => {
    expect(degrees(2.6)).toBe('3°');
    expect(degrees(-4.6)).toBe('\u22125°');
    expect(degrees(-0.4)).toBe('0°');
  });
});
