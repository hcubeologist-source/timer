/** Faces in the order their stickers are listed. */
export const FACES = 'URFDLB';

type Vector = readonly [number, number, number];

/** Which way each face points, with x to the right, y down and z towards the viewer. */
const NORMALS: readonly Vector[] = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], [0, 0, -1]];
const ROTATIONS: Record<string, string> = { x: 'R', y: 'U', z: 'F' };

/** Where a sticker sits when the cube is unfolded. `right` and `down` are measured from the face's middle. */
const place = (face: number, right: number, down: number, edge: number): Vector =>
  ([[right, -edge, down], [edge, down, -right], [right, down, edge], [right, edge, -down], [-edge, down, right], [-right, down, -edge]] as const)[face];

/** A quarter turn about an axis, clockwise for someone looking at the positive end when `way` is 1. */
const rotate = ([x, y, z]: Vector, axis: number, way: number): Vector =>
  axis === 0 ? [x, -z * way, y * way] : axis === 1 ? [z * way, y, -x * way] : [-y * way, x * way, z];

const cache = new Map<string, number[]>();

/** For each sticker's place, the place its colour comes from when `layers` layers turn a quarter clockwise. */
function quarterTurn(size: number, face: number, layers: number): number[] {
  const key = `${size} ${face} ${layers}`;
  const known = cache.get(key);
  if (known) return known;
  const edge = size - 1;
  const spots = Array.from({ length: 6 * size * size }, (_, i) => {
    const f = Math.floor(i / (size * size));
    const [row, column] = [Math.floor((i % (size * size)) / size), i % size];
    return { at: place(f, 2 * column - edge, 2 * row - edge, edge), normal: NORMALS[f] };
  });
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

/** The face letter on every sticker after a scramble: faces in the order URFDLB, each read row by row. */
export function cubeNet(size: number, scramble: string): string {
  let stickers = [...FACES].flatMap((face) => Array<string>(size * size).fill(face));
  for (const move of scramble.split(/\s+/).filter(Boolean)) {
    const [, count, letter, wide, turns] = /^(\d?)([URFDLBxyz])(w?)(['2]?)$/.exec(move) ?? [];
    if (!letter) throw new Error(`Not a cube move: ${move}`);
    const layers = letter in ROTATIONS ? size : wide ? Number(count || 2) : 1;
    const from = quarterTurn(size, FACES.indexOf(ROTATIONS[letter] ?? letter), layers);
    for (let i = turns === '2' ? 2 : turns === "'" ? 3 : 1; i > 0; i--) stickers = from.map((place) => stickers[place]);
  }
  return stickers.join('');
}
