import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { type Day, formatDay, isoWeek } from '../../shared/date';
import { useSpaces } from '../lib/queries';
import { InputBar } from './InputBar';

export function DayPage({ day, today }: { day: Day; today: Day }) {
  const { t, i18n } = useTranslation();
  const spaces = useSpaces();
  const lang = i18n.language;
  const { year, week } = isoWeek(day);

  return (
    <main className="day">
      <nav className="day-nav" aria-label={t('nav.today')}>
        {/* Day navigation is wired up in M2. */}
        <button type="button" className="icon-button" aria-label={t('nav.previousDay')}>
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <button type="button" className="icon-button" aria-label={t('nav.nextDay')}>
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        <button type="button" className="button day-nav__today">
          {t('nav.today')}
        </button>
      </nav>

      <header className="day-head">
        <h1 className="day-title">
          <span className="only-wide">
            {formatDay(day, lang, { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
          <span className="only-narrow">
            {formatDay(day, lang, { weekday: 'long', day: 'numeric', month: 'short' })}
          </span>
        </h1>
        <p className="day-sub muted">
          <span className="only-wide">{t('day.yearWeek', { year, week })}</span>
          <span className="only-narrow">
            {day === today ? t('day.todayWeek', { week }) : t('day.yearWeek', { year, week })}
          </span>
        </p>
      </header>

      {/* Snapshot strip (weather, calendar…) is v2: placeholder slot. */}
      <div className="snapshot-strip" />

      <div className="space-filter only-narrow">
        <button type="button" className="chip is-selected" aria-pressed="true">
          {t('sidebar.allSpaces')}
        </button>
        {spaces.data
          ?.filter((s) => !s.archivedAt)
          .map((s) => (
            <button key={s.id} type="button" className="chip">
              {s.name}
            </button>
          ))}
      </div>

      <InputBar />

      <section className="day-section">
        <h2 className="section-title">{t('sections.today', { count: 0, done: 0 })}</h2>
        <p className="empty">{t('empty.today')}</p>
      </section>

      <section className="day-section">
        <h2 className="section-title">{t('sections.notesLog')}</h2>
        <p className="empty">{t('empty.notes')}</p>
      </section>
    </main>
  );
}
