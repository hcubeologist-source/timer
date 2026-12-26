import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { applyAlg, applyTurn, faceTurn, SOLVED, type Stickers } from '../core/cube3';
import { applyAlg4, SOLVED4 } from '../core/cube4';
import { applyPyraminx, PYRAMINX } from '../core/pyraminx';
import { QUICK } from '../core/quickSolvers';
import { scramblePyraminx } from '../core/smallPuzzles';
import { readChoices, type Choices } from './choices';
import { answer } from './coach';
import { Guide, holdWith, reportsOf, upright } from './guide';
import type { Question } from './plan';
import type { Lesson } from './lesson';
import { LEVELS } from './sets';
import { Tutor, type TutorState } from './tutor';
import { describe, holdOf, reasonOf, titleOf } from './words';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const SCRAMBLES = Array.from({ length: 5 }, () => QUICK['333']());

function lessonOn(scramble: string, change: Partial<Choices> = {}) {
  const questions: Question[] = [];
  const said: string[] = [];
  const choices = { ...readChoices(null), ...change };
  const tutor = new Tutor({
    ask: async (question) => {
      questions.push(question);
      return answer(question);
    },
    choices: () => choices,
    say: (text) => said.push(text),
  });
  let real = applyAlg(SOLVED, scramble);
  const turn = (face: number, amount: 1 | -1) => {
    real = applyTurn(real, faceTurn(face, amount));
    tutor.onCube(real, { face, amount });
  };
  const get = () => tutor.state.get() as Omit<TutorState, 'lesson'> & { lesson: Lesson | null };
  /** Does the next move of the solution on the real cube, feeling for it where that is needed. */
  const doNext = () => {
    const { lesson } = get();
    let { done } = lesson!.guide.progress;
    if (/^[xyz]/.test(lesson!.moves[done])) {
      vi.advanceTimersByTime(2700);
      // Without being guided, a turn of the whole cube counts once the turn after it is made.
      if (lesson!.guide.progress.done > done) return;
      done = lesson!.moves.findIndex((move, i) => i > done && !/^[xyz]/.test(move));
    }
    for (const { face, amount } of reportsOf(lesson!.moves[done], lesson!.guide.cubes[done])) turn(face, amount);
  };
  /** The cube on screen, once it has come to rest. */
  const shown = (): Stickers => {
    const { lesson } = tutor.state.get();
    while (!lesson!.isStill) lesson!.advance(400);
    return lesson!.advance(0).stickers;
  };
  return { tutor, questions, said, turn, doNext, shown, get real() { return real; }, begin: () => tutor.onCube(real), get };
}

test.each(SCRAMBLES)('takes a smart cube to solved: %s', async (scramble) => {
  const l = lessonOn(scramble);
  await l.tutor.start('333', scramble);
  l.begin();
  expect(l.get().follows).toBe(true);
  for (let i = 0; i < 120 && !l.get().isSolved; i++) {
    l.doNext();
    const { lesson } = l.get();
    expect(lesson!.state.get().undo).toEqual([]);
    expect(l.shown().join()).toBe(lesson!.guide.cubes[lesson!.state.get().done].join());
  }
  expect(l.get().isSolved).toBe(true);
  expect(l.real.join()).toBe(SOLVED.join());
  expect(l.questions).toHaveLength(1);
});

test('one wrong turn is taken back, and a few lead to a new way from there', async () => {
  const l = lessonOn(SCRAMBLES[0]);
  await l.tutor.start('333', SCRAMBLES[0]);
  l.begin();
  for (let i = 0; i < 9; i++) l.doNext();
  const before = l.get().lesson!;
  const { done } = before.guide.progress;
  // Not a turn that belongs to the solution, on the way or back.
  const wrong = [0, 1, 2, 3, 4, 5].find((face) => {
    const cube = applyTurn(l.real, faceTurn(face, 1));
    return new Guide(before.moves, before.held, before.cube).follow(cube, { face, amount: 1 }).undo.length > 0;
  })!;
  l.turn(wrong, 1);
  expect(before.state.get().undo).toHaveLength(1);
  l.tutor.onCube(l.real); // the same again is no news
  expect(before.state.get().undo).toHaveLength(1);
  expect(upright(l.shown()).join()).toBe(l.real.join());
  l.turn(wrong, -1);
  expect(before.state.get()).toMatchObject({ done, undo: [] });
  vi.advanceTimersByTime(20_000);
  expect(l.questions).toHaveLength(1);

  l.turn(wrong, 1);
  l.turn((wrong + 1) % 6, 1);
  l.turn((wrong + 2) % 6, 1);
  await vi.advanceTimersByTimeAsync(1000);
  expect(l.questions).toHaveLength(2);
  expect(l.get()).toMatchObject({ isOnward: true, follows: true });
  expect(l.get().lesson).not.toBe(before);
  expect(l.get().lesson!.plan.bottom).toBe(before.plan.bottom);
  for (let i = 0; i < 120 && !l.get().isSolved; i++) l.doNext();
  expect(l.get().isSolved).toBe(true);
});

/** Goes through the lesson up to its last step, and does something else there. */
test.each(['guide', 'hint'] as const)('is never done before the cube is solved, with help: %s', async (help) => {
  const sets = LEVELS['333'][4].sets.slice();
  for (const scramble of SCRAMBLES) {
    const l = lessonOn(scramble, { help, sets: { '333': sets, '333oh': [], '222': [], '444': [], pyram: [], skewb: [] } });
    await l.tutor.start('333', scramble);
    l.begin();
    const { lesson } = l.get();
    const last = lesson!.starts[lesson!.steps.findIndex(({ part }) => part >= 2)];
    while (lesson!.guide.progress.done < last) l.doNext();
    // Any other algorithm in place of the one that was meant.
    for (const { face, amount } of ['R', 'U', "R'", 'U', 'R', 'U', 'U', "R'"].map((move) => ({ face: 'URFDLB'.indexOf(move[0]), amount: move[1] ? -1 as const : 1 as const }))) l.turn(face, amount);
    for (let i = 0; i < 200 && !l.get().isSolved; i++) {
      await vi.advanceTimersByTimeAsync(2000);
      expect(l.get().status).toBe('ready');
      expect(l.get().lesson).not.toBeNull();
      if (l.real.join() !== SOLVED.join()) expect(l.get().isSolved).toBe(false);
      l.doNext();
    }
    expect(l.real.join()).toBe(SOLVED.join());
    expect(l.get().isSolved).toBe(true);
  }
});

test('a cube that jumped somewhere else gets a new way from there', async () => {
  const l = lessonOn(SCRAMBLES[0]);
  await l.tutor.start('333', SCRAMBLES[0]);
  l.begin();
  l.doNext();
  const elsewhere = applyAlg(SOLVED, SCRAMBLES[1]);
  l.tutor.onCube(elsewhere);
  expect(l.get().lesson!.state.get().isLost).toBe(true);
  await vi.advanceTimersByTimeAsync(1000);
  expect(l.get().lesson!.cube.join()).toBe(elsewhere.join());
  expect(l.get()).toMatchObject({ status: 'ready', isSolved: false });
});

test('with hints only, it waits and follows somebody going their own way', async () => {
  const l = lessonOn(SCRAMBLES[1], { help: 'hint' });
  await l.tutor.start('333', SCRAMBLES[1]);
  l.begin();
  // How to hold it is no secret. The cross is, until somebody has thought for a while.
  const { lesson } = l.get();
  const first = lesson!.steps.findIndex(({ id }) => id === 'cross');
  if (first > 0) expect(l.get().shown[0]).toBe(2);
  expect(l.get().shown[first]).toBe(0);
  vi.advanceTimersByTime(first * 2 * 2600);
  expect(lesson!.step).toBe(first);
  vi.advanceTimersByTime(5100);
  expect(l.get().shown[first]).toBe(1);
  vi.advanceTimersByTime(6000);
  expect(l.get().shown[first]).toBe(2);
  expect(l.get().shown[first + 1]).toBe(0);
  l.turn(0, 1);
  l.turn(1, 1);
  l.turn(5, -1);
  await vi.advanceTimersByTimeAsync(1600);
  expect(l.questions.length).toBeGreaterThan(0);
  expect(l.questions.at(-1)!.hold).toBeUndefined();
  expect(l.get().lesson!.cube.join()).toBe(l.real.join());
});

test('a cube scrambled in another hold is taught as it is', async () => {
  const scramble = SCRAMBLES[2];
  const l = lessonOn(scramble);
  await l.tutor.start('333', scramble);
  const other = upright(applyAlg(SOLVED, `x ${scramble}`));
  l.tutor.onCube(other, undefined, true);
  await vi.advanceTimersByTimeAsync(0);
  expect(l.questions).toHaveLength(2);
  expect(l.get().follows).toBe(true);
  expect(l.get().lesson!.cube.join()).toBe(other.join());

  // And so is one that was scrambled before the coach came.
  const late = lessonOn(scramble);
  late.tutor.onCube(other, undefined, true);
  await late.tutor.start('333', scramble);
  expect(late.get()).toMatchObject({ follows: true, status: 'ready' });
  expect(late.get().lesson!.cube.join()).toBe(other.join());
});

test('covered solutions are uncovered step by step', async () => {
  const seen = vi.fn();
  const choices = { ...readChoices(null), covered: true };
  const tutor = new Tutor({ ask: async (question) => answer(question), choices: () => choices, onSeen: seen });
  await tutor.start('333', SCRAMBLES[3]);
  const { lesson } = tutor.state.get();
  const cross = lesson!.steps.findIndex(({ id }) => id === 'cross');
  tutor.goTo(12);
  expect(lesson!.state.get().done).toBe(lesson!.starts[cross]);
  tutor.show(cross, 1);
  expect(seen).not.toHaveBeenCalled();
  tutor.show(cross, 2);
  expect(seen).toHaveBeenCalled();
  tutor.goTo(100);
  expect(lesson!.state.get().done).toBe(lesson!.starts[cross + 1]);
});

test('goes through the steps by hand, and stays on one until told to go on', async () => {
  const l = lessonOn(SCRAMBLES[3]);
  await l.tutor.start('333', SCRAMBLES[3]);
  const lesson = l.get().lesson!;
  const { starts, steps, moves } = lesson;
  l.tutor.back();
  expect(lesson.state.get()).toMatchObject({ done: 0, step: 0 });
  l.tutor.goTo(starts[1]);
  expect(lesson.step).toBe(0); // its moves are done, but it is still on screen
  l.tutor.next();
  expect(lesson.state.get()).toMatchObject({ done: starts[1], step: 1 });
  l.tutor.goTo(starts[1] + 2);
  l.tutor.back();
  expect(lesson.state.get()).toMatchObject({ done: starts[1], step: 1 });
  l.tutor.back();
  expect(lesson.state.get()).toMatchObject({ done: 0, step: 0 });
  for (let i = 0; i < steps.length; i++) {
    expect(lesson.isOver).toBe(false);
    l.tutor.next();
  }
  expect(lesson.isOver).toBe(true);
  expect(lesson.state.get().done).toBe(moves.length);
  expect(upright(l.shown()).join()).toBe(SOLVED.join());
  l.tutor.back();
  expect(lesson.step).toBe(steps.length - 1);
});

test('the solution begins with how to hold the cube, coming from how it was scrambled', async () => {
  const l = lessonOn(SCRAMBLES[0]);
  await l.tutor.start('333', SCRAMBLES[0]);
  const { lesson, plans } = l.get();
  expect(lesson!.guide.cubes[0].join()).toBe(applyAlg(SOLVED, SCRAMBLES[0]).join());
  const [first] = lesson!.steps;
  if (plans[0].hold === 0) expect(first.id).toBe('cross');
  else expect(first).toMatchObject({ id: 'hold' });
  // White is built on, so it goes underneath.
  expect(lesson!.guide.cubes[lesson!.starts[lesson!.steps.findIndex(({ id }) => id !== 'hold')]][31]).toBe(0);

  // Scrambled with red in front instead, it is turned from there.
  const other = lessonOn(SCRAMBLES[0]);
  await other.tutor.start('333', SCRAMBLES[0]);
  other.tutor.onCube(applyAlg(SOLVED, 'R U F2'), undefined, true, holdWith({ top: 0, front: 1 }));
  await vi.advanceTimersByTimeAsync(0);
  expect(other.get().lesson!.guide.cubes[0][22]).toBe(1);
  expect(other.get().lesson!.guide.cubes[0][4]).toBe(0);
});

test('says each step once', async () => {
  const l = lessonOn(SCRAMBLES[4], { spoken: true });
  await l.tutor.start('333', SCRAMBLES[4]);
  l.begin();
  for (let i = 0; i < 120 && !l.get().isSolved; i++) l.doNext();
  const { steps } = l.get().lesson!;
  expect(l.said.length).toBeLessThanOrEqual(steps.length + 2);
  expect(l.said.at(-1)).toBe('Solved');
  expect(l.said[0]).toMatch(/cross\. |^Turn the whole cube\. White underneath, \w+ in front$/);
});

test('a 2x2 has solutions too', async () => {
  const scramble = QUICK['222']();
  const l = lessonOn(scramble);
  await l.tutor.start('222', scramble);
  expect(l.get().plans.length).toBeGreaterThan(0);
  l.tutor.goTo(1000);
  expect(l.get().lesson!.state.get().done).toBe(l.get().lesson!.moves.length);
});

test('goes through a 4x4, step by step, with a turn of the upper half to and fro', async () => {
  const scramble = "Rw' U2 F Uw R2 Fw' D L Uw2 B' Rw F2 Uw' R D2 Fw2 L' U Rw2 B Uw R' Fw D' L2 Uw' F' Rw D B2";
  const l = lessonOn(scramble, { spoken: true });
  await l.tutor.start('444', scramble);
  const lesson = l.tutor.state.get().lesson!;
  expect(lesson.cubes[0].join()).toBe(applyAlg4(SOLVED4, scramble).join());
  for (const step of lesson.steps) {
    const at = lesson.starts[lesson.step];
    for (let k = 1; k <= step.moves.length; k++) l.tutor.goTo(at + k, lesson.step);
    while (!lesson.isStill) expect(lesson.advance(400).angles).toHaveLength(4);
    expect(lesson.advance(0).stickers.join()).toBe(lesson.cubes[at + step.moves.length].join());
    l.tutor.next();
  }
  expect(lesson.isOver).toBe(true);
  expect(lesson.cubes.at(-1)!.every((colour, i, all) => colour === all[i - (i % 16)])).toBe(true);
  expect(l.said.join()).toMatch(/wide/);
  expect(l.said.join()).not.toMatch(/undefined/);
});

test('goes through a Pyraminx, step by step', async () => {
  const seen = new Set<string>();
  for (let i = 0; i < 12; i++) {
    const scramble = scramblePyraminx();
    const l = lessonOn(scramble, { spoken: true });
    await l.tutor.start('pyram', scramble);
    const { lesson, plans } = l.tutor.state.get();
    expect(lesson!.cubes[0].join()).toBe(applyPyraminx(PYRAMINX, scramble).join());
    expect(plans[0].steps.every((step) => reasonOf(step, plans[0]).length > 10 && titleOf(step, plans[0]).length > 0)).toBe(true);
    for (const step of lesson!.steps) {
      seen.add(step.id);
      expect(step.moves.every((move) => describe(move, 'pyram').length > 5)).toBe(true);
      const at = lesson!.starts[lesson!.step];
      for (let k = 1; k <= step.moves.length; k++) l.tutor.goTo(at + k, lesson!.step);
      while (!lesson!.isStill) lesson!.advance(400);
      expect(lesson!.advance(0).stickers.join()).toBe(lesson!.cubes[at + step.moves.length].join());
      l.tutor.next();
    }
    expect(lesson!.isOver).toBe(true);
    // Every side has one colour, and the one it was built on is underneath.
    const end = lesson!.cubes.at(-1)!;
    expect([0, 1, 2, 3].every((side) => new Set(end.slice(side * 9, side * 9 + 9)).size === 1)).toBe(true);
    expect(end[0]).toBe(lesson!.plan.bottom);
    expect(holdOf(end, 'pyram').toLowerCase()).toMatch(/^(yellow|blue|red|green) underneath, (yellow|blue|red|green) in front$/);
    expect(l.said.join()).not.toMatch(/undefined|wide/);
  }
  expect([...seen]).toEqual(expect.arrayContaining(['hold', 'tips', 'v', 'll']));
});
