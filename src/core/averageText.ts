import { eventInfo } from './events';
import { formatScore, formatSolve, scoreOf } from './score';
import { averageName, trimOf } from './stats';
import type { Solve } from './types';

/** Which solves of an average are dropped: the best and worst few. */
export function droppedSolves(solves: readonly Solve[]): Set<Solve> {
  const trim = trimOf(solves.length);
  const ranked = [...solves].sort((a, b) => scoreOf(a) - scoreOf(b) || a.at - b.at);
  return new Set(trim === 0 ? [] : [...ranked.slice(0, trim), ...ranked.slice(-trim)]);
}

/** An average as text to paste into a chat, in the layout people know from csTimer. */
export function averageText(solves: readonly Solve[], result: number | null): string {
  const { name, kind } = eventInfo(solves[0].event);
  const dropped = droppedSolves(solves);
  const lines = solves.map((solve, i) => {
    const time = dropped.has(solve) ? `(${formatSolve(solve)})` : formatSolve(solve);
    return `${i + 1}. ${time}   ${solve.scramble.replaceAll('\n', ' ')}`;
  });
  return [`${name} ${averageName(solves.length)}: ${formatScore(result, kind, true)}`, '', ...lines].join('\n');
}
