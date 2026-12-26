import { expect, test } from 'vitest';
import { applyAlg, applyTurn, HOLDS, SOLVED, type Stickers } from '../core/cube3';
import { answer } from './coach';
import { upright } from './guide';
import { casesOf } from './lists';
import type { Plan, Question } from './plan';
import { LEVELS } from './sets';

/** White underneath, green in front. */
const HOLD = HOLDS.findIndex(({ name }) => name === 'z2');
const isSolved = (cube: Stickers, plan: Plan) =>
  upright(applyAlg(HOLDS[plan.hold].turns.reduce(applyTurn, cube), plan.steps.flatMap(({ moves }) => moves).join(' '))).join() === SOLVED.join();

/** A cube on which only the given algorithm is left to do, with white underneath. */
const leftWith = (alg: string, auf = '') => {
  const back = alg.split(' ').reverse().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`)).join(' ');
  return upright(applyAlg(SOLVED, `x2 ${auf} ${back}`));
};

test.each(LEVELS['333'])('finds the way on from every last layer for $id', ({ sets }) => {
  for (const list of ['full-pll', 'full-oll', 'coll'] as const) {
    for (const { algs } of casesOf(list)) {
      // Held some way already, which takes one search. Otherwise it takes three.
      for (const [auf, hold] of [['', HOLD], ['U', HOLD + 1]] as const) {
        const cube = leftWith(algs[0], auf);
        const { plans } = answer({ event: '333', cube, colours: [0], sets, unknown: [], hold });
        expect(plans.length).toBeGreaterThan(0);
        for (const plan of plans) {
          expect(isSolved(cube, plan)).toBe(true);
          expect(plan.steps.every(({ part }) => part >= 2)).toBe(true);
        }
      }
    }
  }
});

test('sees that the top is flat already', () => {
  const [{ algs: [jPerm] }] = casesOf('full-pll').filter(({ name }) => name === 'Jb Perm');
  const { plans: [plan] } = answer({ event: '333', cube: leftWith(jPerm), colours: [0], sets: LEVELS['333'][4].sets, unknown: [] });
  expect(plan.steps.map(({ caseName }) => caseName)).toEqual(['Jb Perm']);
});

test('gets there with the cases somebody knows, over and over if need be', () => {
  // Nothing but Sune for the corners, one shape for the edges, and one of each kind for the PLL.
  const known = ['OLL 27 - Sune', 'Line Edges', 'I Edges', 'Adjacent', 'Ua Perm', 'Ub Perm'];
  const unknown = (['2-look-oll', '2-look-pll'] as const).flatMap((list) =>
    casesOf(list).filter(({ name }) => !known.some((own) => name === own || name.startsWith(`${own} `))).map(({ name }) => `${list}:${name}`));
  expect(unknown.length).toBeGreaterThan(5);
  for (const list of ['full-pll', 'full-oll'] as const) {
    for (const { algs } of casesOf(list)) {
      const cube = leftWith(algs[0]);
      const { plans: [plan] } = answer({ event: '333', cube, colours: [0], sets: LEVELS['333'][0].sets, unknown, hold: HOLD });
      expect(isSolved(cube, plan)).toBe(true);
      expect(plan.steps.some(({ caseId }) => caseId && unknown.includes(caseId))).toBe(false);
    }
  }
});

test.each([
  ['vls', 'VLS 3', 'back right'],
  // Another slot has a case that looks just like this one.
  ['zbls', "X- X L'", 'front right'],
] as const)('knows a last pair of %s from every side: %s', (list, name, slot) => {
  const alg = casesOf(list).find((one) => one.name === name)!.algs[0].split(' ');
  const hold = HOLDS.findIndex(({ faces }) => faces[0] === 3);
  const turned = ['', 'y', 'y2', "y'"].map((spin) => {
    const question: Question = { event: '333', cube: leftWith(alg.join(' '), spin), colours: [0], sets: [...LEVELS['333'][1].sets, list], unknown: [], hold };
    const [{ caseName, facts, moves }] = answer(question).plans[0].steps;
    expect(caseName).toBe(name);
    expect(facts.slot).toBe(slot);
    expect(moves.slice(-alg.length)).toEqual(alg);
    return moves.slice(0, -alg.length).join(' ');
  });
  // The cube is turned once at most, and not at all when it is held right.
  expect(turned.sort()).toEqual(['', 'y', "y'", 'y2']);
});
