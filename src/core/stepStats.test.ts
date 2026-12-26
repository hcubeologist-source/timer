import { describe, expect, it } from 'vitest';
import { applyTurn, faceTurn, SOLVED } from './cube3';
import { movesOf, positions, readTurns, writeTurns } from './recording';
import { Timeline } from './replay';
import { isSolved, simulateSolve } from './simulatedSolve';
import { asSplits, averageCases, averageSteps, partsOf, splitAll } from './stepStats';
import { handsOf, replayOf, splitsOf, wholeOf } from './steps';
import type { Solve } from './types';

const F2L = ["D R2 F' L D' F", "U R U' R'", "U' L' U L", "U R' U' R", "U' L U L'"];
const SUNE = "R U R' U R U2 R'";
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const solve = (steps: string[], pauseMs = 500, rest: Partial<Solve> = {}): Solve => {
  const { turns } = simulateSolve(steps, { pauseMs });
  return {
    id: crypto.randomUUID(), session: '333', event: '333', ms: turns.at(-1)!.at, penalty: 0, scramble: '', at: 0,
    source: 'smart-cube', turns: writeTurns(turns), ...rest,
  };
};

describe('step averages', () => {
  const solves = [solve([...F2L, SUNE, T], 500), solve([...F2L, SUNE, 'U'], 1000)];
  it('add up to the average solve, with a skipped step as zero', () => {
    const { method, solves: split } = splitAll(solves, null)!;
    expect(method).toBe('cfop');
    const { steps, parts, ms } = averageSteps(split);
    expect(parts.map(({ name }) => name)).toEqual(['Cross', 'F2L', 'OLL', 'PLL']);
    expect(Math.round(ms)).toBe((solves[0].ms + solves[1].ms) / 2);
    expect(parts.reduce((sum, part) => sum + part.ms, 0)).toBeCloseTo(ms);
    expect(steps[5].pause).toBe(750);
    expect(steps[5].best).toBe(split[0].splits.steps[5].to - split[0].splits.steps[5].from);
  });
  it('count picking the cube up and putting it down, for solves with a timer', () => {
    const timed = ([pickup, drop]: [number, number], turned = solves[0]) => ({ ...turned, id: crypto.randomUUID(), pickup, ms: turned.ms + pickup + drop });
    const { method, solves: split } = splitAll([timed([400, 200]), timed([600, 300]), solves[0]], null)!;
    expect(split.map(({ splits }) => splits.hands)).toEqual([{ pickup: 400, drop: 200 }, { pickup: 600, drop: 300 }, null]);
    expect(wholeOf(split[0].splits)).toBe(solves[0].ms + 600);
    const usual = averageSteps(split);
    expect(usual.hands).toEqual({ pickup: 500, drop: 250 });
    expect(wholeOf(asSplits(method, usual))).toBeCloseTo(solves[0].ms + 750);
    expect(averageSteps([split[2]]).hands).toBeNull();
    expect(handsOf({ ...timed([400, 200]), ms: 1000 })).toBeNull(); // a time that was changed by hand
  });
  it('count a solve with one turn left, which can still be played back', () => {
    const turns = readTurns(solves[0].turns!)!;
    const cubes = positions(turns);
    const short = {
      ...solves[0], id: 'short', ms: solves[0].ms + 500, penalty: 2000, pickup: 300,
      turns: writeTurns(turns.slice(0, -1)), end: Array.from(cubes.at(-2)!, (colour) => 'URFDLB'[colour]).join(''),
    } as const;
    const both = splitAll([short, solves[0]], null)!;
    expect(both.solves).toHaveLength(2);
    expect(averageSteps(both.solves).steps).toHaveLength(7);
    expect(partsOf(both.solves[0].splits).map(({ left }) => left)).toEqual([undefined, undefined, undefined, 'turn']);
    expect(handsOf(short)!.pickup).toBe(300);
    const { end } = replayOf(short, null)!;
    expect(isSolved(end)).toBe(false);
    expect([0, 1, 2, 3, 4, 5].some((face) => ([1, -1] as const).some((amount) => isSolved(applyTurn(end, faceTurn(face, amount)))))).toBe(true);
    expect(isSolved(replayOf(solves[0], null)!.end)).toBe(true);
  });
  it('leave out a solve that was given up, whatever its penalty, but show the parts it did get to', () => {
    const turns = readTurns(solves[0].turns!)!;
    const cubes = positions(turns);
    const given = (count: number) => ({
      ...solves[0], id: `given ${count}`, turns: writeTurns(turns.slice(0, count)), end: Array.from(cubes[count], (colour) => 'URFDLB'[colour]).join(''),
    });
    expect(splitAll([given(28)], null)).toBeNull();
    const parts = partsOf(splitsOf(given(17), null)!); // in the third pair
    expect(parts.map(({ name, steps, left }) => [name, steps.length, left])).toEqual([['Cross', 1, undefined], ['F2L', 3, 'more']]);
  });
  it('leave out solves without a recording, DNFs and other methods', () => {
    const roux = solve(["F' D L U2 L' B", "r U R' U2 M U' R U' r'", "R U R' U' R' F R2 U' R' U' R U R' F'", "U M' U M U' M' U2 M U2 M2 U"]);
    const { turns: _, ...timed } = solve([...F2L, SUNE, T]);
    const split = splitAll([...solves, roux, timed, solve([...F2L, SUNE, T], 500, { penalty: 'dnf' })], null)!;
    expect(split.solves).toHaveLength(2);
    expect(splitAll([timed], null)).toBeNull();
  });
  it('put the slowest last layer case first', () => {
    const { solves: split } = splitAll(solves, null)!;
    expect(averageCases(split).map(({ name, count }) => [name, count])).toEqual([['T perm', 1], ['OLL 27, Sune', 2]]);
  });
  it('group the pairs into F2L', () => {
    const { solves: split } = splitAll(solves, null)!;
    const f2l = partsOf(split[0].splits)[1];
    expect(f2l.steps).toHaveLength(4);
    expect(f2l.turns).toBe(16);
  });
});

describe('Timeline', () => {
  const { turns } = simulateSolve([...F2L, "M' U M U2 M' U M R L'"]);
  const moves = movesOf(turns);
  const start = positions(turns)[0];
  const timeline = new Timeline(start, moves);
  it('starts scrambled and ends solved', () => {
    expect(timeline.at(-5000).stickers).toEqual(start);
    expect(timeline.at(-5000).angles).toEqual([0, 0, 0]);
    expect(isSolved(timeline.at(turns.at(-1)!.at).stickers)).toBe(true);
    expect(isSolved(SOLVED)).toBe(true);
  });
  it('never jumps: a turn ends exactly where the next position begins', () => {
    const quarter = Math.PI / 2;
    moves.forEach((move, i) => {
      const before = timeline.at(move.at - 0.01);
      const angle = before.angles[(move.layer ?? 0) + 1];
      if (i === 0 || moves[i - 1].at < move.at) expect(Math.abs(Math.abs(angle) - quarter)).toBeLessThan(0.01);
      expect(timeline.at(move.at).stickers).toEqual(moves.slice(0, timeline.movesDone(move.at)).reduce(applyTurn, start));
    });
  });
});
