import { applyTurn, faceTurn, HOLDS, parseAlg, type LayerTurn, type Stickers } from '../core/cube3';
import { LiveState } from '../core/liveState';
import type { Pose } from '../core/replay';
import { TurnQueue } from '../core/turnQueue';
import { isRotation } from './cube';
import { Guide, type Progress } from './guide';
import type { Plan } from './plan';

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);
const back = (turns: LayerTurn[]) => turns.map((turn): LayerTurn => ({ ...turn, way: turn.way === 1 ? -1 : 1 })).reverse();
/** A smart cube feels these as two layers, one after the other, which would look odd half done. */
const isInside = (move: string) => /^[MESurfdlb]/.test(move);
/** Further than this, the cube on screen goes there at once. */
const MOST_SHOWN = 4;

/** One solution being gone through on the cube on screen, by hand or after a smart cube. */
export class Lesson {
  readonly guide: Guide;
  /** The place of each step's first move, and at the end the number of moves. */
  readonly starts: number[];
  readonly state = new LiveState<Progress>({ done: 0, half: false, undo: [] });
  private readonly queue: TurnQueue;

  /** `cube` is held with white on top and green in front. */
  constructor(readonly plan: Plan, readonly cube: Stickers) {
    this.guide = new Guide(plan, cube);
    this.queue = new TurnQueue(this.guide.cubes[0]);
    this.starts = plan.steps.reduce((starts, { moves }) => [...starts, starts.at(-1)! + moves.length], [0]);
  }

  get moves() {
    return this.guide.moves;
  }

  /** The step the next move belongs to. The last one once everything is done. */
  get step() {
    const { done } = this.state.get();
    return Math.min(this.plan.steps.length - 1, this.starts.findLastIndex((start) => start <= done));
  }

  /** Goes to where this many moves are done. */
  goTo(done: number) {
    const to = Math.max(0, Math.min(this.moves.length, done));
    const from = this.state.get().done;
    const turns = (a: number, b: number) => this.moves.slice(a, b).flatMap(parseAlg);
    const way = to > from ? turns(from, to) : back(turns(to, from));
    if (Math.abs(to - from) > MOST_SHOWN || !this.add(way, this.guide.cubes[to])) this.queue.set(this.guide.cubes[to]);
    this.state.set({ done: to, half: false, undo: [] });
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
    this.state.set(now);
  }

  /** The person has turned the whole cube, which it cannot feel. */
  pass() {
    const { done } = this.guide.progress;
    this.guide.pass();
    if (this.guide.progress.done !== done) this.goTo(done + 1);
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
