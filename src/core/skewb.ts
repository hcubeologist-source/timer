import type { Stickers } from './cube3';
import { NORMALS, rotate, stickerSpots, type Vector } from './cubeNet';

/*
 * A Skewb as 30 stickers: faces in the order URFDLB, each with its centre first and then its corners, read like
 * a page. Every turn takes half of the puzzle a third of the way round one of its corners. There are two ways
 * to write that. Scrambles go by the WCA, with four letters for four of the corners. Solutions go by the
 * corners as they are held: R, F, L and B on top and r, f, l and b underneath, as people write algorithms.
 */

export const SKEWB_CORNERS = 'FRBLfrbl';
/** Where each corner is, with x to the right, y down and z towards the viewer. */
export const CORNER_AT: readonly Vector[] = [[1, -1, 1], [1, -1, -1], [-1, -1, -1], [-1, -1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1], [-1, 1, 1]];
const WHOLE = 'xyz';
/** The same corners as the WCA names them. */
const BY_WCA: Record<string, string> = { U: 'B', R: 'r', L: 'l', B: 'b' };
/** Four turns with a name of their own, as algorithms are made of. */
const HAMMERS: Record<string, string> = { S: "R' F R F'", H: "F R' F' R" };

/** A third of a turn about a corner, or a quarter of the whole puzzle. `way` 1 is clockwise from outside. */
export interface SkewbTurn {
  /** 0 to 7 for a corner, then x, y and z. */
  axis: number;
  way: 1 | -1;
}
export const isWhole = ({ axis }: Pick<SkewbTurn, 'axis'>) => axis > 7;

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Takes a point round with a turn. */
export function carried({ axis, way }: SkewbTurn, v: Vector): Vector {
  if (axis > 7) return rotate(v, axis - 8, axis === 9 ? -way : way);
  const a = CORNER_AT[axis];
  const along = dot(a, v);
  const cross = [a[1] * v[2] - a[2] * v[1], a[2] * v[0] - a[0] * v[2], a[0] * v[1] - a[1] * v[0]];
  return [0, 1, 2].map((i) => (a[i] * along - v[i] + way * cross[i]) / 2 + 0) as unknown as Vector;
}

const CORNER_SPOTS = stickerSpots(2);
/** Where each sticker is and which way it faces. */
export const SKEWB_SPOTS: readonly { at: Vector; normal: Vector; face: number }[] = NORMALS.flatMap((normal, face) => [
  { at: normal, normal, face }, ...CORNER_SPOTS.slice(face * 4, face * 4 + 4).map(({ at }) => ({ at, normal, face })),
]);
export const SKEWB: Stickers = Uint8Array.from(SKEWB_SPOTS, ({ face }) => face);

/** Whether a sticker moves along with a turn. */
export const isTaken = (turn: SkewbTurn, sticker: number) => isWhole(turn) || dot(CORNER_AT[turn.axis], SKEWB_SPOTS[sticker].at) > 0;

const idOf = (at: Vector, normal: Vector) => [...at, ...normal].map((n) => n + 0).join();
const indexOf = new Map(SKEWB_SPOTS.map(({ at, normal }, i) => [idOf(at, normal), i]));
const sources = new Map<number, Uint8Array>();

/** For each place, the place its sticker comes from. */
export function skewbSource(turn: SkewbTurn): Uint8Array {
  const key = turn.axis * 2 + Number(turn.way === 1);
  let from = sources.get(key);
  if (!from) {
    from = Uint8Array.from(SKEWB_SPOTS, (_, i) => i);
    SKEWB_SPOTS.forEach(({ at, normal }, i) => {
      if (isTaken(turn, i)) from![indexOf.get(idOf(carried(turn, at), carried(turn, normal)))!] = i;
    });
    sources.set(key, from);
  }
  return from;
}

export const turnSkewb = (stickers: Stickers, turn: SkewbTurn): Stickers => skewbSource(turn).map((place) => stickers[place]);

/** Reads a solution. S and H are the sledgehammer and the hedgeslammer. */
export function parseSkewb(alg: string): SkewbTurn[] {
  return alg.split(/\s+/).filter(Boolean).flatMap((token): SkewbTurn[] => {
    const [, letter, amount] = /^([FRBLfrblxyzSH])(2'?|')?$/.exec(token) ?? [];
    if (!letter) throw new Error(`Not a Skewb move: ${token}`);
    // One hammer is the other one backwards.
    if (letter in HAMMERS) return parseSkewb(HAMMERS[amount === "'" ? (letter === 'S' ? 'H' : 'S') : letter]);
    const back = amount === "'";
    if (WHOLE.includes(letter)) return Array.from({ length: amount?.[0] === '2' ? 2 : 1 }, () => ({ axis: 8 + WHOLE.indexOf(letter), way: back ? -1 : 1 }));
    // Twice one way is once the other way.
    return [{ axis: SKEWB_CORNERS.indexOf(letter), way: back || amount === '2' ? -1 : 1 }];
  });
}
/** A solution with the hammers written out. */
export const writtenOut = (moves: readonly string[]) =>
  moves.flatMap((move) => (move[0] in HAMMERS ? HAMMERS[move.endsWith("'") ? (move[0] === 'S' ? 'H' : 'S') : move[0]].split(' ') : [move]));

/** Moves written as the WCA does, as solutions are written. */
export const fromWca = (moves: readonly string[]) =>
  moves.map((move) => {
    const letter = BY_WCA[move[0]];
    if (!letter && !WHOLE.includes(move[0])) throw new Error(`Not a move of a Skewb scramble: ${move}`);
    return (letter ?? move[0]) + move.slice(1);
  });

export const applySkewb = (stickers: Stickers, alg: string) => parseSkewb(alg).reduce(turnSkewb, stickers);
/** A Skewb once it is scrambled, with white on top and green in front before. */
export const scrambledSkewb = (scramble: string) => applySkewb(SKEWB, fromWca(scramble.split(/\s+/).filter(Boolean)).join(' '));
