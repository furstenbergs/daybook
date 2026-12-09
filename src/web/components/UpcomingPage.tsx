import { ChevronLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { EntryDto, Me, SpaceDto } from '../../shared/api';
import { formatDay } from '../../shared/date';
import { useRelativeDay } from '../lib/format';
import { useMoveEntry, useUpcoming } from '../lib/queries';
import { navigate } from '../lib/router';
import { type TaskCtx, TaskList } from './TaskRow';

/** Everything planned for the next 30 days, grouped by date (SPEC T-11). */
export function UpcomingPage({
  me,
  spaces,
  filter,
  selectedId,
}: {
  me: Me;
  spaces: SpaceDto[];
  filter: string[];
  selectedId: string | null;
}) {
  const { t, i18n } = useTranslation();
  const upcoming = useUpcoming();
  const move = useMoveEntry();
  const relDay = useRelativeDay(me.today);
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));

  const tasks = (upcoming.data?.tasks ?? []).filter(
    (e) => filter.length === 0 || filter.includes(e.spaceId),
  );
  const groups = new Map<string, EntryDto[]>();
  for (const task of tasks) {
    const day = task.plannedDay as string;
    groups.set(day, [...(groups.get(day) ?? []), task]);
  }

  const ctxFor = (day: string): TaskCtx => ({
    spaces: spaceMap,
    day,
    today: me.today,
    timezone: me.timezone,
    selectedId,
    onReorder: (id, afterId, beforeId) =>
      move.mutate({ id, move: { parentId: null, afterId, beforeId } }),
  });

  return (
    <main className="day upcoming">
      <nav className="day-nav" aria-label={t('nav.dayNavigation')}>
        <button
          type="button"
          className="button"
          onClick={() => navigate({ view: 'day', day: null, entry: null })}
        >
          <ChevronLeft size={18} aria-hidden="true" />
          {t('nav.today')}
        </button>
      </nav>
      <header className="day-head">
        <h1 className="day-title">{t('upcoming.title')}</h1>
        <p className="day-sub muted">{t('upcoming.subtitle')}</p>
      </header>

      {upcoming.isPending && <p className="muted">{t('app.loading')}</p>}
      {upcoming.data && groups.size === 0 && <p className="empty">{t('upcoming.empty')}</p>}
      {[...groups].map(([day, list]) => (
        <section key={day} className="day-section">
          <h2 className="section-title">
            <button
              type="button"
              className="link-button upcoming__day"
              onClick={() => navigate({ view: 'day', day, entry: null })}
            >
              {relDay(day)}
              {relDay(day) !==
                formatDay(day, i18n.language, {
                  weekday: 'short',
                  day: 'numeric',
                  month: 'short',
                }) &&
                ` · ${formatDay(day, i18n.language, { weekday: 'short', day: 'numeric', month: 'short' })}`}
            </button>
          </h2>
          <TaskList tasks={list} ctx={ctxFor(day)} />
        </section>
      ))}
    </main>
  );
}
