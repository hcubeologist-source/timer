import { applyAlg, HOLDS, type Stickers } from '../core/cube3';
import { applyAlg4 } from '../core/cube4';
import { applyPyraminx, PYRAMINX_HOLDS } from '../core/pyraminx';
import { applySkewb } from '../core/skewb';
import { isRotation, split } from './cube';
import type { CoachEvent } from './sets';

/* Any puzzle the coach knows, as somebody holds it while they solve it their own way. */

const APPLY: Record<CoachEvent, (cube: Stickers, move: string) => Stickers> = { '333': applyAlg, '333oh': applyAlg, '222': applyAlg, '444': applyAlg4, pyram: applyPyraminx, skewb: applySkewb };
export const afterMoves = (event: CoachEvent, cube: Stickers, moves: readonly string[]) => moves.reduce(APPLY[event], cube);

/** How many stickers a side has, and which of them have to match. A 2x2 is drawn as the corners of a 3x3. */
const SIDES: Record<CoachEvent, { size: number; count: number }> = {
  '333': { size: 9, count: 6 }, '333oh': { size: 9, count: 6 }, '222': { size: 9, count: 6 }, '444': { size: 16, count: 6 }, pyram: { size: 9, count: 4 }, skewb: { size: 5, count: 6 },
};
const CORNERS = [0, 2, 6, 8];
export const isUniform = (cube: Stickers, places: readonly number[]) => places.every((place) => cube[place] === cube[places[0]]);
export function isSolvedAs(event: CoachEvent, cube: Stickers): boolean {
  const { size, count } = SIDES[event];
  const own = event === '222' ? CORNERS : Array.from({ length: size }, (_, i) => i);
  return Array.from({ length: count }, (_, side) => side * size).every((first) => isUniform(cube, own.map((place) => first + place)));
}

const CUBE_HOLDS = HOLDS.map(({ name }) => split(name));
/** All the ways to hold it, as turns of the whole puzzle. */
export const holdsOf = (event: CoachEvent): readonly string[][] => (event === 'pyram' ? PYRAMINX_HOLDS.map(({ turns }) => turns) : CUBE_HOLDS);

/** How somebody took the puzzle before these moves, if they solve it one way or another. Null if they do not. */
export const takenFor = (event: CoachEvent, cube: Stickers, moves: readonly string[]): string[] | null =>
  moves.every(isRotation) ? null : holdsOf(event).find((turns) => isSolvedAs(event, afterMoves(event, cube, [...turns, ...moves]))) ?? null;
