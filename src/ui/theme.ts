import type { Settings } from '../core/settings';

const prefersDark = matchMedia('(prefers-color-scheme: dark)');

/** index.html does the same before the first paint, so the page does not flash. */
export function applyTheme(theme: Settings['theme'], page: Document) {
  page.documentElement.dataset.theme = theme === 'system' ? (prefersDark.matches ? 'dark' : 'light') : theme;
}

export function onSystemTheme(listener: () => void) {
  prefersDark.addEventListener('change', listener);
  return () => prefersDark.removeEventListener('change', listener);
}
