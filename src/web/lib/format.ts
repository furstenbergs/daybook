import { useTranslation } from 'react-i18next';
import { addDays, type Day, formatDay, intlLocale } from '../../shared/date';

/**
 * "Today" / "Tomorrow" / "Yesterday" or a short date like "Thu 3 Dec" (year
 * added if not this year). null (a task without a day) is "Someday".
 */
export function useRelativeDay(today: Day) {
  const { t, i18n } = useTranslation();
  return (day: Day | null) => {
    if (day === null) return t('someday.title');
    if (day === today) return t('day.today');
    if (day === addDays(today, 1)) return t('day.tomorrow');
    if (day === addDays(today, -1)) return t('day.yesterday');
    const sameYear = day.slice(0, 4) === today.slice(0, 4);
    return formatDay(day, i18n.language, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    });
  };
}

/** Local time "HH:MM" of an ISO timestamp in the user's time zone. */
export function formatTime(iso: string, timeZone: string, uiLocale: string) {
  return new Intl.DateTimeFormat(intlLocale(uiLocale), {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(iso));
}
