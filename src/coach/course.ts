import { applyAlg, HOLDS, SOLVED, type Stickers } from '../core/cube3';
import { applyAlg4, applyTurn4, parseAlg4, takes4, type BigTurn } from '../core/cube4';
import { LiveState } from '../core/liveState';
import { applyPyraminx, parsePyraminx, PYRAMINX_HOLDS, takesLayer, turnPyraminx, type PyraminxTurn } from '../core/pyraminx';
import type { Pose } from '../core/replay';
import { applySkewb, isWhole, parseSkewb, turnSkewb, type SkewbTurn } from '../core/skewb';
import { TurnQueue, type AnyTurn, type Mechanism } from '../core/turnQueue';
import { isRotation, split } from './cube';
import type { Progress } from './guide';
import type { Plan, PlanStep } from './plan';
import type { CoachEvent } from './sets';

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);
/** Further than this, the puzzle on screen goes there at once. */
const MOST_SHOWN = 4;

/** A puzzle as solutions are written for it. */
export interface Puzzle<T> extends Mechanism<T> {
  parse(move: string): T[];
}

export interface CourseState extends Progress {
  /** The step on screen. Once all are done it is one past the last. */
  step: number;
}

/** One solution being gone through on the puzzle on screen, by hand. */
export class Course<T extends AnyTurn = AnyTurn> {
  readonly moves: string[];
  /** The place of each step's first move, and at the end the number of moves. */
  readonly starts: number[];
  readonly state = new LiveState<CourseState>({ done: 0, half: false, undo: [], step: 0 });
  private readonly queue: TurnQueue<T>;
  private holds?: (Stickers | null)[];

  /** `cubes` are the positions before each move and after the last, as they are in the hands. */
  constructor(readonly event: CoachEvent, readonly plan: Plan, readonly steps: PlanStep[], readonly cubes: readonly Stickers[], private readonly puzzle: Puzzle<T>) {
    this.moves = steps.flatMap(({ moves }) => moves);
    this.queue = new TurnQueue(cubes[0], puzzle);
    this.starts = steps.reduce((starts, { moves }) => [...starts, starts.at(-1)! + moves.length], [0]);
  }

  get step() {
    return this.state.get().step;
  }

  get isOver() {
    return this.step === this.steps.length;
  }

  /** The puzzle as it is held once this many moves are done, or null if there is nothing on it to go by. */
  heldAt(done: number): Stickers | null {
    return (this.holds ??= this.event === '222' ? this.cubes.map(() => null) : this.event === '444' ? bySides(this.cubes, this.moves) : [...this.cubes])[done];
  }

  /** The step the next move belongs to. */
  protected stepAt = (done: number) =>
    done === this.moves.length ? this.steps.length : this.starts.findLastIndex((start) => start <= done);

  /** Goes to where this many moves are done. A step stays on screen when its last move is done, unless `step` says otherwise. */
  goTo(done: number, step?: number) {
    const to = Math.max(0, Math.min(this.moves.length, done));
    const { done: from, step: now } = this.state.get();
    const turns = (a: number, b: number) => this.moves.slice(a, b).flatMap((move) => this.puzzle.parse(move));
    const way = to > from ? turns(from, to) : turns(to, from).map((turn): T => ({ ...turn, way: turn.way === 1 ? -1 : 1 })).reverse();
    if (Math.abs(to - from) > MOST_SHOWN || !this.add(way, this.cubes[to])) this.queue.set(this.cubes[to]);
    const stays = to >= this.starts[now] && to <= this.starts[now + 1];
    this.state.set({ done: to, half: false, undo: [], isLost: false, step: step ?? (stays ? now : this.stepAt(to)) });
  }

  /** Lets time pass for the puzzle on screen. */
  advance(ms: number): Pose {
    return this.queue.advance(ms);
  }

  get isStill() {
    return this.queue.isStill;
  }

  /** Shows the first of these ways that leads to the position that is wanted, or else that position at once. */
  protected showWay(ways: T[][], wanted: Stickers) {
    if (!ways.some((way) => this.add(way, wanted))) this.queue.set(wanted);
  }

  private add(turns: T[], wanted: Stickers): boolean {
    if (!isSame(turns.reduce(this.puzzle.apply, this.queue.end), wanted)) return false;
    turns.forEach((turn) => this.queue.add(turn));
    return true;
  }
}

export const PYRAMINX_PUZZLE: Puzzle<PyraminxTurn> = {
  layers: 3, angle: (2 * Math.PI) / 3, takes: ({ layer }, place) => takesLayer(layer, place), apply: turnPyraminx, parse: parsePyraminx,
};

/** A solution for a Pyraminx that lies with yellow underneath and green in front, as it is after the scramble. */
export function pyraminxCourse(plan: Plan, cube: Stickers): Course {
  const { turns } = PYRAMINX_HOLDS[plan.hold];
  const steps: PlanStep[] = turns.length > 0 ? [{ id: 'hold', part: -1, name: 'Turn the whole puzzle', moves: turns, facts: {} }, ...plan.steps] : plan.steps;
  const cubes = steps.flatMap(({ moves }) => moves).reduce((cubes, move) => [...cubes, applyPyraminx(cubes.at(-1)!, move)], [cube]);
  return new Course('pyram', plan, steps, cubes, PYRAMINX_PUZZLE);
}

/** One half turns, which is the layer nearer to the corner, or everything. */
export const SKEWB_PUZZLE: Puzzle<SkewbTurn> = {
  layers: 2, angle: (2 * Math.PI) / 3, angleOf: (turn) => (isWhole(turn) ? Math.PI / 2 : (2 * Math.PI) / 3), takes: (turn, place) => isWhole(turn) || place === 1, apply: turnSkewb, parse: parseSkewb,
};

/** A solution for a Skewb held as it is after the scramble. */
export function skewbCourse(plan: Plan, cube: Stickers): Course {
  const turns = split(HOLDS[plan.hold].name);
  const steps: PlanStep[] = turns.length > 0 ? [{ id: 'hold', part: -1, name: 'Turn the whole Skewb', moves: turns, facts: {} }, ...plan.steps] : plan.steps;
  const cubes = steps.flatMap(({ moves }) => moves).reduce((cubes, move) => [...cubes, applySkewb(cubes.at(-1)!, move)], [cube]);
  return new Course('skewb', plan, steps, cubes, SKEWB_PUZZLE);
}

const TURNED = HOLDS.map(({ name }) => applyAlg(SOLVED, name));

/** How a 4x4 is held, as a 3x3 held the same way. Its centres say so once they are all done, also while they are taken apart again. */
function bySides(cubes: readonly Stickers[], moves: readonly string[]): (Stickers | null)[] {
  let held: Stickers | null = null;
  return cubes.map((cube, i) => {
    const centre = (face: number) => cube[face * 16 + 5];
    const isWhole = [0, 1, 2, 3, 4, 5].every((face) => [6, 9, 10].every((place) => cube[face * 16 + place] === centre(face)));
    if (isWhole) held = TURNED.find((other) => [0, 1, 2, 3, 4, 5].every((face) => other[face * 9 + 4] === centre(face))) ?? null;
    else if (held && i > 0 && isRotation(moves[i - 1])) held = applyAlg(held, moves[i - 1]);
    return held;
  });
}

export const CUBE4_PUZZLE: Puzzle<BigTurn> = { layers: 4, angle: Math.PI / 2, takes: takes4, apply: applyTurn4, parse: parseAlg4 };

/** A solution for a 4x4 held as it is after the scramble. */
export function fourCourse(plan: Plan, cube: Stickers): Course {
  const turns = split(HOLDS[plan.hold].name);
  const steps: PlanStep[] = turns.length > 0 ? [{ id: 'hold', part: -1, name: 'Turn the whole cube', moves: turns, facts: {} }, ...plan.steps] : plan.steps;
  const cubes = steps.flatMap(({ moves }) => moves).reduce((cubes, move) => [...cubes, applyAlg4(cubes.at(-1)!, move)], [cube]);
  return new Course('444', plan, steps, cubes, CUBE4_PUZZLE);
}
