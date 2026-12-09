import { describe, expect, it } from 'vitest';
import { tempRange, weatherKind } from '../../src/shared/weather';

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

describe('tempRange', () => {
  it('rounds to whole degrees', () => {
    expect(tempRange(2.6, 7.4)).toBe('3° – 7°');
    expect(tempRange(-4.5, -0.4)).toBe('-4° – 0°');
  });
});
