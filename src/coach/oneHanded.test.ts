import { describe, expect, test } from 'vitest';
import { applyAlg, SOLVED } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { readChoices } from './choices';
import { answer } from './coach';
import { countTurns, mirrored, split } from './cube';
import { effort } from './fingers';
import { withHands, type Hand } from './hands';
import type { Plan } from './plan';
import { isSolvedAs } from './positions';
import { review } from './review';
import { LEVELS } from './sets';
import { HOLDS } from '../core/cube3';

const SCRAMBLES = Array.from({ length: 6 }, () => QUICK['333']());
const sets = LEVELS['333oh'][4].sets;
const planFor = (scramble: string, hand?: Hand): Plan =>
  answer({ event: hand ? '333oh' : '333', hand, cube: applyAlg(SOLVED, scramble), colours: [0], sets, unknown: [] }).plans[0];
const movesOf = ({ hold, steps }: Plan) => [...split(HOLDS[hold].name), ...steps.flatMap(({ moves }) => moves)];
const share = (plans: Plan[], letters: string) => {
  const moves = plans.flatMap(({ steps }) => steps.flatMap(({ moves }) => moves));
  return moves.filter(([letter]) => letters.includes(letter)).length / moves.length;
};

describe('solving with one hand', () => {
  test.each(['left', 'right'] as const)('solves every scramble with the %s hand', (hand) => {
    for (const scramble of SCRAMBLES) {
      const cube = movesOf(planFor(scramble, hand)).reduce(applyAlg, applyAlg(SOLVED, scramble));
      expect(isSolvedAs('333oh', cube), scramble).toBe(true);
    }
  });

  test('hardly turns the side that lies in the hand', () => {
    const [left, right] = (['left', 'right'] as const).map((hand) => SCRAMBLES.map((scramble) => planFor(scramble, hand)));
    expect(share(left, 'L')).toBeLessThan(0.08);
    expect(share(left, 'R')).toBeGreaterThan(0.25);
    expect(share(right, 'R')).toBeLessThan(0.08);
    expect(share(right, 'L')).toBeGreaterThan(0.25);
  });

  test('one hand does what the other does in a mirror', () => {
    const alg = split("R U R' U' R' F R F'");
    const beats = (hand: Hand, moves: string[]) => withHands(hand, () => effort(moves));
    expect(beats('right', mirrored(alg))).toBeCloseTo(beats('left', alg));
    expect(beats('left', mirrored(alg))).toBeGreaterThan(beats('left', alg));
  });

  test('leaves two hands as they were', () => {
    const before = planFor(SCRAMBLES[0]);
    planFor(SCRAMBLES[0], 'left');
    expect(planFor(SCRAMBLES[0])).toEqual(before);
  });

  test("goes over the coach's own solve and finds nothing wrong", () => {
    const [scramble] = SCRAMBLES;
    const moves = movesOf(planFor(scramble, 'left'));
    const own = review({ event: '333oh', hand: 'left', cube: applyAlg(SOLVED, scramble), solve: { moves }, sets, unknown: [] });
    expect(own.isSolved).toBe(true);
    expect(own.turns).toBe(countTurns(moves));
    expect(own.steps.some(({ grade }) => grade === 'mistake' || grade === 'blunder')).toBe(false);
  });

  test('begins with what somebody knows with two hands', () => {
    const { sets, hand } = readChoices({ sets: { '333': ['2-look-oll', '2-look-pll', 'coll'] } });
    expect(sets['333oh']).toEqual(sets['333']);
    expect(hand).toBe('left');
    expect(readChoices({ sets: { '333': ['coll'], '333oh': [] } }).sets['333oh']).not.toContain('coll');
  });
});
