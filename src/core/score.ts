import { eventInfo, type EventId, type Kind } from './events';
import { formatMs, truncateTime } from './time';
import type { Solve } from './types';

/** Anything with a result: a whole solve, or just the parts that decide it. */
export type Result = Pick<Solve, 'event' | 'ms' | 'penalty' | 'moves' | 'multi'>;

export const DNF = Infinity;

/**
 * One number per result, where lower is better, so every event can share the same statistics.
 * Times are in milliseconds. Moves are in thousandths of a move, so averages of them round the same
 * way. Multi-Blind packs points, then time, then missed cubes, in the order the WCA ranks them.
 */
export function scoreOf(solve: Result): number {
  if (solve.penalty === 'dnf') return DNF;
  const { kind } = eventInfo(solve.event);
  if (kind === 'moves') return solve.moves ? solve.moves * 1000 : DNF;
  if (kind === 'multi') {
    if (!solve.multi) return DNF;
    const { solved, attempted } = solve.multi;
    const missed = attempted - solved;
    const points = solved - missed;
    if (points < 0 || solved < 2) return DNF;
    return (99 - points) * 1e10 + (Math.floor(solve.ms / 1000) + solve.penalty / 1000) * 1000 + missed;
  }
  return truncateTime(solve.ms) + solve.penalty;
}

export function formatScore(score: number | null, kind: Kind, average = false): string {
  if (score === null) return '–';
  if (score === DNF) return 'DNF';
  if (kind === 'moves') return average ? (score / 1000).toFixed(2) : String(score / 1000);
  if (kind === 'multi') {
    const points = 99 - Math.floor(score / 1e10);
    const missed = score % 1000;
    const solved = points + missed;
    return `${solved}/${solved + missed} ${formatMs(Math.floor((score % 1e10) / 1000) * 1000, 0)}`;
  }
  return formatMs(score);
}

/** The result as written on a scorecard, with the penalty marked. */
export function formatSolve(solve: Result): string {
  const { kind } = eventInfo(solve.event);
  if (solve.penalty === 'dnf') return kind === 'time' && solve.ms > 0 ? `DNF (${formatMs(solve.ms)})` : 'DNF';
  const text = formatScore(scoreOf(solve), kind);
  return kind === 'time' && solve.penalty === 2000 ? `${text}+` : text;
}

/** The same, without the time behind a DNF, for narrow lists. */
export const formatShort = (solve: Result) => formatSolve(solve).replace(/ \(.+/, '');

export const kindOf = (event: EventId): Kind => eventInfo(event).kind;

/** A difference between two averages, with its sign: "+1.20" is slower, "−0.35" is faster. */
export function formatChange(change: number, kind: Kind): string {
  const size = formatScore(Math.round(Math.abs(change) / 10) * 10, kind, true);
  return /[1-9]/.test(size) ? `${change > 0 ? '+' : '−'}${size}` : size;
}
