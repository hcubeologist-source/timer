import { min2phase } from '../../vendor/cstimer/min2phase.js';
import { sq1 } from '../../vendor/cstimer/square1.js';
import { scramble2x2, scramblePyraminx, scrambleSkewb } from './smallPuzzles';

/*
 * Each makes a random state and the moves that lead to it. The first scramble of a puzzle takes about a
 * sixth of a second and later ones about a hundredth. They run in a worker, so the page never stutters.
 */

const cube = new min2phase.Search();

/** Moves that lead from a solved cube to this one. At most 21, trying 50 more ways to find fewer. */
export const movesTo = (facelets: string) => cube.solution(facelets, 21, 1e9, 50, 2).trim().replace(/\s+/g, ' ');

export const QUICK = {
  // csTimer's solver.
  '333': () => movesTo(min2phase.randomCube()),
  '222': scramble2x2,
  pyram: scramblePyraminx,
  skewb: scrambleSkewb,
  // Also csTimer's.
  sq1: () =>
    sq1
      .getRandomScramble()
      .match(/\/|-?\d,-?\d/g)!
      .map((part) => (part === '/' ? part : `(${part.replace(',', ', ')})`))
      .join(' '),
};
