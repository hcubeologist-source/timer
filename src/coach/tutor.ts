import { applyAlg, SOLVED, type Stickers } from '../core/cube3';
import { applyAlg4, SOLVED4 } from '../core/cube4';
import { LiveState } from '../core/liveState';
import { applyPyraminx, PYRAMINX } from '../core/pyraminx';
import { scrambledSkewb } from '../core/skewb';
import type { Choices } from './choices';
import { fourCourse, pyraminxCourse, skewbCourse, type Course } from './course';
import { isRotation } from './cube';
import { holdIndexOf, upright } from './guide';
import { Lesson } from './lesson';
import type { Answer, Plan, Question, Style } from './plan';
import { isCube3, isLikeCube3, type CoachEvent } from './sets';
import { holdOf, spell, titleOf } from './words';

/** A smart cube that has not been turned for this long, in milliseconds, is being looked at. */
const LOST_MS = 900;
const OWN_WAY_MS = 1500;
const HINT_MS = 5000;
const MOVES_MS = 11_000;
/** Time to turn the whole cube when the solution says so. */
const ROTATE_MS = 1100;
/** The same before the first turn, when there is also the solution to look at. */
const HOLD_MS = 2600;
/** With more wrong turns than this, going back is no longer the obvious thing to do. */
export const FEW_WRONG = 2;

/** How much of a step is uncovered. */
export type Shown = 0 | 1 | 2;

export interface TutorState {
  status: 'thinking' | 'ready' | 'failed';
  plans: Plan[];
  lesson: Course | null;
  /** The smart cube is being solved along with the lesson. */
  follows: boolean;
  /** The solution goes on from the middle of a solve. */
  isOnward: boolean;
  /** The smart cube was solved with the coach. */
  isSolved: boolean;
  shown: Shown[];
}

interface Options {
  ask: (question: Question) => Promise<Answer>;
  choices: () => Choices;
  /** The solution, or part of it, could be read. */
  onSeen?: () => void;
  say?: (text: string) => void;
}

const by3x3 = (scramble: string) => applyAlg(SOLVED, scramble);
/** The puzzle after a scramble. A scramble somebody typed can leave it held another way than it began. */
export const SCRAMBLED: Record<CoachEvent, (scramble: string) => Stickers> = {
  '333': by3x3, '333oh': by3x3, '222': by3x3, '444': (scramble) => applyAlg4(SOLVED4, scramble), pyram: (scramble) => applyPyraminx(PYRAMINX, scramble), skewb: scrambledSkewb,
};
const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);

/** Runs a lesson: asks for solutions, keeps up with a smart cube, and finds a new way when it left the old one. */
export class Tutor {
  readonly state = new LiveState<TutorState>({
    status: 'thinking', plans: [], lesson: null, follows: false, isOnward: false, isSolved: false, shown: [],
  });
  private event: CoachEvent = '333';
  /** What the solutions are for, held as it is scrambled. */
  private cube: Stickers = SOLVED;
  /** The cube after the scramble, held the same. */
  private scrambled: Stickers = SOLVED;
  /** How it is held then. */
  private scrambledHeld = 0;
  private real: Stickers | null = null;
  private isReady = false;
  /** How the real cube was held when it was scrambled, as a place in HOLDS. */
  private realHeld = 0;
  /** The way `cube` is held before the solution begins. */
  private held = 0;
  private style: Style = 'easy';
  private asked = 0;
  private said = -1;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly options: Options) {}

  dispose() {
    this.asked++;
    this.rest();
  }

  /** Without a scramble there is nothing to teach yet. */
  async start(event: CoachEvent, scramble: string | null) {
    this.event = event;
    this.style = 'easy';
    // What was there stays until the new solutions come, a moment later.
    this.state.set({ status: 'thinking', follows: false, isOnward: false, isSolved: false });
    if (scramble === null) {
      this.state.set({ plans: [], lesson: null });
      return this.dispose();
    }
    try {
      const cube = SCRAMBLED[event](scramble);
      const isSmall = isLikeCube3(event);
      this.cube = this.scrambled = isSmall ? upright(cube) : cube;
      this.held = this.scrambledHeld = isSmall ? holdIndexOf(cube) : 0;
    } catch {
      return this.state.set({ status: 'failed', plans: [], lesson: null }); // an imported scramble can be in another notation
    }
    if (this.isUsed && this.real && (this.isReady || isSame(this.real, this.cube))) {
      this.cube = this.real;
      this.held = this.realHeld;
      this.state.set({ follows: true });
    }
    await this.think({});
  }

  /** Somebody changed what they know or want. */
  async rethink() {
    const { lesson, follows, isSolved } = this.state.get();
    if (isSolved) {
      // Nothing is left on the real cube, so it is about the scramble again.
      this.cube = this.scrambled;
      this.held = this.scrambledHeld;
      this.state.set({ follows: false, isSolved: false, isOnward: false });
    } else if (follows && lesson instanceof Lesson && this.real) return this.goOn(lesson);
    await this.think({});
  }

  /** Teaches from the smart cube as it is, scrambled or half solved. */
  async startFromCube() {
    if (!this.real) return;
    this.cube = this.real;
    this.held = this.realHeld;
    this.state.set({ follows: true, isOnward: false, isSolved: false });
    await this.think({});
  }

  pick(style: Style) {
    const plan = this.state.get().plans.find((plan) => plan.style === style);
    if (!plan) return;
    this.style = style;
    this.teach(plan);
  }

  /** On to the next step, whether or not this one was looked at. */
  next() {
    const { lesson } = this.state.get();
    if (!lesson || lesson.isOver) return;
    this.show(lesson.step, 2);
    lesson.goTo(lesson.starts[lesson.step + 1], lesson.step + 1);
    this.speak();
  }

  /** To the beginning of this step, or from there to the one before. */
  back() {
    const { lesson } = this.state.get();
    if (!lesson) return;
    const { done, step } = lesson.state.get();
    const to = Math.max(0, done > lesson.starts[step] ? step : step - 1);
    lesson.goTo(lesson.starts[to], to);
    this.speak();
  }

  /** Uncovers more of a step. */
  show(step: number, shown: Shown) {
    const { shown: now, lesson } = this.state.get();
    if (!lesson || (now[step] ?? 0) >= shown) return;
    this.state.set({ shown: now.map((before, i) => (i === step ? shown : before)) });
    if (shown === 2) this.options.onSeen?.();
    this.speak();
  }

  /** Uncovers everything up to the step on screen, for watching it. */
  reveal() {
    const { shown, lesson } = this.state.get();
    if (!lesson || shown.slice(0, lesson.step + 1).every((much) => much === 2)) return;
    this.state.set({ shown: shown.map((much, i) => (i <= lesson.step ? 2 : much)) });
    this.options.onSeen?.();
    this.speak();
  }

  /** Moves can be gone through up to here, the end of what is uncovered. */
  get limit() {
    const { lesson, shown } = this.state.get();
    if (!lesson) return 0;
    const covered = shown.findIndex((much) => much < 2);
    return covered < 0 ? lesson.moves.length : lesson.starts[covered];
  }

  goTo(done: number, step?: number) {
    this.state.get().lesson?.goTo(Math.min(this.limit, done), step);
    this.speak();
  }

  private get isUsed() {
    return this.options.choices().help !== 'off' && isCube3(this.event);
  }

  /** The smart cube is `real` now. `isReady` says it was just scrambled, held as `held`, a place in HOLDS. */
  onCube(real: Stickers, turned?: { face: number; amount: 1 | -1 }, isReady = false, held = 0) {
    this.real = real;
    this.isReady = isReady;
    this.realHeld = held;
    if (!this.isUsed) return;
    const { lesson, follows, isSolved } = this.state.get();
    if (isReady && !isSame(real, this.cube)) return void this.startFromCube();
    if (!follows || isSolved) {
      if (!isSame(real, this.cube)) return;
      this.held = held;
      this.state.set({ follows: true, isSolved: false, isOnward: false });
      const plan = this.state.get().plans.find(({ style }) => style === this.style);
      if (plan) this.teach(plan);
      return;
    }
    if (!(lesson instanceof Lesson)) return;
    lesson.follow(real, turned);
    if (lesson.guide.isDone) {
      this.rest();
      lesson.goTo(lesson.moves.length, lesson.steps.length);
      this.state.set({ isSolved: true, shown: lesson.steps.map(() => 2) });
      if (this.options.choices().spoken) this.options.say?.('Solved');
      return;
    }
    this.wait();
    this.speak();
  }

  /** The smart cube is gone, and the lesson goes on by hand. */
  leaveCube() {
    this.real = null;
    this.isReady = false;
    this.rest();
    if (this.state.get().follows) this.state.set({ follows: false });
  }

  /** Finds the way on from where the cube is now. */
  goOnFromHere() {
    const { lesson } = this.state.get();
    if (lesson instanceof Lesson && this.real) void this.goOn(lesson);
  }

  private async goOn({ plan, guide, steps, starts }: Lesson) {
    this.cube = this.real!;
    this.held = guide.hold;
    this.state.set({ isOnward: true });
    const { colours, help } = this.options.choices();
    // Once the first layer is begun, its colour is settled.
    const isBegun = guide.progress.done >= starts[steps[0].id === 'hold' ? 2 : 1];
    await this.think({
      colours: isBegun ? [plan.bottom] : colours,
      // Somebody going their own way may have turned the whole cube, and nobody can tell.
      ...(help === 'guide' && { colours: [plan.bottom], hold: guide.hold }),
    });
  }

  private async think(more: Partial<Question>) {
    const id = ++this.asked;
    this.rest();
    this.state.set({ status: 'thinking' });
    const { colours: faces, sides, sets, unknown, hand, method, inRounds, firstSlice, centreOrder } = this.options.choices();
    const colours = this.event === 'pyram' ? sides : faces;
    try {
      const cube = this.cube;
      const { plans } = await this.options.ask({ event: this.event, cube, colours, sets: sets[this.event], unknown, hand, method, inRounds, firstSlice, centreOrder, ...more });
      if (id !== this.asked) return;
      this.state.set({ status: 'ready', plans, ...(plans.length === 0 && { lesson: null }) });
      const plan = plans.find(({ style }) => style === this.style) ?? plans[0];
      if (plan) this.teach(plan);
    } catch (error) {
      if (id !== this.asked) return;
      console.error(error);
      this.state.set({ status: 'failed', plans: [], lesson: null });
    }
  }

  private teach(plan: Plan) {
    const { covered, help } = this.options.choices();
    const { follows } = this.state.get();
    const { event, cube } = this;
    const lesson = event === 'pyram' ? pyraminxCourse(plan, cube) : event === '444' ? fourCourse(plan, cube) : event === 'skewb' ? skewbCourse(plan, cube) : new Lesson(plan, cube, this.held, event);
    const isCovered = covered || (follows && help === 'hint');
    this.said = -1;
    this.state.set({ lesson, shown: lesson.steps.map(({ id }) => (isCovered && id !== 'hold' ? 0 : 2)) });
    if (!isCovered) this.options.onSeen?.();
    // The cube may have been turned while the coach was thinking.
    if (lesson instanceof Lesson && follows && this.real && !isSame(this.real, this.cube)) lesson.follow(this.real);
    if (follows) this.wait();
    this.speak();
  }

  private rest() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }

  /** What happens if the cube stays still. */
  private wait() {
    this.rest();
    const { lesson } = this.state.get();
    if (!(lesson instanceof Lesson)) return;
    const { undo, half, done, isLost } = lesson.guide.progress;
    const { help } = this.options.choices();
    const after = (ms: number, action: () => void) => this.timers.push(setTimeout(action, ms));
    if (isLost) return after(LOST_MS, () => this.goOnFromHere());
    if (undo.length > 0) {
      if (help === 'hint') after(OWN_WAY_MS, () => this.goOnFromHere());
      else if (undo.length > FEW_WRONG) after(LOST_MS, () => this.goOnFromHere());
      return;
    }
    const isHold = lesson.steps[lesson.step]?.id === 'hold';
    if (!isHold && help === 'hint') {
      const { step } = lesson;
      after(HINT_MS, () => this.show(step, 1));
      after(MOVES_MS, () => this.show(step, 2));
    } else if (!half && isRotation(lesson.moves[done] ?? '')) {
      after(isHold && done === 0 ? HOLD_MS : ROTATE_MS, () => {
        lesson.pass();
        this.speak();
        this.wait();
      });
    }
  }

  /** Says a step when it begins, and the way back after a wrong turn. */
  private speak() {
    const { lesson, follows, shown } = this.state.get();
    const { say, choices } = this.options;
    if (!lesson || !say || !choices().spoken) return;
    const { undo } = lesson.state.get();
    if (undo.length > 0) {
      if (choices().help === 'guide' && undo.length <= FEW_WRONG) say(`Go back: ${spell(undo, this.event)}`);
      this.said = -1;
      return;
    }
    const { step } = lesson;
    if (lesson.isOver) return;
    const much = shown[step];
    const id = step * 3 + much;
    if (id === this.said || (follows && lesson instanceof Lesson && lesson.guide.isDone)) return;
    this.said = id;
    const what = lesson.steps[step];
    const title = titleOf(what, lesson.plan);
    const held = what.id === 'hold' && lesson.heldAt(lesson.starts[1]);
    if (held) return say(`${title}. ${holdOf(held, this.event)}`);
    say(much === 2 ? `${title}. ${spell(what.moves.slice(Math.max(0, lesson.state.get().done - lesson.starts[step])), this.event)}` : title);
  }
}
