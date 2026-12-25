import { CubieCube, SOLVED_FACELET } from '../../vendor/smartcube-web-bluetooth/src/smartcube/cubie-cube';

export { CubieCube, SOLVED_FACELET };

const FACES = 'URFDLB';

export function turn(cube: CubieCube, face: number, quarterTurns: number): CubieCube {
  const next = new CubieCube();
  CubieCube.CubeMult(cube, CubieCube.moveCube[face * 3 + quarterTurns - 1], next);
  return next;
}

export function combine(first: CubieCube, second: CubieCube): CubieCube {
  const result = new CubieCube();
  CubieCube.CubeMult(first, second, result);
  return result;
}

export function invert(cube: CubieCube): CubieCube {
  const result = new CubieCube();
  cube.ca.forEach((value, i) => (result.ca[value & 7] = i | (((3 - (value >> 3)) % 3) << 3)));
  cube.ea.forEach((value, i) => (result.ea[value >> 1] = (i << 1) | (value & 1)));
  return result;
}

export function fromFacelets(facelets: string): CubieCube | null {
  if (facelets.length !== 54) return null;
  const cube = new CubieCube().fromFacelet(facelets);
  return cube === -1 ? null : cube;
}

/** Outer turns of a 3x3 as [face, quarter turns clockwise], such as "R U2 F'". */
export function parseTurns(alg: string): [number, number][] {
  return alg
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((token) => {
      const match = /^([URFDLB])(2'?|')?$/.exec(token);
      if (!match) throw new Error(`Cannot follow the move "${token}" on a smart cube`);
      return [FACES.indexOf(match[1]), !match[2] ? 1 : match[2] === "'" ? 3 : 2];
    });
}

/** The sticker layout after a scramble such as "R U2 F'", starting from solved. */
export function faceletsAfter(alg: string): string {
  return parseTurns(alg)
    .reduce((cube, [face, amount]) => turn(cube, face, amount), new CubieCube())
    .toFaceCube();
}

export const turnName = (face: number, amount: number) => FACES[face] + ['', '', '2', "'"][amount];

/** The 24 ways to hold a cube, each as the face that ends up in the place of U, R, F, D, L and B. */
const HOLDS: number[][] = (() => {
  const x = [2, 1, 3, 5, 4, 0]; // like turning R, with the whole cube
  const y = [0, 5, 1, 3, 2, 4]; // like turning U, with the whole cube
  const holds = new Map([['0,1,2,3,4,5', [0, 1, 2, 3, 4, 5]]]);
  for (const hold of holds.values()) {
    for (const next of [x, y]) {
      const turned = next.map((face) => hold[face]);
      holds.set(turned.join(), turned);
    }
  }
  return [...holds.values()];
})();

/**
 * For each of the 24 ways to hold the cube, every position it passes through while the scramble is
 * done, with the number of moves finished by then. The first hold is the standard one. A half-done
 * double turn counts as not finished.
 */
export function scramblePaths(alg: string): Map<string, number>[] {
  const turns = parseTurns(alg);
  return HOLDS.map((hold) => {
    const path = new Map<string, number>();
    let cube = new CubieCube();
    turns.forEach(([face, amount], i) => {
      path.set(cube.toFaceCube(), i);
      if (amount === 2) {
        // Either direction is fine for the first half of a double turn.
        path.set(turn(cube, hold[face], 1).toFaceCube(), i);
        path.set(turn(cube, hold[face], 3).toFaceCube(), i);
      }
      const next = turns[i + 1];
      // Opposite faces can be turned in either order.
      if (next && next[0] === (face + 3) % 6) path.set(turn(cube, hold[next[0]], next[1]).toFaceCube(), i);
      cube = turn(cube, hold[face], amount);
    });
    path.set(cube.toFaceCube(), turns.length);
    return path;
  });
}

/** Adds a turn to a list, joining it with an earlier turn of the same face where that is possible. */
export function addTurn(turns: readonly [number, number][], face: number, amount: number): [number, number][] {
  const list = turns.slice();
  let i = list.length - 1;
  if (i > 0 && list[i][0] === (face + 3) % 6 && list[i - 1][0] === face) i--;
  if (i < 0 || list[i][0] !== face) return [...list, [face, amount]];
  const total = (list[i][1] + amount) % 4;
  if (total === 0) list.splice(i, 1);
  else list[i] = [face, total];
  return list;
}
