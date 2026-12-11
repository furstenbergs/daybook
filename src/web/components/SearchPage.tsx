import { CheckSquare, ChevronLeft, Clock, Search, Square, StickyNote, X } from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Me, SearchResult, SpaceDto } from '../../shared/api';
import { ENTRY_TYPES, STATUSES } from '../../shared/constants';
import { formatDay } from '../../shared/date';
import { MARK_CLOSE, MARK_OPEN } from '../../shared/search';
import { useRelativeDay } from '../lib/format';
import { useSearch } from '../lib/queries';
import { navigate, type SearchState } from '../lib/router';

export const FOCUS_SEARCH = 'daybook:focus-search';

/** Splits a server snippet into text and <mark> parts. React escapes the text. */
function Snippet({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let rest = text;
  let key = 0;
  while (rest) {
    const open = rest.indexOf(MARK_OPEN);
    if (open < 0) {
      parts.push(rest);
      break;
    }
    const close = rest.indexOf(MARK_CLOSE, open);
    if (open > 0) parts.push(rest.slice(0, open));
    const end = close < 0 ? rest.length : close;
    parts.push(<mark key={key++}>{rest.slice(open + 1, end)}</mark>);
    rest = close < 0 ? '' : rest.slice(close + 1);
  }
  return <>{parts}</>;
}

function TypeIcon({ r }: { r: SearchResult }) {
  if (r.type === 'log') return <Clock size={16} aria-hidden="true" />;
  if (r.type === 'note') return <StickyNote size={16} aria-hidden="true" />;
  return r.status === 'done' ? (
    <CheckSquare size={16} aria-hidden="true" />
  ) : (
    <Square size={16} aria-hidden="true" />
  );
}

type Props = {
  me: Me;
  spaces: SpaceDto[];
  filter: string[];
  search: SearchState;
};

/** Full-text search with filters, results grouped by day, newest first (SPEC S-1, S-2). */
export function SearchPage({ me, spaces, filter, search }: Props) {
  const { t, i18n } = useTranslation();
  const relDay = useRelativeDay(me.today);
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(search.q);
  const spaceMap = new Map(spaces.map((s) => [s.id, s]));

  // Type → URL (debounced, replacing history so Back leaves search).
  useEffect(() => {
    if (text === search.q) return;
    const id = setTimeout(
      () => navigate({ search: { ...search, q: text } }, { replace: true }),
      200,
    );
    return () => clearTimeout(id);
  }, [text, search]);

  // ⌘K while already here: focus and select.
  useEffect(() => {
    const focus = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener(FOCUS_SEARCH, focus);
    return () => window.removeEventListener(FOCUS_SEARCH, focus);
  }, []);

  const params = useMemo(() => {
    const p = new URLSearchParams();
    if (search.q) p.set('q', search.q);
    if (search.tags.length) p.set('tags', search.tags.join(','));
    if (search.type) p.set('type', search.type);
    if (search.status) p.set('status', search.status);
    if (search.from) p.set('from', search.from);
    if (search.to) p.set('to', search.to);
    if (filter.length) p.set('spaces', filter.join(','));
    return p;
  }, [search, filter]);
  const hasQuery =
    Boolean(search.q.trim()) ||
    search.tags.length > 0 ||
    Boolean(search.type || search.status || search.from || search.to);
  const results = useSearch(params, hasQuery);

  const set = (patch: Partial<SearchState>) =>
    navigate({ search: { ...search, ...patch } }, { replace: true });

  // Key null = Someday (tasks without a day).
  const groups = new Map<string | null, SearchResult[]>();
  // With nothing to search, show no results (not the previous ones kept as placeholder).
  const shown = hasQuery ? (results.data?.results ?? []) : [];
  for (const r of shown) groups.set(r.day, [...(groups.get(r.day) ?? []), r]);

  return (
    <main className="day search-page">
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
        <h1 className="day-title">{t('search.title')}</h1>
      </header>

      <search className="search-bar">
        <Search size={18} aria-hidden="true" />
        <input
          ref={inputRef}
          // biome-ignore lint/a11y/noAutofocus: opening search means typing next
          autoFocus
          type="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t('search.placeholder')}
          aria-label={t('search.placeholder')}
          enterKeyHint="search"
        />
      </search>

      <div className="search-filters">
        <fieldset className="type-chips">
          <legend className="visually-hidden">{t('input.typeLabel')}</legend>
          <button
            type="button"
            className={!search.type ? 'chip is-active' : 'chip'}
            aria-pressed={!search.type}
            onClick={() => set({ type: null })}
          >
            {t('search.allTypes')}
          </button>
          {ENTRY_TYPES.map((ty) => (
            <button
              key={ty}
              type="button"
              className={search.type === ty ? 'chip is-active' : 'chip'}
              aria-pressed={search.type === ty}
              onClick={() => set({ type: ty, status: ty === 'task' ? search.status : null })}
            >
              {t(`input.type.${ty}`)}
            </button>
          ))}
        </fieldset>
        {(!search.type || search.type === 'task') && (
          <label className="chip select-chip">
            <span className="visually-hidden">{t('detail.status')}</span>
            <select
              value={search.status ?? ''}
              onChange={(e) => set({ status: e.target.value || null })}
            >
              <option value="">{t('search.anyStatus')}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="chip select-chip">
          <span className="chip__label">{t('search.from')}</span>
          <input
            type="date"
            value={search.from ?? ''}
            max={search.to ?? undefined}
            onChange={(e) => set({ from: e.target.value || null })}
          />
        </label>
        <label className="chip select-chip">
          <span className="chip__label">{t('search.to')}</span>
          <input
            type="date"
            value={search.to ?? ''}
            min={search.from ?? undefined}
            onChange={(e) => set({ to: e.target.value || null })}
          />
        </label>
        {search.tags.map((tag) => (
          <button
            key={tag}
            type="button"
            className="chip is-active"
            onClick={() => set({ tags: search.tags.filter((x) => x !== tag) })}
            aria-label={t('input.remove', { what: `#${tag}` })}
          >
            #{tag}
            <X size={14} aria-hidden="true" />
          </button>
        ))}
        {filter.map((id) => (
          <button
            key={id}
            type="button"
            className="chip is-active"
            onClick={() => navigate({ spaces: filter.filter((x) => x !== id) }, { replace: true })}
            aria-label={t('input.remove', { what: spaceMap.get(id)?.name ?? '' })}
          >
            <span className={`dot dot--${spaceMap.get(id)?.colour ?? 'grey'}`} aria-hidden="true" />
            {spaceMap.get(id)?.name}
            <X size={14} aria-hidden="true" />
          </button>
        ))}
      </div>

      {!hasQuery && <p className="muted search-tip">{t('search.tip')}</p>}
      {hasQuery && results.data && results.data.results.length === 0 && (
        <p className="empty">{t('search.none')}</p>
      )}
      <div aria-live="polite" aria-busy={results.isFetching}>
        {[...groups].map(([day, list]) => (
          <section key={day ?? 'someday'} className="day-section">
            <h2 className="section-title">
              {day === null
                ? t('someday.title')
                : formatDay(day, i18n.language, {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}
              {day === null || /\d/.test(relDay(day)) ? '' : ` · ${relDay(day)}`}
            </h2>
            <ul className="results">
              {list.map((r) => {
                const space = spaceMap.get(r.spaceId);
                return (
                  <li key={r.id}>
                    <button
                      type="button"
                      className={`result ${r.status === 'done' || r.status === 'dropped' ? 'is-done' : ''}`}
                      onClick={() =>
                        r.day === null
                          ? navigate({ view: 'someday', entry: r.id })
                          : navigate({
                              view: 'day',
                              day: r.day === me.today ? null : r.day,
                              entry: r.id,
                            })
                      }
                    >
                      <span className="result__icon">
                        <TypeIcon r={r} />
                      </span>
                      <span className="result__main">
                        {r.parentBody && (
                          <span className="result__parent">
                            {t('search.on', { parent: r.parentBody })}
                          </span>
                        )}
                        <span className="result__text">
                          {r.time && <span className="result__time">{r.time} </span>}
                          <Snippet text={r.snippet} />
                        </span>
                      </span>
                      {space && (
                        <span className="space-tag">
                          <span className={`dot dot--${space.colour}`} aria-hidden="true" />
                          <span className="space-tag__name">{space.name}</span>
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {hasQuery && results.data?.hasMore && <p className="muted">{t('search.more')}</p>}
    </main>
  );
}
