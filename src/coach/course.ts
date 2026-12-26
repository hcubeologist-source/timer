import type { Stickers } from '../core/cube3';
import { LiveState } from '../core/liveState';
import { applyPyraminx, parsePyraminx, PYRAMINX_HOLDS, takesLayer, turnPyraminx, type PyraminxTurn } from '../core/pyraminx';
import type { Pose } from '../core/replay';
import { TurnQueue, type AnyTurn, type Mechanism } from '../core/turnQueue';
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
