import type { Splits } from '../core/steps';
import { countTurns } from './cube';
import type { Plan } from './plan';

export interface Compared {
  rows: { name: string; part: number; yours: number; coachs: number }[];
  /** What there is most to gain from. Null when nothing stands out. */
  lesson: string | null;
}

/** Fewer turns than this apart is no difference to learn from. */
const WORTH_IT = 3;

/** A solve of somebody's own next to the coach's, step by step. Only for solves made the same way. */
export function compare({ method, steps }: Splits, plan: Plan): Compared | null {
  if (method !== 'cfop') return null;
  const yours = (parts: number[]) => steps.filter(({ part }) => parts.includes(part)).reduce((sum, { turns }) => sum + turns, 0);
  const coachs = (parts: number[]) => plan.steps.filter(({ part }) => parts.includes(part)).reduce((sum, { moves }) => sum + countTurns(moves), 0);
  // One algorithm can do the work of two, so the last layer is compared as a whole.
  const rows = [['Cross', 0, [0]], ['F2L', 1, [1]], ['Last layer', 2, [2, 3]]].map(([name, part, parts]) => ({
    name: name as string, part: part as number, yours: yours(parts as number[]), coachs: coachs(parts as number[]),
  }));
  // Pairs that came along with the cross make both numbers hard to read by themselves.
  const [most] = rows.map((row) => ({ ...row, more: row.yours - row.coachs })).sort((a, b) => b.more - a.more);
  if (most.more < WORTH_IT) {
    return { rows, lesson: rows.every((row) => row.yours <= row.coachs) ? 'As short as the coach’s, in every step.' : null };
  }
  if (most.part !== 1) return { rows, lesson: `Most to gain: the ${most.name === 'Cross' ? 'cross' : 'last layer'}, ${most.more} turns longer than it had to be.` };
  const longest = steps.filter(({ part }) => part === 1).sort((a, b) => b.turns - a.turns)[0];
  return { rows, lesson: `Most to gain: the pairs, ${most.more} turns longer. Your longest took ${longest.turns}.` };
}
