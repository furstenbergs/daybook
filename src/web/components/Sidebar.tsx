import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { LOCALES, type Locale, type Me, THEMES, type Theme } from '../../shared/api';
import type { Day } from '../../shared/date';
import { usePatchMe, useSpaces } from '../lib/queries';
import { MiniCalendar } from './MiniCalendar';
import { Segmented } from './Segmented';

export function Sidebar({ me, day }: { me: Me; day: Day }) {
  const { t } = useTranslation();
  const spaces = useSpaces();
  const patchMe = usePatchMe();
  const active = spaces.data?.filter((s) => !s.archivedAt) ?? [];

  return (
    <aside className="sidebar">
      <h1 className="brand">{t('app.name')}</h1>
      <MiniCalendar day={day} today={me.today} />

      <section>
        <h2 className="section-title">{t('sidebar.spaces')}</h2>
        <ul className="space-list">
          <li>
            <button type="button" className="space-item is-active">
              <span>{t('sidebar.allSpaces')}</span>
              <span className="count">0</span>
            </button>
          </li>
          {active.map((s) => (
            <li key={s.id}>
              <button type="button" className="space-item">
                <span className={`dot dot--${s.colour}`} aria-hidden="true" />
                <span>{s.name}</span>
                <span className="count">0</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2 className="section-title">{t('sidebar.tags')}</h2>
        <p className="muted small">{t('sidebar.noTags')}</p>
      </section>

      <button type="button" className="search-button">
        <Search size={16} aria-hidden="true" />
        <span>{t('sidebar.search')}</span>
        <kbd>⌘K</kbd>
      </button>

      <section>
        <h2 className="section-title">{t('sidebar.appearance')}</h2>
        <Segmented<Theme>
          label={t('sidebar.appearance')}
          value={me.theme}
          options={THEMES.map((v) => ({ value: v, label: t(`theme.${v}`) }))}
          onChange={(theme) => patchMe.mutate({ theme })}
        />
      </section>

      <section>
        <h2 className="section-title">{t('sidebar.language')}</h2>
        <Segmented<Locale>
          label={t('sidebar.language')}
          value={me.locale}
          options={LOCALES.map((v) => ({ value: v, label: t(`language.${v}`) }))}
          onChange={(locale) => patchMe.mutate({ locale })}
        />
      </section>
    </aside>
  );
}
