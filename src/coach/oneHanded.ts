import others from './algsOneHanded.json';
import { mirrored, split, uprightAfter, movesOf } from './cube';
import { turningHands } from './hands';

/*
 * More ways to do each case than the one people learn first. With one hand, another one is often much easier.
 * scripts/import-algs.mjs makes the file.
 */

const lists = others as Record<string, string[]>;

/** Without the turns before and after that only bring the case round, as the search adds those itself. */
function bare(alg: string): string[] {
  const moves = split(alg);
  const isAround = (move: string) => /^[Uy]/.test(move);
  const from = moves.findIndex((move) => !isAround(move));
  const own = moves.slice(from, moves.findLastIndex((move) => !isAround(move)) + 1);
  return [...own, ...uprightAfter(movesOf(own)).names];
}

/** They end with the cube the way up it began. In a mirror they solve a case of the same list, for the other hand. */
export function otherAlgs(list: string): string[][] {
  const algs = (lists[list] ?? []).map(bare);
  return turningHands() === 'right' ? [...algs, ...algs.map(mirrored)] : algs;
}
export const everyOther = () => Object.values(lists).flatMap((algs) => algs.map((alg) => split(alg)));
