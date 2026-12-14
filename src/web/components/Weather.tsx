import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudHail,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudSunRain,
  type LucideIcon,
  Snowflake,
  Sun,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { degrees, type WeatherKind, weatherKind } from '../../shared/weather';
import { useWeather } from '../lib/queries';

const ICONS: Record<WeatherKind, LucideIcon> = {
  clear: Sun,
  mostlyClear: Sun,
  partlyCloudy: CloudSun,
  overcast: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  freezingDrizzle: CloudDrizzle,
  rain: CloudRain,
  freezingRain: CloudHail,
  snow: CloudSnow,
  showers: CloudSunRain,
  snowShowers: Snowflake,
  thunder: CloudLightning,
  thunderHail: CloudLightning,
};

export function WeatherIcon({ code, size = 16 }: { code: number; size?: number }) {
  const Icon = ICONS[weatherKind(code)];
  return <Icon size={size} aria-hidden="true" />;
}

/**
 * Weather chip for the day's snapshot strip (SPEC DP-3), with the day by hour
 * on tap. Renders nothing when there is no weather (no place, future day,
 * nothing recorded).
 */
export function WeatherChip({
  day,
  today,
  enabled,
}: {
  day: string;
  today: string;
  enabled: boolean;
}) {
  const { t } = useTranslation();
  const weather = useWeather(day, enabled && day <= today);
  const [open, setOpen] = useState(false);
  const nowRef = useRef<HTMLLIElement>(null);
  const w = weather.data;

  // Close when the day changes; scroll the current hour into view when opened.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset per day
  useEffect(() => setOpen(false), [day]);
  useEffect(() => {
    // Scroll only the hour list (scrollIntoView would also move the page).
    const li = nowRef.current;
    const list = li?.parentElement;
    if (open && li && list) {
      list.scrollLeft = li.offsetLeft - list.offsetLeft - (list.clientWidth - li.clientWidth) / 2;
    }
  }, [open]);

  // `enabled` too: a disabled query still holds its last value.
  if (!w || !enabled) return null;
  const description = t(`weather.kind.${weatherKind(w.daily.code)}`);
  const range = t('weather.range', { min: degrees(w.daily.min), max: degrees(w.daily.max) });
  const summary = `${range}, ${description}`;
  const currentHour =
    day === today ? `${new Date().getHours().toString().padStart(2, '0')}:00` : null;

  return (
    <div className="weather">
      <button
        type="button"
        className="chip weather__chip"
        aria-expanded={open}
        aria-controls="weather-hours"
        title={t('weather.showHours')}
        onClick={() => setOpen((o) => !o)}
      >
        <WeatherIcon code={w.daily.code} />
        {summary}
      </button>
      {open && (
        <section id="weather-hours" className="weather__hours" aria-label={t('weather.byHour')}>
          <ul>
            {w.hourly.map((h) => (
              <li
                key={h.time}
                ref={h.time === currentHour ? nowRef : undefined}
                className={h.time === currentHour ? 'is-now' : undefined}
              >
                <span className="weather__time">{h.time.slice(0, 2)}</span>
                <span className="visually-hidden">{t(`weather.kind.${weatherKind(h.code)}`)}</span>
                <WeatherIcon code={h.code} size={18} />
                <span className="weather__temp">{degrees(h.temp)}</span>
                <span className="weather__rain">
                  {h.precipProb !== null && h.precipProb >= 10 ? `${h.precipProb}%` : ''}
                </span>
              </li>
            ))}
          </ul>
          <p className="weather__meta muted">
            {w.place}
            {w.daily.precip > 0
              ? ` · ${t('weather.precip', { mm: w.daily.precip.toFixed(1) })}`
              : ''}
            {' · '}
            <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
              {t('weather.attribution')}
            </a>
          </p>
        </section>
      )}
    </div>
  );
}
