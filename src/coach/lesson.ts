import { applyTurn, faceTurn, HOLDS, parseAlg, type LayerTurn, type Stickers } from '../core/cube3';
import { LiveState } from '../core/liveState';
import type { Pose } from '../core/replay';
import { TurnQueue } from '../core/turnQueue';
import { isRotation } from './cube';
import { Guide, rotationBetween, type Progress } from './guide';
import type { Plan, PlanStep } from './plan';

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);
const back = (turns: LayerTurn[]) => turns.map((turn): LayerTurn => ({ ...turn, way: turn.way === 1 ? -1 : 1 })).reverse();
/** A smart cube feels these as two layers, one after the other, which would look odd half done. */
const isInside = (move: string) => /^[MESurfdlb]/.test(move);
/** Further than this, the cube on screen goes there at once. */
const MOST_SHOWN = 4;

export interface LessonState extends Progress {
  /** The step on screen. Once all are done it is one past the last. */
  step: number;
}

/** One solution being gone through on the cube on screen, by hand or after a smart cube. */
export class Lesson {
  readonly guide: Guide;
  /** The steps of the solution, after turning the whole cube to where it begins if that is needed. */
  readonly steps: PlanStep[];
  /** The place of each step's first move, and at the end the number of moves. */
  readonly starts: number[];
  readonly state = new LiveState<LessonState>({ done: 0, half: false, undo: [], step: 0 });
  private readonly queue: TurnQueue;

  /** `cube` is upright, and `held` is the way it is held right now, as a place in HOLDS. */
  constructor(readonly plan: Plan, readonly cube: Stickers, readonly held = 0) {
    const turn = rotationBetween(held, plan.hold);
    this.steps = turn.length > 0 ? [{ id: 'hold', part: -1, name: 'Hold', moves: turn, facts: {} }, ...plan.steps] : plan.steps;
    this.guide = new Guide(this.steps.flatMap(({ moves }) => moves), held, cube);
    this.queue = new TurnQueue(this.guide.cubes[0]);
    this.starts = this.steps.reduce((starts, { moves }) => [...starts, starts.at(-1)! + moves.length], [0]);
  }

  get moves() {
    return this.guide.moves;
  }

  get step() {
    return this.state.get().step;
  }

  get isOver() {
    return this.step === this.steps.length;
  }

  /** The step the next move belongs to. */
  private stepAt = (done: number) =>
    done === this.moves.length ? this.steps.length : this.starts.findLastIndex((start) => start <= done);

  /** Goes to where this many moves are done. A step stays on screen when its last move is done, unless `step` says otherwise. */
  goTo(done: number, step?: number) {
    const to = Math.max(0, Math.min(this.moves.length, done));
    const { done: from, step: now } = this.state.get();
    const turns = (a: number, b: number) => this.moves.slice(a, b).flatMap(parseAlg);
    const way = to > from ? turns(from, to) : back(turns(to, from));
    if (Math.abs(to - from) > MOST_SHOWN || !this.add(way, this.guide.cubes[to])) this.queue.set(this.guide.cubes[to]);
    const stays = to >= this.starts[now] && to <= this.starts[now + 1];
    this.state.set({ done: to, half: false, undo: [], isLost: false, step: step ?? (stays ? now : this.stepAt(to)) });
  }

  /** The real cube is now `real`, after a quarter turn of its own face if only that happened. */
  follow(real: Stickers, turned?: { face: number; amount: 1 | -1 }) {
    const { guide } = this;
    const before = guide.progress.done;
    const wasHeld = HOLDS[guide.hold].faces;
    const now = guide.follow(real, turned);
    const isWaiting = now.half && isInside(this.moves[now.done]);
    if (!isWaiting) {
      const isOnTheWay = !now.half && !now.isLost && now.undo.length === 0;
      const wanted = isOnTheWay ? guide.cubes[now.done] : HOLDS[guide.hold].turns.reduce(applyTurn, real);
      const passed = this.moves.slice(before, now.done);
      const placed = (held: number[]) => (turned ? [faceTurn(held[turned.face], turned.amount)] : []);
      const ways = [placed(wasHeld), passed.flatMap(parseAlg), [...passed.filter(isRotation).flatMap(parseAlg), ...placed(HOLDS[guide.hold].faces)]];
      if (!ways.some((way) => this.add(way, wanted))) this.queue.set(wanted);
    }
    this.state.set({ isLost: false, ...now, step: this.stepAt(now.done) });
  }

  /** The person has turned the whole cube, which it cannot feel. */
  pass() {
    const { done } = this.guide.progress;
    this.guide.pass();
    if (this.guide.progress.done !== done) this.goTo(done + 1, this.stepAt(done + 1));
  }

  /** Lets time pass for the cube on screen. */
  advance(ms: number): Pose {
    return this.queue.advance(ms);
  }

  get isStill() {
    return this.queue.isStill;
  }

  /** Shows these turns if they lead to the position that is wanted. */
  private add(turns: LayerTurn[], wanted: Stickers): boolean {
    if (!isSame(turns.reduce(applyTurn, this.queue.end), wanted)) return false;
    turns.forEach((turn) => this.queue.add(turn));
    return true;
  }
}
