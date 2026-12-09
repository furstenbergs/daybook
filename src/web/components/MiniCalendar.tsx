import { useTranslation } from 'react-i18next';
import { type Day, formatDay, isoWeek, monthGrid } from '../../shared/date';

/** Month grid with today highlighted. Navigation arrives in M2. */
export function MiniCalendar({ day, today }: { day: Day; today: Day }) {
  const { t, i18n } = useTranslation();
  const weeks = monthGrid(day);
  // 2024-01-01 is a Monday: label the columns Mon..Sun in the UI language.
  const weekdays = Array.from({ length: 7 }, (_, i) =>
    formatDay(`2024-01-0${i + 1}`, i18n.language, { weekday: 'narrow' }),
  );

  return (
    <section
      className="mini-cal"
      aria-label={formatDay(day, i18n.language, { month: 'long', year: 'numeric' })}
    >
      <header className="mini-cal__head">
        <span className="mini-cal__title">
          {formatDay(day, i18n.language, { month: 'long', year: 'numeric' })}
        </span>
        <span className="muted">{t('day.weekShort', { week: isoWeek(day).week })}</span>
      </header>
      <table className="mini-cal__grid">
        <thead>
          <tr>
            {weekdays.map((w, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed 7 columns
              <th key={i} scope="col">
                {w}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week.find(Boolean) ?? ''}>
              {week.map((d, i) => (
                <td key={d ?? `pad-${i}`}>
                  {d && (
                    <span
                      className={d === today ? 'mini-cal__day is-today' : 'mini-cal__day'}
                      aria-current={d === today ? 'date' : undefined}
                    >
                      {Number(d.slice(8))}
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
