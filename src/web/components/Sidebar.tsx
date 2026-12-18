import { CalendarRange, Inbox, Search, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Me, SpaceDto } from '../../shared/api';
import type { Day } from '../../shared/date';
import { useSomeday, useTags, useUpcoming } from '../lib/queries';
import { emptySearch, navigate, type View } from '../lib/router';
import { MiniCalendar } from './MiniCalendar';

type Props = {
  me: Me;
  day: Day;
  spaces: SpaceDto[];
  filter: string[];
  counts: Record<string, number>;
  view: View;
  /** Phone only: shown as a slide-in menu. */
  open: boolean;
  onClose: () => void;
};

export function Sidebar({ me, day, spaces, filter, counts, view, open, onClose }: Props) {
  const { t } = useTranslation();
  const upcoming = useUpcoming();
  const someday = useSomeday();
  const tags = useTags();
  const topTags = (tags.data ?? []).slice(0, 15);
  const active = spaces.filter((s) => !s.archivedAt);
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const toggle = (id: string) =>
    navigate(
      { spaces: filter.includes(id) ? filter.filter((x) => x !== id) : [...filter, id] },
      { replace: true },
    );

  return (
    <>
      {open && (
        <button
          type="button"
          className="menu-backdrop"
          aria-label={t('nav.closeMenu')}
          onClick={onClose}
        />
      )}
      <aside id="menu" className={open ? 'sidebar is-open' : 'sidebar'}>
        <h1 className="brand">{t('app.name')}</h1>
        <MiniCalendar day={day} today={me.today} />

        <div className="space-list">
          <button
            type="button"
            className={`space-item ${view === 'upcoming' ? 'is-active' : ''}`}
            aria-pressed={view === 'upcoming'}
            onClick={() => navigate({ view: 'upcoming', entry: null })}
          >
            <CalendarRange size={16} aria-hidden="true" />
            <span>{t('upcoming.title')}</span>
            <span className="count">{upcoming.data?.tasks.length ?? 0}</span>
          </button>

          <button
            type="button"
            className={`space-item ${view === 'someday' ? 'is-active' : ''}`}
            aria-pressed={view === 'someday'}
            onClick={() => navigate({ view: 'someday', entry: null })}
          >
            <Inbox size={16} aria-hidden="true" />
            <span>{t('someday.title')}</span>
            <span className="count">{someday.data?.tasks.length ?? 0}</span>
          </button>
        </div>

        <section>
          <h2 className="section-title">{t('sidebar.spaces')}</h2>
          <ul className="space-list">
            <li>
              <button
                type="button"
                className={`space-item ${filter.length === 0 ? 'is-active' : ''}`}
                aria-pressed={filter.length === 0}
                onClick={() => navigate({ spaces: [] }, { replace: true })}
              >
                <span>{t('sidebar.allSpaces')}</span>
                <span className="count">{total}</span>
              </button>
            </li>
            {active.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className={`space-item ${filter.includes(s.id) ? 'is-active' : ''}`}
                  aria-pressed={filter.includes(s.id)}
                  onClick={() => toggle(s.id)}
                >
                  <span className={`dot dot--${s.colour}`} aria-hidden="true" />
                  <span>{s.name}</span>
                  <span className="count">{counts[s.id] ?? 0}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="section-title">{t('sidebar.tags')}</h2>
          {topTags.length === 0 ? (
            <p className="muted small">{t('sidebar.noTags')}</p>
          ) : (
            <ul className="tag-list">
              {topTags.map((tag) => (
                <li key={tag.name}>
                  <a
                    className="tag"
                    href={`/search?tags=${encodeURIComponent(tag.name)}`}
                    data-tag={tag.name}
                  >
                    #{tag.name}
                  </a>
                </li>
              ))}
            </ul>
          )}
        </section>

        <button
          type="button"
          className={`search-button ${view === 'search' ? 'is-active' : ''}`}
          onClick={() => navigate({ view: 'search', entry: null, search: emptySearch })}
        >
          <Search size={16} aria-hidden="true" />
          <span>{t('sidebar.search')}</span>
          <kbd>⌘K</kbd>
        </button>

        <button
          type="button"
          className={`space-item ${view === 'settings' ? 'is-active' : ''}`}
          aria-pressed={view === 'settings'}
          onClick={() => navigate({ view: 'settings', entry: null })}
        >
          <Settings size={16} aria-hidden="true" />
          <span>{t('settings.title')}</span>
        </button>
      </aside>
    </>
  );
}
