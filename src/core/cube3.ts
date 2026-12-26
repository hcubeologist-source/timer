import { FACES, NORMALS, rotate, stickerSpots, type Vector } from './cubeNet';

/** The colour on each of the 54 places, faces in the order URFDLB and each face row by row. */
export type Stickers = Uint8Array;

/**
 * A quarter turn. `layer` is its place along the axis, from -1 to 1. A wide turn takes the two layers on
 * either side of a half, and null is the whole cube. `way` is the direction in space: 1 is clockwise for
 * someone looking at the positive end.
 */
export interface LayerTurn {
  axis: 0 | 1 | 2;
  layer: -1 | -0.5 | 0 | 0.5 | 1 | null;
  way: 1 | -1;
}

/** Whether the layer at `place` moves along with a turn of `layer`. */
export const takes = (layer: LayerTurn['layer'], place: number) => layer === null || Math.abs(place - layer) < 1;

/** Where each sticker sits, with the small cubes one apart, and which way it faces. */
export const SPOTS = stickerSpots(3).map(({ at, normal }) => ({
  at: at.map((n) => n / 2) as unknown as Vector,
  normal,
}));

export const SOLVED: Stickers = Uint8Array.from({ length: 54 }, (_, i) => Math.floor(i / 9));

export const opposite = (face: number) => (face + 3) % 6;
export const axisOf = (face: number) => NORMALS[face].findIndex((n) => n !== 0) as 0 | 1 | 2;

const faceTowards = (normal: Vector) => NORMALS.findIndex((other) => other.every((n, i) => n === normal[i] + 0));

/** The face a face becomes when the whole cube is turned. */
export const turnedFace = (face: number, { axis, way }: Pick<LayerTurn, 'axis' | 'way'>) =>
  faceTowards(rotate(NORMALS[face], axis, way));

/** Turning an outer layer as its letter says: `amount` 1 is clockwise seen from that side. */
export function faceTurn(face: number, amount: 1 | -1): LayerTurn {
  const axis = axisOf(face);
  const side = NORMALS[face][axis] as 1 | -1;
  return { axis, layer: side, way: (side * amount) as 1 | -1 };
}

const sources = new Map<string, Uint8Array>();
const spotId = (at: Vector, normal: Vector) => [...at, ...normal].map((n) => n + 0).join();
const spotIndex = new Map(SPOTS.map(({ at, normal }, i) => [spotId(at, normal), i]));

/** For each place, the place its colour comes from. */
export function sourceOf({ axis, layer, way }: LayerTurn): Uint8Array {
  const key = `${axis} ${layer} ${way}`;
  let from = sources.get(key);
  if (!from) {
    from = Uint8Array.from(SPOTS, (_, i) => i);
    SPOTS.forEach(({ at, normal }, i) => {
      if (!takes(layer, at[axis])) return;
      from![spotIndex.get(spotId(rotate(at, axis, way), rotate(normal, axis, way)))!] = i;
    });
    sources.set(key, from);
  }
  return from;
}

export const applyTurn = (stickers: Stickers, turn: LayerTurn): Stickers =>
  sourceOf(turn).map((place) => stickers[place]);

/** The face each letter follows: M turns like L, E like D and S like F. */
const LEADERS: Record<string, string> = { M: 'L', E: 'D', S: 'F', x: 'R', y: 'U', z: 'F' };

/** Reads 3x3 notation, slices, wide turns and rotations included, as quarter turns. */
export function parseAlg(alg: string): LayerTurn[] {
  return alg.split(/[\s()]+/).filter(Boolean).flatMap((token) => {
    const [, letter, w, turns] = /^([URFDLBurfdlbMESxyz])(w?)(2'?|')?$/.exec(token) ?? [];
    if (!letter) throw new Error(`Not a 3x3 move: ${token}`);
    const leader = faceTurn(FACES.indexOf(LEADERS[letter] ?? letter.toUpperCase()), turns === "'" ? -1 : 1);
    const wide = w !== '' || 'urfdlb'.includes(letter);
    const layers = 'xyz'.includes(letter) ? [null] : 'MES'.includes(letter) ? [0 as const] : wide ? [leader.layer, 0 as const] : [leader.layer];
    const once = layers.map((layer): LayerTurn => ({ ...leader, layer }));
    return turns?.startsWith('2') ? [...once, ...once] : once;
  });
}

export const applyAlg = (stickers: Stickers, alg: string) => parseAlg(alg).reduce(applyTurn, stickers);

/** The 24 ways to hold the cube, each with the rotation that gets there from white on top, green in front. */
export const HOLDS: { name: string; turns: LayerTurn[]; faces: number[] }[] = (() => {
  const tops = ['', 'z', "z'", 'x', "x'", 'z2'];
  const spins = ['', 'y', "y'", 'y2'];
  return tops.flatMap((top) =>
    spins.map((spin) => {
      const name = `${top} ${spin}`.trim();
      const turns = parseAlg(name);
      return { name, turns, faces: [0, 1, 2, 3, 4, 5].map((face) => turns.reduce(turnedFace, face)) };
    }),
  );
})();

/** The places belonging to the small cube between the given faces. */
export function pieceAt(...faces: number[]): number[] {
  const at = [0, 1, 2].map((axis) => faces.reduce((sum, face) => sum + NORMALS[face][axis], 0));
  return SPOTS.flatMap((spot, i) => (spot.at.every((n, axis) => n === at[axis]) ? [i] : []));
}
