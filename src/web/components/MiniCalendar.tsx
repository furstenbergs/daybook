import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, type Day, formatDay, isoWeek, monthGrid } from '../../shared/date';
import { navigate } from '../lib/router';

/** Month grid: today highlighted, the open day outlined, any day clickable (SPEC DP-2). */
export function MiniCalendar({ day, today }: { day: Day; today: Day }) {
  const { t, i18n } = useTranslation();
  const [month, setMonth] = useState(day.slice(0, 7));
  useEffect(() => setMonth(day.slice(0, 7)), [day]);

  const first = `${month}-01`;
  const weeks = monthGrid(first);
  const shift = (n: number) => {
    const d = new Date(`${first}T12:00:00Z`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(d.toISOString().slice(0, 7));
  };
  // 2024-01-01 is a Monday: label the columns Mon..Sun in the UI language.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    formatDay(addDays('2024-01-01', i), i18n.language, { weekday: 'narrow' }),
  );
  const title = formatDay(first, i18n.language, { month: 'long', year: 'numeric' });

  return (
    <section className="mini-cal" aria-label={title}>
      <header className="mini-cal__head">
        <span className="mini-cal__title">{title}</span>
        <span className="mini-cal__nav">
          <button
            type="button"
            className="icon-button icon-button--small"
            onClick={() => shift(-1)}
            aria-label={t('nav.previousMonth')}
          >
            <ChevronLeft size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button icon-button--small"
            onClick={() => shift(1)}
            aria-label={t('nav.nextMonth')}
          >
            <ChevronRight size={16} aria-hidden="true" />
          </button>
        </span>
      </header>
      <table className="mini-cal__grid">
        <thead>
          <tr>
            <th scope="col" className="mini-cal__wk">
              <span className="visually-hidden">{t('day.weekShort', { week: '' })}</span>
            </th>
            {weekdays.map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed 7 columns
              <th key={i} scope="col">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => {
            const any = week.find(Boolean) as Day;
            return (
              <tr key={any}>
                <td className="mini-cal__wk">{isoWeek(any).week}</td>
                {week.map((d, i) => (
                  <td key={d ?? `pad-${i}`}>
                    {d && (
                      <button
                        type="button"
                        className={[
                          'mini-cal__day',
                          d === today ? 'is-today' : '',
                          d === day && d !== today ? 'is-open' : '',
                        ].join(' ')}
                        aria-current={d === today ? 'date' : undefined}
                        aria-pressed={d === day}
                        aria-label={formatDay(d, i18n.language, {
                          weekday: 'long',
                          day: 'numeric',
                          month: 'long',
                        })}
                        onClick={() =>
                          navigate({ view: 'day', day: d === today ? null : d, entry: null })
                        }
                      >
                        {Number(d.slice(8))}
                      </button>
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}
