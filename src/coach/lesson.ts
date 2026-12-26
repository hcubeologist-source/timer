import { applyTurn, faceTurn, HOLDS, parseAlg, type LayerTurn, type Stickers } from '../core/cube3';
import { CUBE } from '../core/turnQueue';
import { Course, type Puzzle } from './course';
import { isRotation } from './cube';
import { Guide, rotationBetween } from './guide';
import type { Plan, PlanStep } from './plan';
import type { CoachEvent } from './sets';

/** A smart cube feels these as two layers, one after the other, which would look odd half done. */
const isInside = (move: string) => /^[MESurfdlb]/.test(move);
const CUBE_PUZZLE: Puzzle<LayerTurn> = { ...CUBE, parse: parseAlg };

/** A solution of a cube, which a smart cube can go through as well. */
export class Lesson extends Course<LayerTurn> {
  readonly guide: Guide;

  /**
   * `cube` is upright, and `held` is the way it is held right now, as a place in HOLDS. If the solution begins
   * another way, turning the whole cube is the first step.
   */
  constructor(plan: Plan, readonly cube: Stickers, readonly held = 0, event: CoachEvent = '333') {
    const turn = rotationBetween(held, plan.hold);
    const steps: PlanStep[] = turn.length > 0 ? [{ id: 'hold', part: -1, name: 'Turn the whole cube', moves: turn, facts: {} }, ...plan.steps] : plan.steps;
    const guide = new Guide(steps.flatMap(({ moves }) => moves), held, cube);
    super(event, plan, steps, guide.cubes, CUBE_PUZZLE);
    this.guide = guide;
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
      this.showWay([placed(wasHeld), passed.flatMap(parseAlg), [...passed.filter(isRotation).flatMap(parseAlg), ...placed(HOLDS[guide.hold].faces)]], wanted);
    }
    this.state.set({ isLost: false, ...now, step: this.stepAt(now.done) });
  }

  /** The person has turned the whole cube, which it cannot feel. */
  pass() {
    const { done } = this.guide.progress;
    this.guide.pass();
    if (this.guide.progress.done !== done) this.goTo(done + 1, this.stepAt(done + 1));
  }
}
