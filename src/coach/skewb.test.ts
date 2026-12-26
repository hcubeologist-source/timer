import { expect, test } from 'vitest';
import { HOLDS } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { applySkewb, fromWca, parseSkewb, SKEWB, scrambledSkewb, writtenOut } from '../core/skewb';
import { split } from './cube';
import { casesOf } from './lists';
import { isSolvedAs } from './positions';
import type { Plan } from './plan';
import type { SetId } from './sets';
import { skewbCase, solveSkewb } from './skewb';
import { readMoves } from './typed';

const INTERMEDIATE: SetId[] = ['skewb-intermediate'];
const ALL: SetId[] = [...INTERMEDIATE, 'skewb-advanced', 'skewb-ns'];
const isSolved = (cube: Uint8Array) => isSolvedAs('skewb', cube);
const movesOf = (plan: Plan) => [HOLDS[plan.hold].name, ...plan.steps.flatMap(({ moves }) => moves)].filter(Boolean).join(' ');
const solve = (cube: Uint8Array, sets: SetId[], colours = [0], unknown: string[] = []) => solveSkewb({ event: 'skewb', cube, colours, sets, unknown }).plans;

test('three turns about a corner do nothing, and neither do four of the whole puzzle', () => {
  for (const letter of 'FRBLfrbl') {
    expect(isSolved(applySkewb(SKEWB, letter))).toBe(false);
    expect(applySkewb(SKEWB, `${letter} ${letter} ${letter}`)).toEqual(SKEWB);
    expect(applySkewb(SKEWB, `${letter}2`)).toEqual(applySkewb(SKEWB, `${letter}'`));
  }
  for (const letter of 'xyz') expect(applySkewb(SKEWB, `${letter} ${letter}2 ${letter}`)).toEqual(SKEWB);
  expect(applySkewb(SKEWB, 'x')[15 + 1]).toBe(5);
});

test('a scramble leaves the corner at the front, top and right alone', () => {
  const cube = scrambledSkewb("R U' L B' R U L' B R'");
  // The front right corner of the top, the top right one in front, and the top left one on the right.
  expect([cube[4], cube[12], cube[6]]).toEqual([0, 2, 1]);
  expect(isSolved(cube)).toBe(false);
});

test('one hammer undoes the other', () => {
  expect(applySkewb(SKEWB, 'S H')).toEqual(SKEWB);
  expect(parseSkewb("S'")).toEqual(parseSkewb('H'));
  expect(writtenOut(['S', 'y', 'H'])).toEqual(split("R' F R F' y F R' F' R"));
});

test('every algorithm is for a case with one side done, and no two are for the same one', () => {
  for (const list of ['skewb-intermediate', 'skewb-advanced', 'skewb-ns'] as const) {
    const cases = casesOf(list).map(({ algs }) => skewbCase(algs[0]));
    for (const sides of cases) expect(sides.slice(15, 20)).toEqual([3, 3, 3, 3, 3]);
    expect(new Set(cases.map(String)).size).toBe(cases.length);
  }
});

test.each([['with the basics', INTERMEDIATE, [0]], ['with everything', ALL, [0]], ['on any colour', ALL, [0, 1, 2, 3, 4, 5]]] as const)('every solution solves it, %s', (_, sets, colours) => {
  for (let i = 0; i < 40; i++) {
    const cube = scrambledSkewb(QUICK.skewb());
    const plans = solve(cube, [...sets], [...colours]);
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) {
      expect(isSolved(applySkewb(cube, movesOf(plan)))).toBe(true);
      expect(colours).toContain(plan.bottom);
      const [first] = plan.steps;
      // The first side is done after the first step, and it is underneath.
      if (first.id !== 'layer') continue;
      const after = applySkewb(cube, [HOLDS[plan.hold].name, ...first.moves].join(' '));
      expect([...after.slice(15, 20)]).toEqual(Array(5).fill(plan.bottom));
      expect(first.moves.length).toBeGreaterThanOrEqual(first.facts.shortest!);
      expect(first.moves.length).toBeLessThan(10);
    }
  }
});

test('it goes on from any moment, and does without cases somebody does not know', () => {
  const cube = scrambledSkewb("R U' L B' R U L' B R'");
  const [plan] = solve(cube, INTERMEDIATE);
  const later = applySkewb(cube, [HOLDS[plan.hold].name, ...plan.steps[0].moves].join(' '));
  const [onward] = solve(later, INTERMEDIATE, [plan.bottom]);
  expect(onward.steps[0].id).not.toBe('layer');
  expect(isSolved(applySkewb(later, movesOf(onward)))).toBe(true);
  const known = plan.steps.at(-1)!.caseId!;
  expect(solve(cube, INTERMEDIATE, [0], [known]).flatMap(({ steps }) => steps.map(({ caseId }) => caseId))).not.toContain(known);
  expect(solve(SKEWB, INTERMEDIATE)).toEqual([]);
  expect(solve(applySkewb(SKEWB, 'x y'), INTERMEDIATE)).toEqual([]);
});

test('moves are read in the letters of the corners or in those of a scramble', () => {
  expect(readMoves("R U' L B'", 'skewb', { isScramble: true })).toEqual(split("R U' L B'"));
  expect(() => readMoves('R F', 'skewb', { isScramble: true })).toThrow('“F” is not a valid move on a Skewb.');
  expect(readMoves("z2 r'B R2 // side\ny S", 'skewb')).toEqual(split("z2 r' B R' y R' F R F'"));
  // A U is in no other notation, so all of it is meant like that.
  expect(readMoves("x R U' L B", 'skewb')).toEqual(fromWca(split("x R U' L B")));
  expect(() => readMoves("U r", 'skewb')).toThrow('does not go with U');
  expect(() => readMoves('R M', 'skewb')).toThrow('“M” is not a valid move on a Skewb.');
});
