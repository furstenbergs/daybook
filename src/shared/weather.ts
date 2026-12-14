// Weather (v2, first slice): types shared by Worker and web, and the mapping
// of WMO weather codes (as used by Open-Meteo) to a small set of kinds that
// have an icon and a translated description.

export type WeatherPlace = {
  name: string;
  /** Region/canton, for telling places with the same name apart. */
  admin1: string | null;
  country: string | null;
  /** Rounded to 2 decimals (about 1 km). */
  latitude: number;
  longitude: number;
};

export type WeatherHour = {
  /** Local "HH:MM". */
  time: string;
  temp: number;
  code: number;
  /** Chance of precipitation in %, if known. */
  precipProb: number | null;
};

export type WeatherDto = {
  day: string;
  place: string;
  daily: {
    code: number;
    min: number;
    max: number;
    /** Precipitation in mm. */
    precip: number;
    precipProb: number | null;
  };
  hourly: WeatherHour[];
  capturedAt: string;
  /** True once the day is over and its values were fetched one last time. */
  final: boolean;
};

export const WEATHER_KINDS = [
  'clear',
  'mostlyClear',
  'partlyCloudy',
  'overcast',
  'fog',
  'drizzle',
  'freezingDrizzle',
  'rain',
  'freezingRain',
  'snow',
  'showers',
  'snowShowers',
  'thunder',
  'thunderHail',
] as const;
export type WeatherKind = (typeof WEATHER_KINDS)[number];

/** WMO code → kind (https://open-meteo.com/en/docs, "WMO Weather interpretation codes"). */
export function weatherKind(code: number): WeatherKind {
  if (code === 0) return 'clear';
  if (code === 1) return 'mostlyClear';
  if (code === 2) return 'partlyCloudy';
  if (code === 3) return 'overcast';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 55) return 'drizzle';
  if (code === 56 || code === 57) return 'freezingDrizzle';
  if (code >= 61 && code <= 65) return 'rain';
  if (code === 66 || code === 67) return 'freezingRain';
  if (code >= 71 && code <= 77) return 'snow';
  if (code >= 80 && code <= 82) return 'showers';
  if (code === 85 || code === 86) return 'snowShowers';
  if (code === 95) return 'thunder';
  if (code === 96 || code === 99) return 'thunderHail';
  return 'overcast';
}

/**
 * Whole degrees with a real minus sign ("−4°"), so a negative never looks like
 * a dash. -0.4 rounds to "0°", not "−0°".
 */
export function degrees(t: number): string {
  const n = Math.round(t);
  return `${n < 0 ? '\u2212' : ''}${Math.abs(n)}°`;
}
