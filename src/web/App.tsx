import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { addDays } from '../shared/date';
import { DayPage, goToDay } from './components/DayPage';
import { DetailPanel } from './components/DetailPanel';
import { Sidebar } from './components/Sidebar';
import { UpcomingPage } from './components/UpcomingPage';
import { applyLocale } from './i18n';
import { useDay, useMe, useSpaces } from './lib/queries';
import { navigate, useRoute } from './lib/router';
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

  useTheme(me.data?.theme);
  useEffect(() => {
    if (me.data) applyLocale(me.data.locale);
  }, [me.data]);

  // Keyboard (SPEC §6): Alt+←/→ change day, Esc closes the panel.
  // Enter/Tab live in the input bar; Cmd/Ctrl+K arrives with search (M4).
  useEffect(() => {
    if (!today) return;
    const onKey = (e: KeyboardEvent) => {
      if (route.view === 'day' && e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const el = document.activeElement;
        const typing =
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.value !== '';
        if (typing) return; // keep macOS word-jumping (DECISIONS.md #6)
        e.preventDefault();
        goToDay(addDays(day, e.key === 'ArrowLeft' ? -1 : 1), today);
      } else if (e.key === 'Escape' && route.entry) {
        navigate({ entry: null });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [day, today, route.entry, route.view]);

  if (me.isPending) return <p className="app-status">{t('app.loading')}</p>;
  if (me.isError || !me.data) {
    return (
      <p className="app-status" role="alert">
        {t('app.error')}
      </p>
    );
  }

  const spaceList = spaces.data ?? [];
  return (
    <div className={`layout ${route.entry ? 'has-panel' : ''}`}>
      <Sidebar
        me={me.data}
        day={day}
        spaces={spaceList}
        filter={route.spaces}
        counts={dayQuery.data?.counts ?? {}}
        view={route.view}
      />
      {route.view === 'upcoming' ? (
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
          filter={route.spaces}
          selectedId={route.entry}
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
