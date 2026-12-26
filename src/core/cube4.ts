import { axisOf, type Stickers } from './cube3';
import { FACES, NORMALS, rotate, stickerSpots, type Vector } from './cubeNet';

/* A 4x4 as 96 stickers: faces in the order URFDLB and each face row by row, like the other cubes. */

/** Where each sticker sits, in steps of two from the middle, so a layer is at -3, -1, 1 or 3. */
export const SPOTS4 = stickerSpots(4);
export const SOLVED4: Stickers = Uint8Array.from({ length: 96 }, (_, i) => Math.floor(i / 16));

/** A quarter turn of any of the four layers along an axis. `way` 1 is clockwise seen from the positive end. */
export interface BigTurn {
  axis: 0 | 1 | 2;
  way: 1 | -1;
  /** Which layers move, counted from the negative end, as bits. */
  layers: number;
}

const ALL = 0b1111;
const INNER = 0b0110;
const layerAt = (n: number) => (n + 3) / 2;
export const takes4 = ({ layers }: BigTurn, layer: number) => ((layers >> layer) & 1) === 1;

const idOf = (at: Vector, normal: Vector) => [...at, ...normal].map((n) => n + 0).join();
const indexOf = new Map(SPOTS4.map(({ at, normal }, i) => [idOf(at, normal), i]));
const sources = new Map<number, Uint8Array>();

/** For each place, the place its colour comes from. */
export function sourceOf4(turn: BigTurn): Uint8Array {
  const { axis, way, layers } = turn;
  const key = axis * 100 + layers * 2 + (way === 1 ? 1 : 0);
  let from = sources.get(key);
  if (!from) {
    from = Uint8Array.from(SPOTS4, (_, i) => i);
    SPOTS4.forEach(({ at, normal }, i) => {
      if (takes4(turn, layerAt(at[axis]))) from![indexOf.get(idOf(rotate(at, axis, way), rotate(normal, axis, way)))!] = i;
    });
    sources.set(key, from);
  }
  return from;
}

export const applyTurn4 = (stickers: Stickers, turn: BigTurn): Stickers => sourceOf4(turn).map((place) => stickers[place]);

const LEADERS: Record<string, string> = { M: 'L', E: 'D', S: 'F', x: 'R', y: 'U', z: 'F' };

/**
 * Reads the notation of the WCA, with Rw for two layers and 3Rw for three. A number without the w is that
 * layer alone, so 2R is the one next to R. M, E and S take both layers in the middle, as if it were a 3x3.
 */
export function parseAlg4(alg: string): BigTurn[] {
  return alg.split(/[\s()]+/).filter(Boolean).flatMap((token) => {
    const [, count, letter, wide, turns] = /^([23]?)([URFDLBMESxyz])(w?)(2'?|')?$/.exec(token) ?? [];
    if (!letter || (letter in LEADERS && (count || wide)) || (count === '3' && !wide)) throw new Error(`Not a 4x4 move: ${token}`);
    const face = FACES.indexOf(LEADERS[letter] ?? letter);
    const axis = axisOf(face);
    const side = NORMALS[face][axis] as 1 | -1;
    const depth = wide ? Number(count || 2) : 1;
    /** Counted from the side the letter names. */
    const near = 'xyz'.includes(letter) ? ALL : letter in LEADERS ? INNER : count && !wide ? 1 << (Number(count) - 1) : (1 << depth) - 1;
    const layers = side === -1 ? near : [0, 1, 2, 3].reduce((bits, i) => bits | (((near >> i) & 1) << (3 - i)), 0);
    const turn: BigTurn = { axis, layers, way: (side * (turns === "'" ? -1 : 1)) as 1 | -1 };
    return turns?.startsWith('2') ? [turn, turn] : [turn];
  });
}

export const applyAlg4 = (stickers: Stickers, alg: string) => parseAlg4(alg).reduce(applyTurn4, stickers);

const CORNER_ROW = [0, 2, 3];
/**
 * The 3x3 it is once its centres and edges are done: corners, the first sticker of every edge, and a sticker
 * of every centre. Null while something is not done.
 */
export function asCube3(stickers: Stickers): Stickers | null {
  for (let face = 0; face < 6; face++) {
    const at = (row: number, column: number) => stickers[face * 16 + row * 4 + column];
    if ([at(1, 2), at(2, 1), at(2, 2)].some((colour) => colour !== at(1, 1))) return null;
    if (at(0, 1) !== at(0, 2) || at(3, 1) !== at(3, 2) || at(1, 0) !== at(2, 0) || at(1, 3) !== at(2, 3)) return null;
  }
  return Uint8Array.from({ length: 54 }, (_, i) => stickers[Math.floor(i / 9) * 16 + CORNER_ROW[Math.floor((i % 9) / 3)] * 4 + CORNER_ROW[i % 3]]);
}

/** A move of a 3x3 as it is done on a 4x4 whose edges and centres are done. */
export const onCube4 = (move: string) => (/^[urfdlb]/.test(move) ? `3${move[0].toUpperCase()}w${move.slice(1)}` : move);
