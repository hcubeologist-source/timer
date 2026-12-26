import { expect, test } from 'vitest';
import { applyAlg, applyTurn, faceTurn, HOLDS, SOLVED, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { answer } from './coach';
import { isRotation } from './cube';
import { Guide, reportsOf, upright } from './guide';
import type { Plan } from './plan';
import { LEVELS } from './sets';

const planOf = (moves: string, hold = 0): Plan => ({
  style: 'easy', hold, bottom: 3, turns: 0, rotations: 0, beats: 0, price: 0, fresh: [],
  steps: [{ id: 'cross', part: 0, name: 'Cross', moves: moves.split(' '), facts: {} }],
});
/** A cube that reports quarter turns of its own faces, as a real one does. */
const cubeOf = (stickers: Stickers) => ({
  now: stickers,
  turn(face: number, amount: 1 | -1) {
    this.now = applyTurn(this.now, faceTurn(face, amount));
    return this.now;
  },
});

test('follows whole solutions, whatever they are made of', () => {
  for (let i = 0; i < 6; i++) {
    const cube = applyAlg(SOLVED, QUICK['333']());
    const { plans } = answer({ event: '333', cube, colours: [i % 6], sets: LEVELS['333'][4].sets, unknown: [] });
    for (const plan of plans) {
      const guide = new Guide(plan, cube);
      const real = cubeOf(cube);
      guide.moves.forEach((move, at) => {
        const reports = reportsOf(move, guide.cubes[at]);
        expect(reports.length === 0).toBe(isRotation(move));
        // Both layers beside a slice arrive in any order.
        if (i % 2) reports.reverse();
        reports.forEach(({ face, amount }, k) => {
          const { done, half, undo } = guide.follow(real.turn(face, amount), { face, amount });
          expect(undo).toEqual([]);
          if (k < reports.length - 1) expect(half || done > at + 1).toBe(true);
          else expect(done).toBeGreaterThanOrEqual(at + 1);
        });
        expect(upright(guide.cubes[at + 1]).join()).toBe(real.now.join());
      });
      expect(guide.isDone).toBe(true);
    }
  }
});

test('a half turn can go either way, and opposite sides in either order', () => {
  const guide = new Guide(planOf("R2 U D' F"), SOLVED);
  const real = cubeOf(SOLVED);
  const turn = (face: number, amount: 1 | -1) => guide.follow(real.turn(face, amount), { face, amount });
  expect(turn(1, -1)).toEqual({ done: 0, half: true, undo: [] });
  expect(turn(1, -1)).toEqual({ done: 1, half: false, undo: [] });
  expect(turn(3, -1)).toEqual({ done: 1, half: true, undo: [] });
  expect(turn(0, 1)).toEqual({ done: 3, half: false, undo: [] });
});

test('says how to get back, as it looks in the hands', () => {
  const hold = HOLDS.findIndex(({ name }) => name === 'z2'); // yellow on top, blue on the right seen from green
  const guide = new Guide(planOf("R U R'", hold), SOLVED);
  const real = cubeOf(SOLVED);
  const { faces } = HOLDS[hold];
  const own = (place: number) => faces.indexOf(place);
  const turn = (place: number, amount: 1 | -1) => guide.follow(real.turn(own(place), amount), { face: own(place), amount });
  expect(turn(1, 1)).toMatchObject({ done: 1, undo: [] });
  expect(turn(2, 1)).toMatchObject({ done: 1, undo: ["F'"] });
  expect(turn(0, 1)).toMatchObject({ undo: ["U'", "F'"] });
  expect(turn(0, -1)).toMatchObject({ undo: ["F'"] });
  expect(turn(2, -1)).toMatchObject({ done: 1, undo: [] });
  expect(turn(1, -1)).toMatchObject({ done: 0, undo: [] });
});

test('knows every kind of move', () => {
  const moves = "R2 U M' U2 M2 r U' r2 x R2 f S E' u2 y l' b' d z' F B2 x2 S2 E2 L D' M";
  for (let hold = 0; hold < 24; hold += 5) {
    const guide = new Guide(planOf(moves, hold), SOLVED);
    const real = cubeOf(SOLVED);
    guide.moves.forEach((move, at) => {
      for (const { face, amount } of reportsOf(move, guide.cubes[at])) expect(guide.follow(real.turn(face, amount), { face, amount }).undo).toEqual([]);
      if (isRotation(move)) guide.pass();
      expect(guide.progress).toMatchObject({ done: at + 1, half: false });
    });
    expect(guide.isDone).toBe(true);
  }
});
