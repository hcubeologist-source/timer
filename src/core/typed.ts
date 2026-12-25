import { kindOf } from './score';
import { parseClock, parseTyped } from './time';
import type { EventId, Solve } from './types';

export type TypedResult = Pick<Solve, 'ms' | 'penalty' | 'moves' | 'multi'>;

/** Reads a result typed by hand, in whatever form the event uses. Null when it makes no sense. */
export function parseResult(event: EventId, input: string): TypedResult | null {
  const text = input.trim();
  switch (kindOf(event)) {
    case 'moves': {
      if (/^dnf$/i.test(text)) return { ms: 0, penalty: 'dnf' };
      const moves = Number(text);
      return Number.isInteger(moves) && moves > 0 && moves <= 80 ? { ms: 0, penalty: 0, moves } : null;
    }
    case 'multi': {
      const match = /^(\d+)\s*\/\s*(\d+)\s+([\d:.]+)$/.exec(text);
      if (!match) return null;
      const [solved, attempted] = [Number(match[1]), Number(match[2])];
      const ms = parseClock(match[3]);
      return ms && attempted >= 2 && solved <= attempted ? { ms, penalty: 0, multi: { solved, attempted } } : null;
    }
    default:
      return parseTyped(text);
  }
}

export const typedHint = (event: EventId) =>
  ({ time: '12.34 or 1234', moves: 'Moves, such as 28', multi: '9/10 52:30' })[kindOf(event)];
