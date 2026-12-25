const TEN_MINUTES = 600_000;

/** Clears binary rounding noise, so 12339.9999999 counts as 12340 and not as 12.33 seconds. */
const clean = (ms: number) => Math.round(ms * 1000) / 1000;

/** WCA 9f1 and 9f2: cut to hundredths under ten minutes, to whole seconds from ten minutes. */
export function truncateTime(ms: number): number {
  const step = clean(ms) >= TEN_MINUTES ? 1000 : 10;
  return Math.floor(clean(ms) / step) * step;
}

/** Averages are rounded to the nearest hundredth or second, not cut like single times. */
export function roundAverage(ms: number): number {
  const step = ms >= TEN_MINUTES ? 1000 : 10;
  return Math.round(clean(ms) / step) * step;
}

export function formatMs(ms: number, decimals = 2): string {
  const t = truncateTime(Math.max(0, ms));
  const totalSeconds = Math.floor(t / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  const fraction = t >= TEN_MINUTES || decimals === 0 ? '' : `.${two((t % 1000) / 10).slice(0, decimals)}`;
  if (hours > 0) return `${hours}:${two(minutes)}:${two(seconds)}${fraction}`;
  if (minutes > 0) return `${minutes}:${two(seconds)}${fraction}`;
  return `${seconds}${fraction}`;
}

/** Reads "45.61", "1:23.45" or "1:02:03.45" as milliseconds. */
export function parseClock(text: string): number | null {
  if (!/^(\d+:){0,2}\d+([.,]\d{1,3})?$/.test(text)) return null;
  const seconds = text
    .replace(',', '.')
    .split(':')
    .reduce((total, part) => total * 60 + Number(part), 0);
  return Math.round(seconds * 1000);
}

/**
 * Reads a result typed by hand. Digits alone fill in from the right, as on a stackmat display:
 * 1234 is 12.34 and 10523 is 1:05.23. Also takes 12.34, 1:05.23, 12.34+ and DNF.
 * "+" and "+2" mean the penalty still has to be added, as a judge writes it: 12.34+ counts as 14.34.
 */
export function parseTyped(input: string): { ms: number; penalty: 0 | 2000 | 'dnf' } | null {
  const text = input.trim().toLowerCase().replace(/\s+/g, '');
  const dnf = /^dnf\(?([\d:.,]*)\)?$/.exec(text);
  if (dnf) return { ms: dnf[1] ? (readDigits(dnf[1]) ?? 0) : 0, penalty: 'dnf' };
  const [, time = '', plus] = /^([\d:.,]+)(\+2?)?$/.exec(text) ?? [];
  const ms = readDigits(time);
  return ms ? { ms, penalty: plus ? 2000 : 0 } : null;
}

function readDigits(text: string): number | null {
  if (!/^\d{1,8}$/.test(text)) return parseClock(text);
  const digits = text.padStart(8, '0');
  const [hours, minutes, seconds, hundredths] = [0, 2, 4, 6].map((i) => Number(digits.slice(i, i + 2)));
  // 1275 means 12.75, but 7512 cannot mean 75 seconds inside a longer time.
  if (text.length > 4 && seconds > 59) return null;
  if (text.length > 6 && minutes > 59) return null;
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + hundredths * 10;
}
