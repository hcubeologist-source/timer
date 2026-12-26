import { applyTurn, faceTurn, HOLDS, opposite, parseAlg, turnedFace, type LayerTurn, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { isRotation } from './cube';

/*
 * Follows a smart cube along a solution. The cube knows its turns only relative to its own centres: it
 * reports M as two outer turns, a wide turn as one turn of the other side, and turning the whole cube not
 * at all. So what is compared is the cube itself, held upright, and not the names of the turns.
 */

const CENTRES = [4, 13, 22, 31, 40, 49];
const byCentres = new Map(HOLDS.map((hold) => [hold.faces.join(), hold]));

/** How a cube is held, as the place each face has gone to. */
const facesOf = (cube: Stickers) => {
  const faces: number[] = [];
  CENTRES.forEach((centre, place) => (faces[cube[centre]] = place));
  return faces;
};
/** The way of holding a cube with these of its sides on top and in front. */
export const holdWith = ({ top, front }: { top: number; front: number }) => HOLDS.findIndex(({ faces }) => faces[top] === 0 && faces[front] === 2);

const QUARTERS = ['x', "x'", 'x2', 'y', "y'", 'y2', 'z', "z'", 'z2'].map((name) => ({ name, turns: parseAlg(name) }));
const turned = (faces: readonly number[], turns: LayerTurn[]) => faces.map((face) => turns.reduce(turnedFace, face));

/** The turns of the whole cube from one way of holding it to another, in as few as there are. */
export function rotationBetween(from: number, to: number): string[] {
  const goal = HOLDS[to].faces.join();
  const start = HOLDS[from].faces;
  if (start.join() === goal) return [];
  const once = QUARTERS.find(({ turns }) => turned(start, turns).join() === goal);
  if (once) return [once.name];
  // Tipping it over first and then turning it round is easier to follow than the other way.
  for (const first of QUARTERS.toSorted((a, b) => Number(a.name[0] === 'y') - Number(b.name[0] === 'y'))) {
    const then = QUARTERS.find(({ turns }) => turned(turned(start, first.turns), turns).join() === goal);
    if (then) return [first.name, then.name];
  }
  throw new Error('There is always a way');
}

export const holdIndexOf = (cube: Stickers) => HOLDS.indexOf(byCentres.get(facesOf(cube).join())!);

/** The same cube held with white on top and green in front, as a smart cube describes itself. */
export function upright(cube: Stickers): Stickers {
  const { turns } = byCentres.get(facesOf(cube).join())!;
  return turns.toReversed().reduce((held, turn) => applyTurn(held, { ...turn, way: turn.way === 1 ? -1 : 1 }), cube);
}
const keyOf = (cube: Stickers) => upright(cube).join('');

const PARTS = [[0], [0, 1], [0, 1, 3, 2], [0, 3]];
const turnFace = (cube: Stickers, face: number, amount: number): Stickers =>
  amount === 3 ? applyTurn(cube, faceTurn(face, -1)) : Array.from({ length: amount }).reduce<Stickers>((now) => applyTurn(now, faceTurn(face, 1)), cube);

/** What a smart cube feels of a move: how far each of its two faces on that axis was turned, in quarters. */
function felt(before: Stickers, move: string): { face: number; amount: number }[] {
  const turns = parseAlg(move);
  if (isRotation(move)) return [];
  const [from, to] = [upright(before), keyOf(turns.reduce(applyTurn, before))];
  const face = before[CENTRES[turns[0].axis === 0 ? 1 : turns[0].axis === 1 ? 0 : 2]];
  for (let one = 0; one < 4; one++) {
    for (let other = 0; other < 4; other++) {
      if (turnFace(turnFace(from, face, one), opposite(face), other).join('') !== to) continue;
      return [{ face, amount: one }, { face: opposite(face), amount: other }].filter(({ amount }) => amount > 0);
    }
  }
  throw new Error(`Cannot be felt: ${move}`);
}

export interface Progress {
  /** Moves finished. Turns of the whole cube are not felt, so they count once passed or once the move after them begins. */
  done: number;
  /** Part of the next move is made. */
  half: boolean;
  /** Turns that lead back to the solution, as they look in the hands. Empty on the way. */
  undo: string[];
  /** The cube is somewhere else and nobody saw how it got there. */
  isLost?: boolean;
}

export class Guide {
  readonly moves: string[];
  /** The cube in the hands after each move. */
  readonly cubes: Stickers[];
  private readonly places = new Map<string, { done: number; half: boolean }[]>();
  private last: Progress = { done: 0, half: false, undo: [] };
  private astray: { face: number; amount: number }[] = [];
  private seen = '';

  /** `cube` is upright, as the smart cube tells it, and `hold` is the way it is held before the first move. */
  constructor(moves: readonly string[], hold: number, cube: Stickers) {
    this.moves = [...moves];
    this.cubes = [HOLDS[hold].turns.reduce(applyTurn, cube)];
    const add = (at: Stickers, done: number, half: boolean) => {
      const key = keyOf(at);
      this.places.set(key, [...(this.places.get(key) ?? []), { done, half }]);
    };
    add(this.cubes[0], 0, false);
    this.moves.forEach((move, i) => {
      const before = this.cubes[i];
      const after = parseAlg(move).reduce(applyTurn, before);
      this.cubes.push(after);
      if (isRotation(move)) return add(after, i + 1, false);
      const from = upright(before);
      const own = felt(before, move);
      // Two opposite sides can be turned in either order, or both at once.
      const next = own.length === 1 && this.moves[i + 1] ? felt(after, this.moves[i + 1]) : [];
      const other = own[1] ?? (next.length === 1 && next[0].face === opposite(own[0].face) ? next[0] : { face: opposite(own[0].face), amount: 0 });
      for (const one of PARTS[own[0].amount]) {
        for (const two of PARTS[other.amount]) {
          const isBegun = one > 0 || two > 0;
          const isOver = one === own[0].amount && (own.length === 1 || two === other.amount);
          if (isBegun && !isOver) add(turnFace(turnFace(from, own[0].face, one), other.face, two), i, true);
        }
      }
      add(after, i + 1, false);
    });
  }

  get progress() {
    return this.last;
  }

  get isDone() {
    return this.last.undo.length === 0 && !this.last.half && !this.last.isLost && this.moves.slice(this.last.done).every(isRotation);
  }

  /** Goes on past a turn of the whole cube, which nobody can feel. */
  pass() {
    if (isRotation(this.moves[this.last.done] ?? '')) this.last = { ...this.last, done: this.last.done + 1 };
  }

  /** The cube as it is held now, so a new solution can go on from there. */
  get hold() {
    return holdIndexOf(this.cubes[this.last.done]);
  }

  /** The cube turned one of its own faces by a quarter, or two at once, and is now `cube`. */
  follow(cube: Stickers, turned?: { face: number; amount: 1 | -1 }): Progress {
    const key = cube.join('');
    const isNews = key !== this.seen;
    this.seen = key;
    const found = this.places.get(key);
    if (found) {
      this.astray = [];
      const { done } = this.last;
      // The same position can come twice. The one just ahead is meant.
      const place = found.find((at) => at.done >= done) ?? found.at(-1)!;
      return (this.last = { ...place, undo: [] });
    }
    if (!turned && !isNews) return this.last;
    if (!turned || this.last.isLost) {
      this.astray = [];
      return (this.last = { ...this.last, undo: [], isLost: true });
    }
    this.stray(turned.face, turned.amount === 1 ? 1 : 3);
    const held = HOLDS[this.hold].faces;
    const undo = this.astray.map(({ face, amount }) => FACES[held[face]] + ['', "'", '2', ''][amount]).reverse();
    return (this.last = { ...this.last, undo });
  }

  private stray(face: number, amount: number) {
    let i = this.astray.length - 1;
    if (i > 0 && this.astray[i].face === opposite(face) && this.astray[i - 1].face === face) i--;
    if (i < 0 || this.astray[i].face !== face) return void this.astray.push({ face, amount });
    const total = (this.astray[i].amount + amount) % 4;
    if (total === 0) this.astray.splice(i, 1);
    else this.astray[i] = { face, amount: total };
  }
}

/** The quarter turns a smart cube reports for a move, held as it is now. Both sides of a slice go together. */
export function reportsOf(move: string, held: Stickers): { face: number; amount: 1 | -1 }[] {
  const sides = felt(held, move);
  // The two sides of a slice go round opposite ways, also when it is half a turn.
  const way = (amount: number, side: number) => (amount === 3 || (amount === 2 && side === 1) ? (-1 as const) : (1 as const));
  return [1, 2].flatMap((quarter) =>
    sides.flatMap(({ face, amount }, side) => (quarter === 1 || amount === 2 ? [{ face, amount: way(amount, side) }] : [])),
  );
}
