import { useSyncExternalStore } from 'react';
import { type Day, isValidDay } from '../../shared/date';

// Minimal URL state, no router dependency:
//   /                      today        /day/YYYY-MM-DD  another day
//   /upcoming              next 30 days /search          search (q, tags, type, status, from, to)
//   /someday               tasks without a day
//   /settings              settings
//   ?e=<entry>             open detail panel
//   ?s=<space,space>       space filter (all views)

export type View = 'day' | 'upcoming' | 'someday' | 'search' | 'settings';

export type SearchState = {
  q: string;
  tags: string[];
  type: string | null;
  status: string | null;
  from: string | null;
  to: string | null;
};

export type Route = {
  view: View;
  day: Day | null;
  entry: string | null;
  spaces: string[];
  search: SearchState;
};

export const emptySearch: SearchState = {
  q: '',
  tags: [],
  type: null,
  status: null,
  from: null,
  to: null,
};

const list = (v: string | null) => v?.split(',').filter(Boolean) ?? [];

function read(): Route {
  const path = location.pathname;
  const m = /^\/day\/(\d{4}-\d{2}-\d{2})\/?$/.exec(path);
  const q = new URLSearchParams(location.search);
  const view: View = /^\/upcoming\/?$/.test(path)
    ? 'upcoming'
    : /^\/someday\/?$/.test(path)
      ? 'someday'
      : /^\/search\/?$/.test(path)
        ? 'search'
        : /^\/settings\/?$/.test(path)
          ? 'settings'
          : 'day';
  return {
    view,
    day: m && isValidDay(m[1] as string) ? (m[1] as string) : null,
    entry: q.get('e'),
    spaces: list(q.get('s')),
    search:
      view === 'search'
        ? {
            q: q.get('q') ?? '',
            tags: list(q.get('tags')),
            type: q.get('type'),
            status: q.get('status'),
            from: q.get('from'),
            to: q.get('to'),
          }
        : emptySearch,
  };
}

let current = read();
const listeners = new Set<() => void>();
const emit = () => {
  current = read();
  for (const l of listeners) l();
};
window.addEventListener('popstate', emit);

export function useRoute(): Route {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export function routeUrl(next: Route): string {
  const q = new URLSearchParams();
  if (next.view === 'search') {
    const s = next.search;
    if (s.q) q.set('q', s.q);
    if (s.tags.length) q.set('tags', s.tags.join(','));
    if (s.type) q.set('type', s.type);
    if (s.status) q.set('status', s.status);
    if (s.from) q.set('from', s.from);
    if (s.to) q.set('to', s.to);
  }
  if (next.entry) q.set('e', next.entry);
  if (next.spaces.length) q.set('s', next.spaces.join(','));
  const qs = q.toString();
  const path =
    next.view === 'upcoming'
      ? '/upcoming'
      : next.view === 'someday'
        ? '/someday'
        : next.view === 'search'
          ? '/search'
          : next.view === 'settings'
            ? '/settings'
            : next.day
              ? `/day/${next.day}`
              : '/';
  return `${path}${qs ? `?${qs}` : ''}`;
}

export function navigate(patch: Partial<Route>, opts: { replace?: boolean } = {}) {
  const url = routeUrl({ ...current, ...patch });
  if (url === location.pathname + location.search) return;
  history[opts.replace ? 'replaceState' : 'pushState'](null, '', url);
  emit();
}
