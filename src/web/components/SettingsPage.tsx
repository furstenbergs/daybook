import { Archive, ArchiveRestore, ChevronLeft, Download, MapPin, Plus, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Me, SpaceDto } from '../../shared/api';
import {
  LOCALES,
  type Locale,
  SPACE_COLOURS,
  type SpaceColour,
  THEMES,
  type Theme,
} from '../../shared/constants';
import { addDays, type Day, formatDay } from '../../shared/date';
import type { WeatherPlace } from '../../shared/weather';
import { formatTime } from '../lib/format';
import {
  useCreateLeave,
  useCreateSpace,
  useDeleteLeave,
  useDeleteSpace,
  usePatchMe,
  usePatchSpace,
  usePlaces,
} from '../lib/queries';
import { navigate } from '../lib/router';
import { Segmented } from './Segmented';

/** Settings (SPEC M5): language, theme, time zone, spaces, export. */
export function SettingsPage({ me, spaces }: { me: Me; spaces: SpaceDto[] }) {
  const { t, i18n } = useTranslation();
  const patchMe = usePatchMe();
  const zones = useMemo(() => {
    const all = Intl.supportedValuesOf?.('timeZone') ?? [];
    return all.includes(me.timezone) ? all : [me.timezone, ...all];
  }, [me.timezone]);
  const owned = spaces.filter((s) => s.role === 'owner');
  const activeCount = spaces.filter((s) => !s.archivedAt && s.role !== 'viewer').length;

  return (
    <main className="day settings">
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
        <h1 className="day-title">{t('settings.title')}</h1>
        <p className="day-sub muted">{me.email}</p>
      </header>

      <section className="settings__section">
        <h2 className="section-title">{t('sidebar.language')}</h2>
        <Segmented<Locale>
          label={t('sidebar.language')}
          value={me.locale}
          options={LOCALES.map((v) => ({ value: v, label: t(`language.${v}`) }))}
          onChange={(locale) => patchMe.mutate({ locale })}
        />
      </section>

      <section className="settings__section">
        <h2 className="section-title">{t('sidebar.appearance')}</h2>
        <Segmented<Theme>
          label={t('sidebar.appearance')}
          value={me.theme}
          options={THEMES.map((v) => ({ value: v, label: t(`theme.${v}`) }))}
          onChange={(theme) => patchMe.mutate({ theme })}
        />
      </section>

      <section className="settings__section">
        <h2 className="section-title">{t('settings.timezone')}</h2>
        <label className="field">
          <span className="visually-hidden">{t('settings.timezone')}</span>
          <select
            value={me.timezone}
            onChange={(e) => patchMe.mutate({ timezone: e.target.value })}
          >
            {zones.map((z) => (
              <option key={z} value={z}>
                {z.replaceAll('_', ' ')}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          {t('settings.timezoneNow', {
            time: formatTime(new Date().toISOString(), me.timezone, i18n.language),
          })}
        </p>
      </section>

      <WeatherSetting me={me} />

      <WorkAndLeave me={me} />

      <section className="settings__section">
        <h2 className="section-title">{t('sidebar.spaces')}</h2>
        <ul className="space-admin">
          {owned.map((s) => (
            <SpaceRow
              key={s.id}
              space={s}
              others={spaces.filter((o) => o.id !== s.id && o.role !== 'viewer')}
              isLastActive={!s.archivedAt && activeCount <= 1}
            />
          ))}
        </ul>
        <AddSpace />
      </section>

      <section className="settings__section">
        <h2 className="section-title">{t('settings.export')}</h2>
        <p className="muted small">{t('settings.exportHelp')}</p>
        <div className="detail__chips">
          <a className="button" href="/api/export?format=md" download>
            <Download size={16} aria-hidden="true" /> {t('settings.exportMd')}
          </a>
          <a className="button" href="/api/export?format=json" download>
            <Download size={16} aria-hidden="true" /> {t('settings.exportJson')}
          </a>
        </div>
      </section>

      <section className="settings__section">
        <h2 className="section-title">{t('settings.data')}</h2>
        <p className="muted small">{t('settings.dataHelp')}</p>
      </section>
    </main>
  );
}

function ColourPicker({
  value,
  onChange,
  label,
}: {
  value: SpaceColour;
  onChange: (c: SpaceColour) => void;
  label: string;
}) {
  const { t } = useTranslation();
  return (
    <fieldset className="swatches">
      <legend className="visually-hidden">{label}</legend>
      {SPACE_COLOURS.map((c) => (
        <button
          key={c}
          type="button"
          className={`swatch dot--${c}`}
          aria-pressed={value === c}
          aria-label={t(`colour.${c}`)}
          onClick={() => onChange(c)}
        />
      ))}
    </fieldset>
  );
}

function SpaceRow({
  space,
  others,
  isLastActive,
}: {
  space: SpaceDto;
  others: SpaceDto[];
  isLastActive: boolean;
}) {
  const { t } = useTranslation();
  const patch = usePatchSpace();
  const remove = useDeleteSpace();
  const [name, setName] = useState(space.name);
  const [deleting, setDeleting] = useState(false);
  // Flips at once; the server's answer (or a failure) brings it back in line.
  const [work, setWork] = useState(space.work);
  useEffect(() => setWork(space.work), [space.work]);
  const targets = others.filter((o) => !o.archivedAt);
  const [moveTo, setMoveTo] = useState(targets[0]?.id ?? '');
  const saveName = () => {
    const v = name.trim();
    if (v && v !== space.name) patch.mutate({ id: space.id, patch: { name: v } });
    else setName(space.name);
  };

  return (
    <li className={`space-admin__row ${space.archivedAt ? 'is-archived' : ''}`}>
      <div className="space-admin__main">
        <span className={`dot dot--${space.colour}`} aria-hidden="true" />
        <input
          className="space-admin__name"
          value={name}
          aria-label={t('settings.spaceName')}
          maxLength={40}
          onChange={(e) => setName(e.target.value)}
          onBlur={saveName}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
          }}
        />
        <span className="muted small">
          {t('settings.entries', { count: space.entryCount })}
          {space.archivedAt ? ` · ${t('settings.archived')}` : ''}
        </span>
      </div>
      <ColourPicker
        value={space.colour}
        label={t('settings.colour')}
        onChange={(colour) => patch.mutate({ id: space.id, patch: { colour } })}
      />
      <label className="check-field">
        <input
          type="checkbox"
          checked={work}
          onChange={(e) => {
            setWork(e.target.checked);
            patch.mutate({ id: space.id, patch: { work: e.target.checked } });
          }}
        />
        <span>
          {t('settings.workSpace')}
          <span className="muted small"> · {t('settings.workSpaceHelp')}</span>
        </span>
      </label>
      <div className="detail__chips">
        <button
          type="button"
          className="button"
          disabled={isLastActive}
          onClick={() => patch.mutate({ id: space.id, patch: { archived: !space.archivedAt } })}
        >
          {space.archivedAt ? (
            <ArchiveRestore size={16} aria-hidden="true" />
          ) : (
            <Archive size={16} aria-hidden="true" />
          )}
          {space.archivedAt ? t('settings.restore') : t('settings.archive')}
        </button>
        <button
          type="button"
          className="button"
          disabled={isLastActive}
          onClick={() => setDeleting(true)}
        >
          <Trash2 size={16} aria-hidden="true" /> {t('detail.delete')}
        </button>
      </div>
      {isLastActive && <p className="muted small">{t('settings.lastSpace')}</p>}
      {deleting && (
        <div className="confirm" role="alert">
          {space.entryCount > 0 ? (
            <>
              <span>{t('settings.moveEntries', { count: space.entryCount })}</span>
              <label className="chip select-chip">
                <span className="visually-hidden">{t('settings.moveTo')}</span>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}>
                  {targets.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="button button--danger"
                disabled={!moveTo}
                onClick={() => remove.mutate({ id: space.id, moveTo })}
              >
                {t('settings.moveAndDelete')}
              </button>
            </>
          ) : (
            <>
              <span>{t('settings.confirmDelete', { name: space.name })}</span>
              <button
                type="button"
                className="button button--danger"
                onClick={() => remove.mutate({ id: space.id })}
              >
                {t('detail.confirmDeleteYes')}
              </button>
            </>
          )}
          <button type="button" className="button" onClick={() => setDeleting(false)}>
            {t('detail.cancel')}
          </button>
        </div>
      )}
    </li>
  );
}

function AddSpace() {
  const { t } = useTranslation();
  const create = useCreateSpace();
  const [name, setName] = useState('');
  const [colour, setColour] = useState<SpaceColour>('purple');
  return (
    <form
      className="space-admin__add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        create.mutate({ name: name.trim(), colour });
        setName('');
      }}
    >
      <input
        className="add-line"
        value={name}
        maxLength={40}
        placeholder={t('settings.newSpace')}
        aria-label={t('settings.newSpace')}
        onChange={(e) => setName(e.target.value)}
      />
      <ColourPicker value={colour} onChange={setColour} label={t('settings.colour')} />
      <button type="submit" className="button button--primary" disabled={!name.trim()}>
        <Plus size={16} aria-hidden="true" /> {t('settings.addSpace')}
      </button>
    </form>
  );
}

const placeLabel = (p: WeatherPlace) =>
  [p.name, p.admin1 !== p.name ? p.admin1 : null, p.country].filter(Boolean).join(', ');

/** Weather place: search a town (through the Worker), pick it, or turn weather off. */
function WeatherSetting({ me }: { me: Me }) {
  const { t } = useTranslation();
  const patchMe = usePatchMe();
  const [searching, setSearching] = useState(me.weatherPlace === null);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 300);
    return () => clearTimeout(id);
  }, [text]);
  const places = usePlaces(q);
  const choose = (weatherPlace: WeatherPlace | null) => {
    patchMe.mutate({ weatherPlace });
    setSearching(weatherPlace === null);
    setText('');
  };

  return (
    <section className="settings__section">
      <h2 className="section-title">{t('weather.title')}</h2>
      <p className="muted small">{t('weather.help')}</p>
      {me.weatherPlace && (
        <div className="weather-setting__current">
          <MapPin size={16} aria-hidden="true" />
          <span>{t('weather.current', { place: placeLabel(me.weatherPlace) })}</span>
          <button type="button" className="button" onClick={() => setSearching((v) => !v)}>
            {t('weather.change')}
          </button>
          <button type="button" className="button" onClick={() => choose(null)}>
            {t('weather.remove')}
          </button>
        </div>
      )}
      {searching && (
        <div className="weather-setting__search">
          <input
            className="add-line"
            type="search"
            value={text}
            placeholder={t('weather.search')}
            aria-label={t('weather.search')}
            onChange={(e) => setText(e.target.value)}
          />
          {q.length >= 2 && places.data && (
            <ul className="weather-setting__results">
              {places.data.length === 0 && <li className="muted small">{t('weather.none')}</li>}
              {places.data.map((p) => (
                <li key={`${p.latitude},${p.longitude}`}>
                  <button type="button" className="link-button" onClick={() => choose(p)}>
                    {placeLabel(p)}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

/** 2026-12-14 is a Monday: ISO weekday n is that day + n − 1. */
const weekdayName = (n: number, lang: string) =>
  formatDay(addDays('2026-12-14', n - 1), lang, { weekday: 'short' });

/** Work days (weekends for work spaces) and leave periods (DECISIONS.md 2026-12-14). */
function WorkAndLeave({ me }: { me: Me }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const patchMe = usePatchMe();
  const createLeave = useCreateLeave();
  const deleteLeave = useDeleteLeave();
  const [start, setStart] = useState<Day>('');
  const [end, setEnd] = useState<Day>('');
  const valid = start !== '' && end !== '' && start <= end;
  const fmt = (d: Day) =>
    formatDay(d, lang, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const toggleDay = (n: number) => {
    const next = me.workDays.includes(n) ? me.workDays.filter((d) => d !== n) : [...me.workDays, n];
    if (next.length) patchMe.mutate({ workDays: next.sort() });
  };

  return (
    <section className="settings__section">
      <h2 className="section-title">{t('leave.title')}</h2>
      <p className="muted small">{t('leave.workDaysHelp')}</p>
      <fieldset className="detail__chips">
        <legend className="visually-hidden">{t('leave.workDays')}</legend>
        {[1, 2, 3, 4, 5, 6, 7].map((n) => {
          const on = me.workDays.includes(n);
          return (
            <button
              key={n}
              type="button"
              className={on ? 'chip is-selected' : 'chip'}
              aria-pressed={on}
              disabled={on && me.workDays.length === 1}
              onClick={() => toggleDay(n)}
            >
              {weekdayName(n, lang)}
            </button>
          );
        })}
      </fieldset>

      <h3 className="settings__subtitle">{t('leave.periods')}</h3>
      <p className="muted small">{t('leave.help')}</p>
      {me.leave.length > 0 && (
        <ul className="leave-list">
          {me.leave.map((l) => {
            const past = l.endDay < me.today;
            const now = l.startDay <= me.today && !past;
            return (
              <li key={l.id} className={past ? 'leave-list__row is-past' : 'leave-list__row'}>
                <span>
                  {fmt(l.startDay)} – {fmt(l.endDay)}
                  {now && <span className="muted small"> · {t('leave.now')}</span>}
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={t('leave.remove')}
                  onClick={() => deleteLeave.mutate(l.id)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <form
        className="leave-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (!valid) return;
          createLeave.mutate({ startDay: start, endDay: end });
          setStart('');
          setEnd('');
        }}
      >
        <label className="field">
          <span className="small">{t('leave.firstDay')}</span>
          <input
            type="date"
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              if (!end || end < e.target.value) setEnd(e.target.value);
            }}
          />
        </label>
        <label className="field">
          <span className="small">{t('leave.lastDay')}</span>
          <input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
        </label>
        <button type="submit" className="button button--primary" disabled={!valid}>
          <Plus size={16} aria-hidden="true" /> {t('leave.add')}
        </button>
      </form>
    </section>
  );
}
