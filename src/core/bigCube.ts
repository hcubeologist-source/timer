import { axisOf, type Stickers } from './cube3';
import { FACES, NORMALS, rotate, stickerSpots, type Vector } from './cubeNet';

/* A 4x4 or 5x5 as stickers: faces in the order URFDLB and each face row by row, like the other cubes. */

/** A quarter turn of any of the layers along an axis. `way` 1 is clockwise seen from the positive end. */
export interface BigTurn {
  axis: 0 | 1 | 2;
  way: 1 | -1;
  /** Which layers move, counted from the negative end, as bits. */
  layers: number;
}

export const takes = ({ layers }: BigTurn, layer: number) => ((layers >> layer) & 1) === 1;
const idOf = (at: Vector, normal: Vector) => [...at, ...normal].map((n) => n + 0).join();
const LEADERS: Record<string, string> = { M: 'L', E: 'D', S: 'F', x: 'R', y: 'U', z: 'F' };

export function bigCube(size: 4 | 5) {
  const area = size * size;
  const all = (1 << size) - 1;
  /** Where each sticker sits, in steps of two from the middle. */
  const spots = stickerSpots(size);
  const solved: Stickers = Uint8Array.from({ length: 6 * area }, (_, i) => Math.floor(i / area));
  const layerAt = (n: number) => (n + size - 1) / 2;
  const indexOf = new Map(spots.map(({ at, normal }, i) => [idOf(at, normal), i]));
  const sources = new Map<number, Uint8Array>();

  /** For each place, the place its colour comes from. */
  function sourceOf(turn: BigTurn): Uint8Array {
    const { axis, way, layers } = turn;
    const key = axis * 100 + layers * 2 + (way === 1 ? 1 : 0);
    let from = sources.get(key);
    if (!from) {
      from = Uint8Array.from(spots, (_, i) => i);
      spots.forEach(({ at, normal }, i) => {
        if (takes(turn, layerAt(at[axis]))) from![indexOf.get(idOf(rotate(at, axis, way), rotate(normal, axis, way)))!] = i;
      });
      sources.set(key, from);
    }
    return from;
  }
  const applyTurn = (stickers: Stickers, turn: BigTurn): Stickers => sourceOf(turn).map((place) => stickers[place]);

  /**
   * Reads the notation of the WCA, with Rw for two layers and 3Rw for three. A number without the w is that
   * layer alone, so 2R is the one next to R. On a 4x4, M, E and S take both layers in the middle, as if it were
   * a 3x3, and on a 5x5 the one in the middle.
   */
  function parse(alg: string): BigTurn[] {
    return alg.split(/[\s()]+/).filter(Boolean).flatMap((token) => {
      const [, count, letter, wide, turns] = /^([2-4]?)([URFDLBMESxyz])(w?)(2'?|')?$/.exec(token) ?? [];
      const isWhole = Number(count || 1) >= size;
      // On a 4x4 the third layer alone is the second from the other side.
      if (!letter || isWhole || (letter in LEADERS && (count || wide)) || (size === 4 && count === '3' && !wide) || (count === '4' && !wide)) throw new Error(`Not a ${size}x${size} move: ${token}`);
      const face = FACES.indexOf(LEADERS[letter] ?? letter);
      const axis = axisOf(face);
      const side = NORMALS[face][axis] as 1 | -1;
      const depth = wide ? Number(count || 2) : 1;
      /** Counted from the side the letter names. */
      const near = 'xyz'.includes(letter) ? all : letter in LEADERS ? (size === 4 ? 0b0110 : 0b00100) : count && !wide ? 1 << (Number(count) - 1) : (1 << depth) - 1;
      const layers = side === -1 ? near : Array.from({ length: size }, (_, i) => ((near >> i) & 1) << (size - 1 - i)).reduce((bits, bit) => bits | bit, 0);
      const turn: BigTurn = { axis, layers, way: (side * (turns === "'" ? -1 : 1)) as 1 | -1 };
      return turns?.startsWith('2') ? [turn, turn] : [turn];
    });
  }
  const apply = (stickers: Stickers, alg: string) => parse(alg).reduce(applyTurn, stickers);

  /** Of a centre and of an edge, all but the corners of a side. */
  const inner = Array.from({ length: size - 2 }, (_, i) => i + 1);
  const isAlike = (stickers: Stickers, places: number[]) => places.every((place) => stickers[place] === stickers[places[0]]);
  const middle = Math.floor(size / 2);
  const outline = [0, middle, size - 1];
  const parts = Array.from({ length: 6 }, (_, face) => {
    const at = (row: number, column: number) => face * area + row * size + column;
    return [inner.flatMap((row) => inner.map((column) => at(row, column))), inner.map((n) => at(0, n)), inner.map((n) => at(size - 1, n)), inner.map((n) => at(n, 0)), inner.map((n) => at(n, size - 1))];
  }).flat();
  /**
   * The 3x3 it is once its centres and edges are done: corners, one sticker of every edge, and one of every
   * centre. Null while something is not done.
   */
  function asCube3(stickers: Stickers): Stickers | null {
    if (!parts.every((places) => isAlike(stickers, places))) return null;
    return Uint8Array.from({ length: 54 }, (_, i) => stickers[Math.floor(i / 9) * area + outline[Math.floor((i % 9) / 3)] * size + outline[i % 3]]);
  }

  /** A move of a 3x3 as it is done on a big cube whose edges and centres are done. */
  const onBig = (move: string) => (/^[urfdlb]/.test(move) ? `${size - 1}${move[0].toUpperCase()}w${move.slice(1)}` : move);

  return { size, area, spots, solved, sourceOf, applyTurn, parse, apply, asCube3, onBig };
}
export type BigCube = ReturnType<typeof bigCube>;
