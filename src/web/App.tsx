import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays, rangeContaining } from '../shared/date';
import { DayPage, goToDay } from './components/DayPage';
import { DetailPanel } from './components/DetailPanel';
import { FOCUS_SEARCH, SearchPage } from './components/SearchPage';
import { SettingsPage } from './components/SettingsPage';
import { Sidebar } from './components/Sidebar';
import { SomedayPage } from './components/SomedayPage';
import { UpcomingPage } from './components/UpcomingPage';
import { applyLocale } from './i18n';
import { useDay, useMe, useSpaces } from './lib/queries';
import { emptySearch, navigate, useRoute } from './lib/router';
import { useTheme } from './lib/theme';
import { useToast } from './lib/toast';

export function App() {
  const { t } = useTranslation();
  const me = useMe();
  const route = useRoute();
  const spaces = useSpaces();
  const toast = useToast();
  const today = me.data?.today;
  const day = route.day ?? today ?? '';
  const dayQuery = useDay(day);
  // Phone: the sidebar opens as a slide-in menu; any navigation closes it.
  const [menuOpen, setMenuOpen] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: close on every route change
  useEffect(() => setMenuOpen(false), [route]);

  useTheme(me.data?.theme);
  useEffect(() => {
    if (me.data) applyLocale(me.data.locale);
  }, [me.data]);

  // Clicks inside rendered Markdown: #tag links open a tag search; code
  // blocks' copy buttons copy their code. Handled once here, not per entry.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const el = e.target as HTMLElement;
      const tag = el.closest<HTMLElement>('a[data-tag]');
      if (tag && !e.metaKey && !e.ctrlKey && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        navigate({
          view: 'search',
          entry: null,
          search: { ...emptySearch, tags: [tag.dataset.tag as string] },
        });
        return;
      }
      const copy = el.closest<HTMLButtonElement>('button[data-copy]');
      if (copy) {
        e.preventDefault();
        e.stopPropagation();
        const code = copy.parentElement?.querySelector('code')?.textContent ?? '';
        void navigator.clipboard?.writeText(code).then(() => {
          const label = copy.textContent;
          copy.textContent = t('code.copied');
          setTimeout(() => {
            copy.textContent = label;
          }, 1500);
        });
      }
    };
    // Capture phase: before row click handlers open the detail panel.
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [t]);

  // Keyboard (SPEC §6): Cmd/Ctrl+K search, Alt+←/→ change day, Esc closes the
  // panel. Enter and Tab/Shift+Tab live in the input bar.
  useEffect(() => {
    if (!today) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (route.view === 'search') window.dispatchEvent(new Event(FOCUS_SEARCH));
        else navigate({ view: 'search', entry: null, search: emptySearch });
        return;
      }
      if (route.view === 'day' && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const el = document.activeElement;
        const typing =
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value !== '';
        if (typing) return; // keep macOS word-jumping (DECISIONS.md #6)
        e.preventDefault();
        goToDay(addDays(day, e.key === 'ArrowLeft' ? -1 : 1), today);
      } else if (e.key === 'Escape' && menuOpen) {
        setMenuOpen(false);
      } else if (e.key === 'Escape' && route.entry) {
        navigate({ entry: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [day, today, route.entry, route.view, menuOpen]);

  if (me.isPending) return <p className="app-status">{t('app.loading')}</p>;
  if (me.isError || !me.data) {
    return (
      <p className="app-status" role="alert">
        {t('app.error')}
      </p>
    );
  }

  const spaceList = spaces.data ?? [];
  const isDayView = !['settings', 'search', 'someday', 'upcoming'].includes(route.view);
  const leave = isDayView ? rangeContaining(day, me.data.leave) : null;
  const workIds = spaceList.filter((s) => s.work).map((s) => s.id);
  // Never hide every space: with only work spaces there is nothing else to show.
  const canHide = spaceList.some((s) => !s.work && !s.archivedAt && s.role !== 'viewer');
  const hidden = leave && canHide ? workIds : [];
  const visibleSpaces = spaceList.filter((s) => !hidden.includes(s.id));
  const counts = Object.fromEntries(
    Object.entries(dayQuery.data?.counts ?? {}).filter(([id]) => !hidden.includes(id)),
  );
  return (
    <div className={`layout ${route.entry ? 'has-panel' : ''}`}>
      <Sidebar
        me={me.data}
        day={day}
        spaces={visibleSpaces}
        filter={route.spaces}
        counts={counts}
        view={route.view}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
      />
      {route.view === 'settings' ? (
        <SettingsPage me={me.data} spaces={spaceList} />
      ) : route.view === 'search' ? (
        <SearchPage me={me.data} spaces={spaceList} filter={route.spaces} search={route.search} />
      ) : route.view === 'someday' ? (
        <SomedayPage
          me={me.data}
          spaces={spaceList}
          filter={route.spaces}
          selectedId={route.entry}
        />
      ) : route.view === 'upcoming' ? (
        <UpcomingPage
          me={me.data}
          spaces={spaceList}
          filter={route.spaces}
          selectedId={route.entry}
        />
      ) : (
        <DayPage
          me={me.data}
          day={day}
          data={dayQuery.data}
          spaces={spaceList}
          hidden={hidden}
          filter={route.spaces}
          selectedId={route.entry}
          onOpenMenu={() => setMenuOpen(true)}
        />
      )}
      {route.entry && (
        <DetailPanel key={route.entry} id={route.entry} me={me.data} day={day} spaces={spaceList} />
      )}
      <div className="toast" role="status" aria-live="polite">
        {toast}
      </div>
    </div>
  );
}
