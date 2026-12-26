import { METHODS, PARTS, splitsOf, type Hands, type Method, type Splits, type Step } from './steps';
import type { Solve } from './types';

export interface SplitSolve {
  solve: Solve;
  splits: Splits;
}

/** The solves that can be split, all by one method: the one most of them were done with, unless it is given. */
export function splitAll(solves: readonly Solve[], wanted: Method | null): { method: Method; solves: SplitSolve[] } | null {
  const split = solves.flatMap((solve) => {
    const splits = solve.penalty === 'dnf' ? null : splitsOf(solve, wanted);
    // Half a solve would make every average look better than it is.
    return splits && splits.steps.at(-1)!.left !== 'more' ? [{ solve, splits }] : [];
  });
  const counts = new Map<Method, number>();
  for (const { splits } of split) counts.set(splits.method, (counts.get(splits.method) ?? 0) + 1);
  const method = (Object.keys(METHODS) as Method[]).reduce((a, b) => ((counts.get(b) ?? 0) > (counts.get(a) ?? 0) ? b : a));
  const same = split.filter(({ splits }) => splits.method === method);
  return same.length > 0 ? { method, solves: same } : null;
}

export interface StepAverage extends Pick<Step, 'id' | 'name' | 'part'> {
  ms: number;
  pause: number;
  turns: number;
  /** The quickest it was ever done, not counting when it was skipped. */
  best: number | null;
}

export interface Averages {
  steps: StepAverage[];
  parts: StepAverage[];
  ms: number;
  /** Over the solves that a timer timed. */
  hands: Hands | null;
  turns: number;
  pause: number;
}

const add = (steps: readonly Pick<Step, 'from' | 'to' | 'pause' | 'turns'>[]) => ({
  ms: steps.reduce((sum, step) => sum + step.to - step.from, 0),
  pause: steps.reduce((sum, step) => sum + step.pause, 0),
  turns: steps.reduce((sum, step) => sum + step.turns, 0),
});

/** The steps of one solve added up by part, so the four pairs become F2L. Without the parts it did not get to. */
export const partsOf = ({ method, steps }: Splits) =>
  PARTS[method].flatMap((part, i) => {
    const own = steps.filter((step) => step.part === i);
    if (own.length === 0) return [];
    const detail = own.length === 1 ? own[0].detail : undefined;
    const left = own.find((step) => step.left)?.left;
    return [{ ...part, part: i, from: own[0].from, to: own.at(-1)!.to, steps: own, detail, left, ...add(own) }];
  });

/** What each step takes on average. Skipped steps count as zero, so that the steps add up to the whole. */
export function averageSteps(split: readonly SplitSolve[]): Averages {
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const average = (rows: { id: string; name: string; part: number; ms: number; pause: number; turns: number }[]): StepAverage => {
    const done = rows.filter(({ ms, turns }) => ms > 0 && turns > 0).map(({ ms }) => ms);
    return {
      id: rows[0].id, name: rows[0].name, part: rows[0].part,
      ms: mean(rows.map(({ ms }) => ms)), pause: mean(rows.map(({ pause }) => pause)), turns: mean(rows.map(({ turns }) => turns)),
      best: done.length > 0 ? Math.min(...done) : null,
    };
  };
  const steps = split[0].splits.steps.map((_, i) =>
    average(split.map(({ splits }) => ({ ...splits.steps[i], ms: splits.steps[i].to - splits.steps[i].from }))),
  );
  const parts = partsOf(split[0].splits).map((_, i) => average(split.map(({ splits }) => partsOf(splits)[i])));
  const timed = split.flatMap(({ splits: { hands } }) => hands ?? []);
  const hands = timed.length > 0 ? { pickup: mean(timed.map(({ pickup }) => pickup)), drop: mean(timed.map(({ drop }) => drop)) } : null;
  return { steps, parts, hands, ...add(steps.map((step) => ({ ...step, from: 0, to: step.ms }))) };
}

export interface CaseAverage {
  name: string;
  part: number;
  count: number;
  ms: number;
  pause: number;
}

/** How long each last layer case takes, slowest first. */
export function averageCases(split: readonly SplitSolve[]): CaseAverage[] {
  const cases = new Map<string, Step[]>();
  for (const { splits } of split) {
    for (const step of splits.steps) {
      if (step.detail && step.detail !== 'Skipped') cases.set(step.detail, [...(cases.get(step.detail) ?? []), step]);
    }
  }
  return [...cases]
    .map(([name, steps]) => {
      const { ms, pause } = add(steps);
      return { name, part: steps[0].part, count: steps.length, ms: ms / steps.length, pause: pause / steps.length };
    })
    .sort((a, b) => b.ms - a.ms);
}

/** An average drawn like a solve: its steps one after another. */
export function asSplits(method: Method, { steps, ms, turns, hands }: Averages): Splits {
  let from = 0;
  return {
    method, ms, turns, hands, bottom: 3,
    steps: steps.map((step) => ({ ...step, from, to: (from += step.ms), start: 0, end: 0 })),
  };
}
