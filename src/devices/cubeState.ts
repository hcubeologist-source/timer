import { CubieCube, SOLVED_FACELET } from '../../vendor/smartcube-web-bluetooth/src/smartcube/cubie-cube';
import { keyOf as key, turned as turn, turnsBetween } from '../../vendor/smartcube-web-bluetooth/src/smartcube/turns-between';

export { CubieCube, SOLVED_FACELET, turn, turnsBetween };

const FACES = 'URFDLB';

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

/** A position on the way through a scramble. */
export interface Step {
  /** Moves finished, in order. */
  done: number;
  /** The first half of a double turn that comes next is made. */
  half: boolean;
  /** How far the move after that one is, when it turns the opposite side and so can go first. */
  ahead?: 'half' | 'done';
}

/**
 * Where a cube can be on its way through a scramble, for every way of holding it. A double turn can be made
 * in either direction, and two opposite sides in either order or both at once.
 */
export const scramblePaths = (alg: string): Map<string, Step>[] => HOLDS.map((_, hold) => pathOf(alg, hold));

const halves = (amount: number) => (amount === 2 ? [1, 3] : []);

/** The same for one way of holding it, a place in the list above, and from any cube. */
export function pathOf(alg: string, holdIndex: number, start = new CubieCube()): Map<string, Step> {
  const turns = parseTurns(alg);
  const hold = HOLDS[holdIndex];
  const path = new Map<string, Step>();
  let cube = start;
  turns.forEach(([face, amount], i) => {
    const next = turns[i + 1];
    const isFree = next && next[0] === (face + 3) % 6;
    for (const part of [0, ...halves(amount)]) {
      const here = part === 0 ? cube : turn(cube, hold[face], part);
      const step: Step = { done: i, half: part !== 0 };
      const add = (at: CubieCube, found: Step) => path.set(at.toFaceCube(), found);
      add(here, step);
      if (!isFree) continue;
      for (const quarter of halves(next[1])) add(turn(here, hold[next[0]], quarter), { ...step, ahead: 'half' });
      add(turn(here, hold[next[0]], next[1]), { ...step, ahead: 'done' });
    }
    cube = turn(cube, hold[face], amount);
  });
  path.set(cube.toFaceCube(), { done: turns.length, half: false });
  return path;
}

/** Moves named by the cube's own sides, as they are called when it is held like that. */
export const namedAs = (alg: string, hold: number) =>
  parseTurns(alg).map(([face, amount]) => turnName(HOLDS[hold].indexOf(face), amount)).join(' ');

/** The sides of the cube itself that are on top and in front. */
export const heldBy = (hold: number) => ({ top: HOLDS[hold][0], front: HOLDS[hold][2] });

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

const SOLVED = key(new CubieCube());
const EVERY_TURN = [0, 1, 2, 3, 4, 5].flatMap((face) => [1, 2, 3].map((amount): [number, number] => [face, amount]));

export interface MissedTurn {
  /** The number of turns made before it. */
  after: number;
  face: number;
  amount: number;
}

/**
 * A very fast turn can slip past the cube's own sensors, and then it does not know it is solved. Finds one
 * or two turns that solve the cube when put back in somewhere between `turns`, oldest first. In realistic
 * solves, one turn never fitted by accident in 1800 positions, and two turns once.
 *
 * A cube that is only one or two turns away from solved is taken at its word: those are still to come.
 */
export function missedTurns(start: CubieCube, turns: readonly [number, number][], most: 1 | 2): MissedTurn[] | null {
  const passed = [start];
  turns.forEach(([face, amount], i) => passed.push(turn(passed[i], face, amount)));
  const end = passed.pop()!;
  for (const first of EVERY_TURN) {
    const next = turn(end, ...first);
    if (key(next) === SOLVED || EVERY_TURN.some((second) => key(turn(next, ...second)) === SOLVED)) return null;
  }
  // Putting a turn in earlier does to the end what the turn, seen from there, does to a solved cube.
  const effects = passed.flatMap((cube, after) => {
    const back = invert(cube);
    return EVERY_TURN.map(([face, amount]) => ({ effect: combine(turn(cube, face, amount), back), after, face, amount }));
  });
  const place = ({ after, face, amount }: MissedTurn) => ({ after, face, amount });
  const undoes = new Map<string, MissedTurn>();
  for (const missed of effects) {
    if (key(combine(missed.effect, end)) === SOLVED) return [place(missed)];
    const undone = key(invert(missed.effect));
    if (!undoes.has(undone)) undoes.set(undone, missed);
  }
  if (most === 1) return null;
  for (const later of effects) {
    const earlier = undoes.get(key(combine(later.effect, end)));
    if (earlier && earlier.after <= later.after) return [place(earlier), place(later)];
  }
  return null;
}
