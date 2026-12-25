import { min2phase } from '../../vendor/cstimer/min2phase.js';
import { sq1 } from '../../vendor/cstimer/square1.js';
import { scramble2x2, scramblePyraminx, scrambleSkewb } from './smallPuzzles';

/*
 * Each makes a random state and the moves that lead to it. The first scramble of a puzzle takes about a
 * sixth of a second and later ones about a hundredth. They run in a worker, so the page never stutters.
 */

const cube = new min2phase.Search();

export const QUICK = {
  // csTimer's solver: at most 21 moves, trying 50 more ways to find a shorter scramble.
  '333': () => cube.solution(min2phase.randomCube(), 21, 1e9, 50, 2).trim().replace(/\s+/g, ' '),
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
