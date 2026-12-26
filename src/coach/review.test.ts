import { expect, test } from 'vitest';
import { applyAlg, HOLDS, parseAlg, SOLVED, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import type { Turn } from '../core/recording';
import { answer } from './coach';
import { countTurns } from './cube';
import { reportsOf } from './guide';
import type { Plan } from './plan';
import { review, wasteOf } from './review';
import { isWell, notesOf, summaryOf, titleOfStep, worstOf } from './reviewWords';
import { LEVELS, type SetId } from './sets';
import { readMoves } from './typed';

const FULL: SetId[] = ['2-look-oll', '2-look-pll', 'full-oll', 'full-pll'];
const BASIC = LEVELS['333'][0].sets;
const known = { sets: FULL, unknown: [] };
const split = (alg: string) => alg.split(' ').filter(Boolean);
const scrambled = () => applyAlg(SOLVED, QUICK['333']());
const planFor = (cube: Stickers, sets: readonly SetId[] = FULL) => answer({ event: '333', cube, colours: [3], sets, unknown: [] }).plans[0];
const movesOf = (plan: Plan) => [...split(HOLDS[plan.hold].name), ...plan.steps.flatMap(({ moves }) => moves)];
const go = (cube: Stickers, moves: readonly string[]) => applyAlg(cube, moves.join(' '));
/** What a smart cube reports for these moves. */
const reported = (cube: Stickers, moves: readonly string[], gap = 200): Turn[] => {
  let held = cube;
  return moves.flatMap((move, i) => {
    const turns = reportsOf(move, held).map(({ face, amount }, k): Turn => ({ face, amount, at: i * gap + k * 10 }));
    held = go(held, [move]);
    return turns;
  });
};
/** Pairs, the cross and the top as they look on a cube held any way. */
const below = [28, 30, 32, 34];
const hasCross = (cube: Stickers) => [...below, 25, 16, 52, 43].every((place) => cube[place] === cube[Math.floor(place / 9) * 9 + 4]);
const pairs = [[29, 26, 15, 23, 12], [27, 24, 44, 21, 41], [35, 17, 51, 14, 48], [33, 42, 53, 39, 50]];
const pairsIn = (cube: Stickers) => pairs.filter((places) => places.every((place) => cube[place] === cube[Math.floor(place / 9) * 9 + 4])).length;

test('the coach finds nothing wrong with its own solutions', () => {
  for (let i = 0; i < 8; i++) {
    const cube = scrambled();
    const plan = planFor(cube);
    const own = review({ ...known, cube, solve: { moves: movesOf(plan) } });
    expect(own.isSolved).toBe(true);
    expect(own.method).toBe('cfop');
    expect(own.taken).toBeUndefined();
    expect(own.bottom).toBe(3);
    expect(own.turns).toBe(plan.turns);
    expect(own.accuracy).toBeGreaterThan(85);
    expect(own.steps.filter(({ id }) => id === 'rest')).toEqual([]);
    const poor = own.steps.filter((step) => step.grade && !isWell(step));
    // What looks best to the end is not always what looks best for a single step.
    expect(poor.length, JSON.stringify(poor)).toBeLessThanOrEqual(1);
    expect(own.whole?.turns).toBe(plan.turns);
    // Every move belongs to one step, in order.
    expect(own.steps.at(-1)!.to).toBe(own.moves.length);
    own.steps.slice(1).forEach(({ from }, k) => expect(from).toBe(own.steps[k].to));
  }
});

test('a detour is found, with turns that did nothing and a better way from the same place', () => {
  for (let i = 0; i < 5; i++) {
    const cube = scrambled();
    const plan = planFor(cube);
    const place = plan.steps.findIndex(({ id }) => id === 'pair');
    const start = split(HOLDS[plan.hold].name);
    const before = [...start, ...plan.steps.slice(0, place).flatMap(({ moves }) => moves)];
    const rest = plan.steps.slice(place).flatMap(({ moves }) => moves);
    // The first is a loop. The second pulls a slot apart and puts it back.
    const detour = split("R U R' U R U' R' U2 L' U' L U' L' U L U2");
    const moves = [...before, ...split("F F'"), ...detour, ...detour.map((move) => (move.endsWith("'") ? move[0] : move.endsWith('2') ? move : `${move}'`)).reverse(), ...rest];
    const own = review({ ...known, cube, solve: { moves } });
    // Most often it is the first pair, but the detour can put another one in by chance.
    const step = worstOf(own)!;
    expect(step.id).toBe('pair');
    expect(own.waste.length).toBeGreaterThan(0);
    expect(own.waste.reduce((sum, { from, to }) => sum + countTurns(own.moves.slice(from, to)), 0)).toBeGreaterThanOrEqual(28);
    expect(step.same).toBeDefined();
    const at = go(cube, own.moves.slice(0, step.from));
    expect(hasCross(go(at, step.same!.moves))).toBe(true);
    expect(pairsIn(go(at, step.same!.moves))).toBeGreaterThan(pairsIn(at));
    expect(notesOf(step, own).join(' ')).toMatch(/instead of .* did nothing/);
    expect(summaryOf(own).join(' ')).toMatch(/Done well: .*Work on the/);
  }
});

test('what it offers instead does the same from where somebody was', () => {
  let offers = 0;
  for (let i = 0; i < 7; i++) {
    const cube = scrambled();
    const own = review({ ...known, cube, solve: { moves: movesOf(planFor(cube, BASIC)) } });
    for (const step of own.steps) {
      const at = go(cube, own.moves.slice(0, step.from));
      for (const better of [step.same, step.best]) {
        if (!better) continue;
        offers++;
        const then = go(at, better.moves);
        expect(hasCross(then), `${step.id}: ${better.moves.join(' ')}`).toBe(true);
        if (step.id === 'pair') expect(pairsIn(then)).toBeGreaterThan(pairsIn(at));
        if (step.id === 'oll' || step.id === 'pll') expect(new Set(then.slice(0, 9)).size).toBe(1);
        if (step.id === 'pll') expect([1, 2, 4, 5].every((side) => new Set(then.slice(side * 9, side * 9 + 9)).size === 1)).toBe(true);
      }
    }
  }
  expect(offers).toBeGreaterThan(5);
});

test('two looks are fine for somebody who does not know one', () => {
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const moves = movesOf(planFor(cube, BASIC));
    const own = review({ sets: BASIC, unknown: [], cube, solve: { moves } });
    for (const step of own.steps) if (step.id === 'oll' || step.id === 'pll') expect(step.grade === null || isWell(step), JSON.stringify(step)).toBe(true);
  }
});

test('a recording says the same as the typed moves', () => {
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const moves = movesOf(planFor(cube));
    const typed = review({ ...known, cube, solve: { moves } });
    const own = review({ ...known, cube, solve: { turns: reported(cube, moves) } });
    expect(own.isSolved).toBe(true);
    expect(own.steps.map(({ id }) => id)).toEqual(typed.steps.map(({ id }) => id));
    expect(own.steps.map(({ pairs }) => pairs)).toEqual(typed.steps.map(({ pairs }) => pairs));
    // The rotations are guessed, so it can come out a little different.
    expect(Math.abs(own.accuracy - typed.accuracy)).toBeLessThan(18);
    expect(own.steps.slice(1).filter(({ to, from }) => to > from).every(({ pause }) => pause! >= 0)).toBe(true);
    expect(typed.steps.every(({ pause }) => pause === undefined)).toBe(true);
  }
});

test('finds how the cube was held when nobody wrote it down', () => {
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const plan = planFor(cube);
    const own = review({ ...known, cube, solve: { moves: plan.steps.flatMap(({ moves }) => moves) } });
    expect(own.isSolved).toBe(true);
    expect(go(cube, own.taken ?? []).join()).toBe(go(cube, split(HOLDS[plan.hold].name)).join());
  }
});

test('goes over half a solve up to where it got, and on from there', () => {
  const cube = scrambled();
  const plan = planFor(cube);
  const start = split(HOLDS[plan.hold].name);
  for (let parts = 1; parts < plan.steps.length; parts++) {
    const moves = [...start, ...plan.steps.slice(0, parts).flatMap(({ moves }) => moves)];
    const own = review({ ...known, cube, solve: { moves: [...moves, "L'", 'D'] } });
    if (own.isSolved || own.lacks) continue;
    const last = own.steps.at(-1)!;
    expect(last.id).toBe('rest');
    expect(own.moves.slice(last.from)).toEqual(["L'", 'D']);
    expect(last.best!.moves.some((move) => /[URFDLBMESurfdlb]/.test(move))).toBe(true);
    const at = go(cube, own.moves.slice(0, last.from));
    const end = own.rest!.steps.flatMap(({ moves }) => moves);
    const [lead] = [last.best!.moves.slice(0, last.best!.moves.length - own.rest!.steps[0].moves.length)];
    const solved = go(at, [...lead, ...end]);
    expect([0, 1, 2, 3, 4, 5].every((side) => new Set(solved.slice(side * 9, side * 9 + 9)).size === 1)).toBe(true);
    expect(summaryOf(own)[0]).toMatch(/good up to .* not solved yet/);
  }
});

test('one turn missing at the end is no reason not to go over the last step', () => {
  const cube = scrambled();
  const plan = planFor(cube);
  const all = movesOf(plan);
  const own = review({ ...known, cube, solve: { moves: [...all, 'U'] } });
  expect(own.isSolved).toBe(false);
  expect(own.lacks).toBe("U'");
  // A PLL that was skipped still is the last step.
  expect(own.steps.at(-1)!.id).toBe('pll');
  expect(summaryOf(own)[0]).toBe("One turn is missing at the end: U'.");
});

test('has nothing to say about what is no solve', () => {
  const cube = go(SOLVED, split("R U2 F' L2 D B2 R' U F2 L' B2 D2 R2 F2 U' L2 D' F2 R2 U'"));
  for (const moves of [[], ['x', 'y'], split("R U R' U' R U R' U'")]) {
    const own = review({ ...known, cube, solve: { moves } });
    expect(own.steps).toEqual([]);
    expect(own.isSolved).toBe(false);
  }
});

test('turns that did nothing are found, and algorithms are left alone', () => {
  const waste = (alg: string, starts: number[] = []) => {
    const moves = split(alg);
    const moments = moves.reduce((all, move) => [...all, go(all.at(-1)!, [move])], [SOLVED]).map((real) => ({ real }));
    return wasteOf(moves, moments, starts).map(({ from, to, instead }) => [moves.slice(from, to).join(' '), instead.join(' ')]);
  };
  expect(waste("R U R' U'")).toEqual([]);
  expect(waste("R U U' R'")).toEqual([["R U U' R'", '']]);
  expect(waste('F U U R')).toEqual([['U U', 'U2']]);
  expect(waste("F U D U R")).toEqual([['U D U', 'U2 D']]);
  expect(waste('F U U R', [2])).toEqual([]);
  expect(waste("R2 U R U R' U' R' U' R' U R'")).toEqual([]);
});

test('reads moves the way people write them', () => {
  expect(readMoves("(R U R' U')  Rw2 // the cross\n M2’ X y RUR'U' F2' U3 [f R f'] Lw' e")).toEqual(
    ['R', 'U', "R'", "U'", 'r2', 'M2', 'x', 'y', 'R', 'U', "R'", "U'", 'F2', "U'", 'f', 'R', "f'", "l'", 'E'],
  );
  expect(readMoves(readMoves("R U2 F' Rw M' x").join(' ')).flatMap(parseAlg).length).toBeGreaterThan(5);
  expect(readMoves('  ')).toEqual([]);
  for (const wrong of ['K', 'R5', 'xw', "R''", 'hello']) expect(() => readMoves(`R U ${wrong}`)).toThrow(wrong);
});

test('each step has a name and something to say', () => {
  const cube = scrambled();
  const own = review({ ...known, cube, solve: { moves: movesOf(planFor(cube, BASIC)) } });
  for (const step of own.steps) {
    expect(titleOfStep(step, own.bottom)).toMatch(/^(Yellow (x-)?cross|\w+ and \w+ pair|\d pairs at once|OLL|PLL)$/);
    if (!step.isSkipped) expect(notesOf(step, own).join(' ')).toMatch(/^[A-Z0-9].*\.$/);
  }
});
