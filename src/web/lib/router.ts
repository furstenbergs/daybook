import { useSyncExternalStore } from 'react';
import { type Day, isValidDay } from '../../shared/date';

// Minimal URL state: /day/YYYY-MM-DD (or / for today), /upcoming, ?e=<entry> (open panel),
// ?s=<space,space> (space filter). No router dependency needed.

export type View = 'day' | 'upcoming';
export type Route = { view: View; day: Day | null; entry: string | null; spaces: string[] };

function read(): Route {
  const m = /^\/day\/(\d{4}-\d{2}-\d{2})\/?$/.exec(location.pathname);
  const q = new URLSearchParams(location.search);
  return {
    view: /^\/upcoming\/?$/.test(location.pathname) ? 'upcoming' : 'day',
    day: m && isValidDay(m[1] as string) ? (m[1] as string) : null,
    entry: q.get('e'),
    spaces: q.get('s')?.split(',').filter(Boolean) ?? [],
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

export function navigate(patch: Partial<Route>, opts: { replace?: boolean } = {}) {
  const next = { ...current, ...patch };
  const q = new URLSearchParams();
  if (next.entry) q.set('e', next.entry);
  if (next.spaces.length) q.set('s', next.spaces.join(','));
  const qs = q.toString();
  const path = next.view === 'upcoming' ? '/upcoming' : next.day ? `/day/${next.day}` : '/';
  const url = `${path}${qs ? `?${qs}` : ''}`;
  if (url === location.pathname + location.search) return;
  history[opts.replace ? 'replaceState' : 'pushState'](null, '', url);
  emit();
}
