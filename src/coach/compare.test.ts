import { expect, test } from 'vitest';
import { applyAlg, SOLVED } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { splitSolve } from '../core/steps';
import { answer } from './coach';
import { compare } from './compare';
import { Guide, reportsOf } from './guide';
import { LEVELS } from './sets';

test('a solve is set against the coach’s, and the coach’s own is as short', () => {
  const cube = applyAlg(SOLVED, QUICK['333']());
  const [plan] = answer({ event: '333', cube, colours: [0], sets: LEVELS['333'][2].sets, unknown: [] }).plans;
  const { moves, cubes } = new Guide(plan, cube);
  const turns = moves
    .flatMap((move, i) => reportsOf(move, cubes[i]).map(({ face, amount }, k) => ({ face, amount, at: i * 200 + k * 10 })));
  const splits = splitSolve(turns, 'cfop')!;
  const { rows, lesson } = compare(splits, plan)!;
  expect(rows.map(({ name }) => name)).toEqual(['Cross', 'F2L', 'Last layer']);
  for (const { yours, coachs } of rows) expect(Math.abs(yours - coachs)).toBeLessThanOrEqual(4);
  expect(lesson === null || !/Most to gain/.test(lesson) || rows.some(({ yours, coachs }) => yours - coachs >= 3)).toBe(true);

  const slow = { ...splits, steps: splits.steps.map((step) => (step.part === 1 ? { ...step, turns: step.turns + 6 } : step)) };
  expect(compare(slow, plan)!.lesson).toMatch(/Most to gain: the pairs, \d+ turns longer\. Your longest took \d+\./);
  expect(compare({ ...splits, method: 'roux' }, plan)).toBeNull();
});
