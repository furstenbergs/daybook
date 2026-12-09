import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { DayPage } from './components/DayPage';
import { Sidebar } from './components/Sidebar';
import { applyLocale } from './i18n';
import { useMe } from './lib/queries';
import { useTheme } from './lib/theme';

export function App() {
  const { t } = useTranslation();
  const me = useMe();
  useTheme(me.data?.theme);
  useEffect(() => {
    if (me.data) applyLocale(me.data.locale);
  }, [me.data]);

  if (me.isPending) return <p className="app-status">{t('app.loading')}</p>;
  if (me.isError || !me.data)
    return (
      <p className="app-status" role="alert">
        {t('app.error')}
      </p>
    );

  return (
    <div className="layout">
      <Sidebar me={me.data} day={me.data.today} />
      <DayPage day={me.data.today} today={me.data.today} />
    </div>
  );
}
