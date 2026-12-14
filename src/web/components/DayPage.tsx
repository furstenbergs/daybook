import {
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Inbox,
  Plus,
  Search,
  Settings,
  TreePalm,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DayDto, EntryDto, LeaveDto, Me, SpaceDto } from '../../shared/api';
import type { EntryType } from '../../shared/constants';
import { addDays, type Day, formatDay, isoWeek } from '../../shared/date';
import { useMoveEntry, useSomeday, useUpcoming } from '../lib/queries';
import { emptySearch, navigate } from '../lib/router';
import { allRoots, findEntry } from '../lib/tree';
import { Composer } from './Composer';
import { NoteRow } from './NoteRow';
import { type TaskCtx, TaskList } from './TaskRow';
import { WeatherChip } from './Weather';

type Props = {
  me: Me;
  day: Day;
  data: DayDto | undefined;
  spaces: SpaceDto[];
  /** Spaces hidden on this page (work spaces during leave). */
  hidden: string[];
  /** The leave period this day is in, when there are work spaces to hide. */
  leave: LeaveDto | null;
  showWork: boolean;
  onToggleWork: () => void;
  filter: string[];
  selectedId: string | null;
};

export function goToDay(day: Day, today: Day) {
  navigate({ view: 'day', day: day === today ? null : day, entry: null });
}

export function DayPage({
  me,
  day,
  data,
  spaces,
  hidden,
  leave,
  showWork,
  onToggleWork,
  filter,
  selectedId,
}: Props) {
  const { t, i18n } = useTranslation();
  const move = useMoveEntry();
  const lang = i18n.language;
  const { year, week } = isoWeek(day);
  const today = me.today;
  const isToday = day === today;

  const inFilter = (e: EntryDto) =>
    !hidden.includes(e.spaceId) && (filter.length === 0 || filter.includes(e.spaceId));
  const visibleSpaces = spaces.filter((s) => !hidden.includes(s.id));
  const carried = data?.carried.filter(inFilter) ?? [];
  const tasks = data?.tasks.filter(inFilter) ?? [];
  const departed = data?.departed.filter(inFilter) ?? [];
  const upcoming = useUpcoming();
  const upcomingCount = upcoming.data?.tasks.filter(inFilter).length ?? 0;
  const someday = useSomeday();
  const somedayCount = someday.data?.tasks.filter(inFilter).length ?? 0;
  const notes = data?.notes.filter(inFilter) ?? [];
  const done = tasks.filter((x) => x.status === 'done').length;
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));

  const ctx: TaskCtx = {
    spaces: spaceMap,
    day,
    today,
    timezone: me.timezone,
    selectedId,
    onReorder: (id, afterId, beforeId) => {
      const entry = data && findEntry(allRoots(data), id);
      move.mutate({
        id,
        move: { parentId: entry?.parentId ?? null, afterId, beforeId },
        afterIdForCache: afterId,
      });
    },
  };

  // Opened from search (or a link): bring the entry into view.
  useEffect(() => {
    if (!selectedId || !data) return;
    const el = document.querySelector(
      `[data-sort-id="${selectedId}"], [data-entry-id="${selectedId}"]`,
    );
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [selectedId, data]);

  // Which in-place editor is open (none when the page opens). Closed on day change.
  const [composing, setComposing] = useState<EntryType | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close when the day changes
  useEffect(() => setComposing(null), [day]);
  const composer = (kind: EntryType) => (
    <Composer
      kind={kind}
      day={day}
      today={today}
      timezone={me.timezone}
      spaces={visibleSpaces}
      filter={filter}
      onClose={() => setComposing(null)}
    />
  );
  const newButton = (kind: EntryType) => (
    <button type="button" className="new-button" onClick={() => setComposing(kind)}>
      <Plus size={16} aria-hidden="true" />
      {t(`composer.new.${kind}`)}
    </button>
  );

  return (
    <main className="day">
      <nav className="day-nav" aria-label={t('nav.dayNavigation')}>
        <button
          type="button"
          className="icon-button"
          aria-label={t('nav.previousDay')}
          onClick={() => goToDay(addDays(day, -1), today)}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label={t('nav.nextDay')}
          onClick={() => goToDay(addDays(day, 1), today)}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="button day-nav__today"
          disabled={isToday}
          onClick={() => goToDay(today, today)}
        >
          {t('nav.today')}
        </button>
      </nav>

      <header className="day-head">
        <h1 className="day-title">
          <span className="only-wide">
            {formatDay(day, lang, { weekday: 'long', day: 'numeric', month: 'long' })}
          </span>
          <button
            type="button"
            className="only-narrow day-title__button"
            onClick={() => goToDay(today, today)}
            disabled={isToday}
          >
            {formatDay(day, lang, { weekday: 'long', day: 'numeric', month: 'short' })}
          </button>
        </h1>
        {/* Year · week, then the day's snapshots (SPEC DP-3: weather now, more later)
            on the same line; the hourly weather opens full width below. */}
        <div className="day-sub muted">
          <span className="only-wide">{t('day.yearWeek', { year, week })}</span>
          <span className="only-narrow">
            {isToday ? t('day.todayWeek', { week }) : t('day.yearWeek', { year, week })}
          </span>
          <WeatherChip day={day} today={today} enabled={me.weatherPlace !== null} />
        </div>
      </header>

      {leave && (
        <div className="leave-banner">
          <TreePalm size={16} aria-hidden="true" />
          <span>
            {t('leave.banner', {
              end: formatDay(leave.endDay, lang, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              }),
            })}{' '}
            <span className="muted">{showWork ? t('leave.workShown') : t('leave.workHidden')}</span>
          </span>
          <button type="button" className="button" aria-pressed={showWork} onClick={onToggleWork}>
            {showWork ? (
              <EyeOff size={16} aria-hidden="true" />
            ) : (
              <Eye size={16} aria-hidden="true" />
            )}
            {showWork ? t('leave.hideWork') : t('leave.showWork')}
          </button>
        </div>
      )}

      <div className="space-filter only-narrow">
        <button
          type="button"
          className="chip"
          aria-label={t('search.title')}
          onClick={() => navigate({ view: 'search', entry: null, search: emptySearch })}
        >
          <Search size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="chip"
          aria-label={t('settings.title')}
          onClick={() => navigate({ view: 'settings', entry: null })}
        >
          <Settings size={16} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={filter.length === 0 ? 'chip is-selected' : 'chip'}
          aria-pressed={filter.length === 0}
          onClick={() => navigate({ spaces: [] }, { replace: true })}
        >
          {t('sidebar.allSpaces')}
        </button>
        {visibleSpaces
          .filter((s) => !s.archivedAt)
          .map((s) => {
            const on = filter.includes(s.id);
            return (
              <button
                key={s.id}
                type="button"
                className={on ? 'chip is-selected' : 'chip'}
                aria-pressed={on}
                onClick={() =>
                  navigate(
                    { spaces: on ? filter.filter((x) => x !== s.id) : [...filter, s.id] },
                    { replace: true },
                  )
                }
              >
                {s.name}
              </button>
            );
          })}
      </div>

      {carried.length > 0 && (
        <section className="day-section">
          <h2 className="section-title">{t('sections.carried', { count: carried.length })}</h2>
          <TaskList tasks={carried} ctx={ctx} />
        </section>
      )}

      <section className="day-section">
        <h2 className="section-title">
          {isToday
            ? t('sections.today', { count: tasks.length, done })
            : t('sections.tasks', { count: tasks.length, done })}
        </h2>
        {data && tasks.length + carried.length + departed.length === 0 && (
          <p className="empty">{t('empty.today')}</p>
        )}
        {tasks.length > 0 && <TaskList tasks={tasks} ctx={ctx} />}
        {departed.length > 0 && (
          <div className="departed">
            <h3 className="visually-hidden">{t('sections.departed')}</h3>
            <TaskList tasks={departed} ctx={ctx} />
          </div>
        )}
        {composing === 'task' ? composer('task') : newButton('task')}
        {tasks.length + carried.length > 0 && (
          <p className="swipe-hint only-narrow">{t('task.swipeHint')}</p>
        )}
        {isToday && upcomingCount + somedayCount > 0 && (
          <div className="day-links">
            {upcomingCount > 0 && (
              <button
                type="button"
                className="upcoming-link"
                onClick={() => navigate({ view: 'upcoming', entry: null })}
              >
                <CalendarRange size={16} aria-hidden="true" />
                {t('upcoming.link', { count: upcomingCount })}
              </button>
            )}
            {somedayCount > 0 && (
              <button
                type="button"
                className="upcoming-link"
                onClick={() => navigate({ view: 'someday', entry: null })}
              >
                <Inbox size={16} aria-hidden="true" />
                {t('someday.link', { count: somedayCount })}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="day-section">
        <h2 className="section-title">{t('sections.notesLog')}</h2>
        {data && notes.length === 0 && <p className="empty">{t('empty.notes')}</p>}
        <div className="note-list">
          {notes.map((n) => (
            <NoteRow
              key={n.id}
              entry={n}
              space={spaceMap.get(n.spaceId)}
              selected={selectedId === n.id}
            />
          ))}
        </div>
        {composing === 'note' || composing === 'log' ? (
          composer(composing)
        ) : (
          <div className="new-buttons">
            {newButton('note')}
            {newButton('log')}
          </div>
        )}
      </section>
    </main>
  );
}
