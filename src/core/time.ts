import type { Solve } from './types';

const TEN_MINUTES = 600_000;

/** Clears binary rounding noise, so 12339.9999999 counts as 12340 and not as 12.33 seconds. */
const clean = (ms: number) => Math.round(ms * 1000) / 1000;

/** WCA 9f1 and 9f2: cut to hundredths under ten minutes, to whole seconds from ten minutes. */
export function truncateTime(ms: number): number {
  const step = clean(ms) >= TEN_MINUTES ? 1000 : 10;
  return Math.floor(clean(ms) / step) * step;
}

export function formatMs(ms: number): string {
  const t = truncateTime(Math.max(0, ms));
  const totalSeconds = Math.floor(t / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  const decimals = t >= TEN_MINUTES ? '' : `.${two((t % 1000) / 10)}`;
  if (hours > 0) return `${hours}:${two(minutes)}:${two(seconds)}${decimals}`;
  if (minutes > 0) return `${minutes}:${two(seconds)}${decimals}`;
  return `${seconds}${decimals}`;
}

/** The result that counts, or null for a DNF. */
export function resultMs(solve: Pick<Solve, 'ms' | 'penalty'>): number | null {
  return solve.penalty === 'dnf' ? null : truncateTime(solve.ms) + solve.penalty;
}

export function formatSolve(solve: Pick<Solve, 'ms' | 'penalty'>): string {
  const result = resultMs(solve);
  if (result === null) return `DNF (${formatMs(solve.ms)})`;
  return formatMs(result) + (solve.penalty === 2000 ? '+' : '');
}

/**
 * Trimmed average of the latest `size` solves, given newest first. Drops 5% (rounded up) from each
 * end, which is one solve each way for ao5 and ao12. Null means there are not enough solves yet.
 */
export function averageOf(newestFirst: readonly Solve[], size: number): number | 'dnf' | null {
  if (newestFirst.length < size) return null;
  const trim = Math.ceil(size * 0.05);
  const results = newestFirst
    .slice(0, size)
    .map((solve) => resultMs(solve) ?? Infinity)
    .sort((a, b) => a - b)
    .slice(trim, size - trim);
  if (results.at(-1) === Infinity) return 'dnf';
  const mean = results.reduce((sum, ms) => sum + ms, 0) / results.length;
  // Averages are rounded to the nearest hundredth or second, not cut like single times.
  const step = mean >= TEN_MINUTES ? 1000 : 10;
  return Math.round(clean(mean) / step) * step;
}

/** The lowest average of `size` anywhere in the history. A DNF average only wins if there is no other. */
export function bestAverage(newestFirst: readonly Solve[], size: number): number | 'dnf' | null {
  let best: number | 'dnf' | null = null;
  for (let i = 0; i + size <= newestFirst.length; i++) {
    const average = averageOf(newestFirst.slice(i, i + size), size);
    if (average === null) continue;
    if (best === null || (average !== 'dnf' && (best === 'dnf' || average < best))) best = average;
  }
  return best;
}

export function formatAverage(value: number | 'dnf' | null): string {
  if (value === null) return '–';
  return value === 'dnf' ? 'DNF' : formatMs(value);
}
