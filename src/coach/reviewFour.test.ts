import { expect, test } from 'vitest';
import { HOLDS, type Stickers } from '../core/cube3';
import { SOLVED4 } from '../core/cube4';
import { answer } from './coach';
import { split } from './cube';
import type { Plan, Question } from './plan';
import { afterMoves } from './positions';
import { reviewStages } from './reviewStages';
import { isWell, summaryOf, titleOfStep } from './reviewWords';
import { LEVELS } from './sets';
import { COLOURS } from './words';

const FACES = split('U R F D L B Uw Rw Fw Dw Lw Bw');
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const scrambled = () => afterMoves('444', SOLVED4, Array.from({ length: 45 }, () => pick(FACES) + pick(['', "'", '2'])));
const { sets } = LEVELS['444'].at(-1)!;
const planFor = (cube: Stickers, more: Partial<Question> = {}) => answer({ event: '444', cube, colours: [3], sets, unknown: [], ...more }).plans[0] as Plan;
const holdOf = ({ hold }: Plan) => split(HOLDS[hold].name);
const goOver = (cube: Stickers, moves: readonly string[]) => reviewStages({ event: '444', cube, solve: { moves }, sets, unknown: [] });

test.each(['yau', 'redux'] as const)('goes over a 4x4 solved with %s', (method) => {
  const cube = scrambled();
  const plan = planFor(cube, { method });
  const moves = [...holdOf(plan), ...plan.steps.flatMap((step) => step.moves)];
  const own = goOver(cube, moves);
  expect(own.isSolved).toBe(true);
  expect(own.bottom).toBe(3);
  const titles = own.steps.map((step) => titleOfStep(step, own.bottom));
  // Once in some hundred solves one step finishes both of the first two.
  const centres = plan.steps.filter(({ id }) => id === 'centre').map(({ pieces }) => pieces!.map(([colour]) => COLOURS[colour]));
  const told = titles.filter((title) => / centres?$/.test(title));
  expect(told, JSON.stringify(centres)).toHaveLength(centres.length);
  centres.forEach((colours, i) => colours.forEach((colour) => expect(told[i].toLowerCase()).toContain(colour)));
  expect(titles.includes('Three yellow edges')).toBe(method === 'yau');
  expect(titles).toContain(method === 'yau' ? 'The other edges' : 'Edges');
  expect(own.steps.some(({ id }) => id === 'pair')).toBe(true);
  expect(own.steps.at(-1)!.to).toBe(moves.length);
  own.steps.slice(1).forEach(({ from }, k) => expect(from).toBe(own.steps[k].to));
  expect(own.accuracy).toBeGreaterThan(70);
  expect(own.steps.filter((step) => step.grade && !isWell(step)).length).toBeLessThan(4);
}, 60_000);

test('goes over half a 4x4, and says how to go on', () => {
  const cube = scrambled();
  const plan = planFor(cube);
  const centres = plan.steps.findLastIndex(({ id }) => id === 'centre');
  const own = goOver(cube, [...holdOf(plan), ...plan.steps.slice(0, centres + 1).flatMap((step) => step.moves)]);
  expect(own.isSolved).toBe(false);
  expect(own.steps.at(-1)!.id).toBe('rest');
  expect(own.steps.at(-1)!.best!.moves.length).toBeGreaterThan(0);
  expect(summaryOf(own)[0]).toMatch(/^It is good up to .*, and not solved yet\.$/);
}, 60_000);
