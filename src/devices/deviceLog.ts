import type { DeviceKind } from './manager';

export interface LogEntry {
  device: DeviceKind;
  text: string;
  /** Clock time of the first report. */
  at: number;
  /** `performance.now()` of the latest report. */
  time: number;
  /** Milliseconds between reports that said the same thing in a row. */
  gaps: number[];
}

const MAX_ENTRIES = 200;
const MAX_GAPS = 30;

/** Adds a report, newest first. The same thing said again only adds the time in between. */
export function addToLog(log: readonly LogEntry[], entry: Omit<LogEntry, 'gaps'>): LogEntry[] {
  const [latest, ...rest] = log;
  if (latest?.device === entry.device && latest.text === entry.text) {
    const gaps = [...latest.gaps, Math.round(entry.time - latest.time)].slice(-MAX_GAPS);
    return [{ ...latest, time: entry.time, gaps }, ...rest];
  }
  return [{ ...entry, gaps: [] }, ...log].slice(0, MAX_ENTRIES);
}

export const clock = (at: number) =>
  new Date(at).toLocaleTimeString('en-GB', {
    hour: '2-digit', minute: '2-digit', second: '2-digit', fractionalSecondDigits: 3,
  });

export const describe = ({ text, gaps }: LogEntry) =>
  gaps.length ? `${text}, then again after ${gaps.join(', ')} ms` : text;
