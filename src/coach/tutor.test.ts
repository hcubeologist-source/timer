import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { applyAlg, applyTurn, faceTurn, SOLVED, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { readChoices, type Choices } from './choices';
import { answer } from './coach';
import { Guide, reportsOf, upright } from './guide';
import type { Question } from './plan';
import { Tutor } from './tutor';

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
  /** Does the next move of the solution on the real cube, feeling for it where that is needed. */
  const doNext = () => {
    const { lesson } = tutor.state.get();
    const { done } = lesson!.guide.progress;
    for (const { face, amount } of reportsOf(lesson!.moves[done], lesson!.guide.cubes[done])) turn(face, amount);
    if (/^[xyz]/.test(lesson!.moves[done])) vi.advanceTimersByTime(1200);
  };
  /** The cube on screen, once it has come to rest. */
  const shown = (): Stickers => {
    const { lesson } = tutor.state.get();
    while (!lesson!.isStill) lesson!.advance(400);
    return lesson!.advance(0).stickers;
  };
  return { tutor, questions, said, turn, doNext, shown, get real() { return real; }, begin: () => tutor.onCube(real), get: () => tutor.state.get() };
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
    return new Guide(before.plan, before.cube).follow(cube, { face, amount: 1 }).undo.length > 0;
  })!;
  l.turn(wrong, 1);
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

test('with hints only, it waits and follows somebody going their own way', async () => {
  const l = lessonOn(SCRAMBLES[1], { help: 'hint' });
  await l.tutor.start('333', SCRAMBLES[1]);
  l.begin();
  expect(l.get().shown[0]).toBe(0);
  vi.advanceTimersByTime(5100);
  expect(l.get().shown[0]).toBe(1);
  vi.advanceTimersByTime(6000);
  expect(l.get().shown[0]).toBe(2);
  expect(l.get().shown[1]).toBe(0);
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
  tutor.goTo(5);
  expect(lesson!.state.get().done).toBe(0);
  tutor.show(0, 1);
  expect(seen).not.toHaveBeenCalled();
  tutor.show(0, 2);
  expect(seen).toHaveBeenCalled();
  tutor.goTo(100);
  expect(lesson!.state.get().done).toBe(lesson!.starts[1]);
});

test('says each step once', async () => {
  const l = lessonOn(SCRAMBLES[4], { spoken: true });
  await l.tutor.start('333', SCRAMBLES[4]);
  l.begin();
  for (let i = 0; i < 120 && !l.get().isSolved; i++) l.doNext();
  const { steps } = l.get().lesson!.plan;
  expect(l.said.length).toBeLessThanOrEqual(steps.length + 2);
  expect(l.said.at(-1)).toBe('Solved');
  expect(l.said[0]).toMatch(/cross\. /);
});

test('a 2x2 has solutions too', async () => {
  const scramble = QUICK['222']();
  const l = lessonOn(scramble);
  await l.tutor.start('222', scramble);
  expect(l.get().plans.length).toBeGreaterThan(0);
  l.tutor.goTo(1000);
  expect(l.get().lesson!.state.get().done).toBe(l.get().lesson!.moves.length);
});
