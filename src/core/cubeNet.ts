/** Faces in the order their stickers are listed. */
export const FACES = 'URFDLB';

export type Vector = readonly [number, number, number];

/** Which way each face points, with x to the right, y down and z towards the viewer. */
export const NORMALS: readonly Vector[] = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], [0, 0, -1]];
const ROTATIONS: Record<string, string> = { x: 'R', y: 'U', z: 'F' };

/** Where a sticker sits when the cube is unfolded. `right` and `down` are measured from the face's middle. */
const place = (face: number, right: number, down: number, edge: number): Vector =>
  ([[right, -edge, down], [edge, down, -right], [right, down, edge], [right, edge, -down], [-edge, down, right], [-right, down, -edge]] as const)[face];

/** A quarter turn about an axis, clockwise for someone looking at the positive end when `way` is 1. */
export const rotate = ([x, y, z]: Vector, axis: number, way: number): Vector =>
  axis === 0 ? [x, -z * way, y * way] : axis === 1 ? [z * way, y, -x * way] : [-y * way, x * way, z];

/** The middle of the small cube under every sticker, in steps of two from the centre, and where the sticker faces. */
export const stickerSpots = (size: number): { at: Vector; normal: Vector }[] =>
  Array.from({ length: 6 * size * size }, (_, i) => {
    const f = Math.floor(i / (size * size));
    const [row, column] = [Math.floor((i % (size * size)) / size), i % size];
    return { at: place(f, 2 * column - size + 1, 2 * row - size + 1, size - 1), normal: NORMALS[f] };
  });

const cache = new Map<string, number[]>();

/** For each sticker's place, the place its colour comes from when `layers` layers turn a quarter clockwise. */
function quarterTurn(size: number, face: number, layers: number): number[] {
  const key = `${size} ${face} ${layers}`;
  const known = cache.get(key);
  if (known) return known;
  const edge = size - 1;
  const spots = stickerSpots(size);
  const id = (at: Vector, normal: Vector) => [...at, ...normal].map((n) => n + 0).join();
  const indexOf = new Map(spots.map(({ at, normal }, i) => [id(at, normal), i]));
  const axis = NORMALS[face].findIndex((n) => n !== 0);
  const way = NORMALS[face][axis];
  const from = spots.map((_, i) => i);
  spots.forEach(({ at, normal }, i) => {
    if (at[axis] * way <= edge - 2 * layers) return;
    from[indexOf.get(id(rotate(at, axis, way), rotate(normal, axis, way)))!] = i;
  });
  cache.set(key, from);
  return from;
}

/** What the layers in the middle do, as turns of the whole cube and of the sides that stay. */
const INSIDE: Record<string, string> = { M: "x' R L'", E: "y' U D'", S: "z F' B" };
const TIMES: Record<string, number> = { '': 1, 2: 2, "'": 3 };
/** Moves with a layer inside turned alone, by the ones that begin at a side. */
const byOuter = (move: string): string[] => {
  const [, count, letter, turns] = /^(\d?)([URFDLBMES])(['2]?)$/.exec(move) ?? [];
  if (!letter) return [move];
  const same = letter in INSIDE ? INSIDE[letter] : Number(count) > 1 ? `${count}${letter}w ${Number(count) > 2 ? `${Number(count) - 1}${letter}w'` : `${letter}'`}` : null;
  return same ? Array.from({ length: TIMES[turns] }).flatMap(() => same.split(' ')) : [move];
};

/** The face letter on every sticker after a scramble: faces in the order URFDLB, each read row by row. */
export function cubeNet(size: number, scramble: string): string {
  let stickers = [...FACES].flatMap((face) => Array<string>(size * size).fill(face));
  for (const move of scramble.split(/\s+/).filter(Boolean).flatMap(byOuter)) {
    const [, count, letter, wide, turns] = /^(\d?)([URFDLBxyz])(w?)(['2]?)$/.exec(move) ?? [];
    if (!letter) throw new Error(`Not a cube move: ${move}`);
    const layers = letter in ROTATIONS ? size : wide ? Number(count || 2) : 1;
    const from = quarterTurn(size, FACES.indexOf(ROTATIONS[letter] ?? letter), layers);
    for (let i = turns === '2' ? 2 : turns === "'" ? 3 : 1; i > 0; i--) stickers = from.map((place) => stickers[place]);
  }
  return stickers.join('');
}
