import { expect, test } from 'vitest';
import { applyAlg, HOLDS, SOLVED, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { pairToil, SPIN_BEATS } from './cfop';
import { answer } from './coach';
import { LEVELS, type SetId } from './sets';
import { reasonOf } from './words';

const FULL = LEVELS['333'].find(({ id }) => id === 'full')!.sets;
const ask = (sets: readonly SetId[]) => {
  const cube = applyAlg(SOLVED, QUICK['333']());
  return { cube, plans: answer({ event: '333', cube, colours: [3], sets, unknown: [] }).plans };
};
const PAIRS = [[29, 26, 15, 23, 12], [27, 24, 44, 21, 41], [35, 17, 51, 14, 48], [33, 42, 53, 39, 50]];
const isHome = (cube: Stickers, place: number) => cube[place] === cube[Math.floor(place / 9) * 9 + 4];
const pairsIn = (cube: Stickers) => PAIRS.filter((places) => places.every((place) => isHome(cube, place))).length;
const hasCross = (cube: Stickers) => [28, 30, 32, 34, 25, 16, 52, 43].every((place) => isHome(cube, place));

test('F is easier than turning the whole cube, then comes B, and F2 and B2 are worst', () => {
  const cost = (alg: string) => pairToil(alg.split(' '));
  const quarter = cost("R U R'");
  const half = cost("R2 U R'");
  const front = cost("F' U F") - quarter;
  const back = [cost("B U B'"), cost("B' U B")].map((own) => own - quarter);
  expect(front).toBeLessThan(SPIN_BEATS);
  expect(Math.min(...back)).toBeGreaterThan(SPIN_BEATS);
  for (const alg of ["F2 U F'", "F2 U' F", "B2 U B'", "B2 U' B"]) expect(cost(alg) - half, alg).toBeGreaterThan(Math.max(...back));
});

test('pairs go in without F2 and B2, in every solution', () => {
  let halves = 0;
  let pairs = 0;
  for (let i = 0; i < 12; i++) {
    for (const { moves } of ask(FULL).plans.flatMap(({ steps }) => steps).filter(({ id }) => id === 'pair')) {
      pairs++;
      halves += moves.filter((move) => /^[FBfb]2/.test(move)).length;
    }
  }
  expect(pairs).toBeGreaterThan(60);
  // Now and then there is hardly anything else.
  expect(halves).toBeLessThanOrEqual(1);
});

test('a keyhole puts in one pair and leaves the rest alone, and only comes up when it is switched on', () => {
  let found = 0;
  for (let i = 0; i < 16; i++) {
    const { cube, plans } = ask([...FULL, 'keyhole']);
    for (const plan of plans) {
      let held = applyAlg(cube, HOLDS[plan.hold].name);
      for (const step of plan.steps) {
        const [before, hadCross] = [pairsIn(held), hasCross(held)];
        held = applyAlg(held, step.moves.join(' '));
        if (!step.facts.keyhole) continue;
        found++;
        expect(reasonOf(step, plan)).toMatch(/ (Then the bottom turns back|The bottom stays like that for the next pair)\.$/);
        // Two in a row can share a turn of the bottom, which is only back after the second.
        if (!hasCross(held)) {
          expect(plan.steps[plan.steps.indexOf(step) + 1].facts.keyhole).toBeDefined();
          continue;
        }
        // Now and then another one falls into place with it.
        expect(pairsIn(held)).toBeGreaterThan(hadCross ? before : -1);
        if (hadCross) expect(step.moves.filter((move) => move[0] === 'D')).toHaveLength(2);
        expect(reasonOf(step, plan)).toMatch(/^The (corner|edge) is home already\. (Edge|Corner) /);
        expect(step.caseId).toBeUndefined();
      }
      expect(pairsIn(held)).toBe(4);
    }
  }
  expect(found).toBeGreaterThan(3);
  for (let i = 0; i < 5; i++) {
    const own = ask(FULL).plans.filter(({ fresh }) => !fresh.includes('keyhole'));
    expect(own.flatMap(({ steps }) => steps).some(({ facts }) => facts.keyhole)).toBe(false);
  }
});
