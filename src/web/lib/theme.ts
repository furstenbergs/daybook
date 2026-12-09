import { useEffect } from 'react';
import type { Theme } from '../../shared/api';

const STORAGE_KEY = 'daybook.theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function apply(theme: Theme) {
  const resolved = theme === 'system' ? (media().matches ? 'dark' : 'light') : theme;
  document.documentElement.dataset.theme = resolved;
}

/** Applies the user's theme; "system" follows prefers-color-scheme live. */
export function useTheme(theme: Theme | undefined) {
  useEffect(() => {
    if (!theme) return;
    localStorage.setItem(STORAGE_KEY, theme);
    apply(theme);
    if (theme !== 'system') return;
    const mq = media();
    const onChange = () => apply('system');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [theme]);
}
