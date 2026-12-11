import { ChevronLeft, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Me, SpaceDto } from '../../shared/api';
import { useMoveEntry, useSomeday } from '../lib/queries';
import { navigate } from '../lib/router';
import { Composer } from './Composer';
import { type TaskCtx, TaskList } from './TaskRow';

/** Tasks without a day: kept, but off the daily list until picked up again. */
export function SomedayPage({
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
  const { t } = useTranslation();
  const someday = useSomeday();
  const move = useMoveEntry();
  const [composing, setComposing] = useState(false);

  const tasks = (someday.data?.tasks ?? []).filter(
    (e) => filter.length === 0 || filter.includes(e.spaceId),
  );
  const ctx: TaskCtx = {
    spaces: new Map(spaces.map((s) => [s.id, s])),
    day: me.today,
    today: me.today,
    timezone: me.timezone,
    selectedId,
    someday: true,
    onReorder: (id, afterId, beforeId) =>
      move.mutate({ id, move: { parentId: null, afterId, beforeId } }),
  };

  return (
    <main className="day someday">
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
        <h1 className="day-title">{t('someday.title')}</h1>
        <p className="day-sub muted">{t('someday.subtitle')}</p>
      </header>

      <section className="day-section">
        {someday.isPending && <p className="muted">{t('app.loading')}</p>}
        {someday.data && tasks.length === 0 && <p className="empty">{t('someday.empty')}</p>}
        {tasks.length > 0 && <TaskList tasks={tasks} ctx={ctx} />}
        {composing ? (
          <Composer
            kind="task"
            day={me.today}
            today={me.today}
            timezone={me.timezone}
            spaces={spaces}
            filter={filter}
            someday
            onClose={() => setComposing(false)}
          />
        ) : (
          <button type="button" className="new-button" onClick={() => setComposing(true)}>
            <Plus size={16} aria-hidden="true" />
            {t('composer.new.task')}
          </button>
        )}
        {tasks.length > 0 && <p className="swipe-hint only-narrow">{t('someday.swipeHint')}</p>}
      </section>
    </main>
  );
}
