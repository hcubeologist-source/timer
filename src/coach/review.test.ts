import { expect, test } from 'vitest';
import { applyAlg, HOLDS, parseAlg, SOLVED, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import type { Turn } from '../core/recording';
import { answer } from './coach';
import { countTurns } from './cube';
import { holdIndexOf, reportsOf, upright } from './guide';
import type { Plan } from './plan';
import { review, wasteOf } from './review';
import { isWell, notesOf, summaryOf, titleOfStep, worstOf } from './reviewWords';
import { LEVELS, type SetId } from './sets';
import { readMoves } from './typed';

const FULL: SetId[] = ['2-look-oll', '2-look-pll', 'full-oll', 'full-pll'];
const BASIC = LEVELS['333'][0].sets;
const known = { sets: FULL, unknown: [] };
const split = (alg: string) => alg.split(' ').filter(Boolean);
const undo = (alg: string) => split(alg).reverse().map((move) => (move.endsWith("'") ? move[0] : move.endsWith('2') ? move : `${move}'`));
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
  let [whole, offered] = [0, 0];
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
    // Unless it finished something halfway through, and so belongs to two steps.
    whole += Number(own.waste.reduce((sum, { from, to }) => sum + countTurns(own.moves.slice(from, to)), 0) >= 28);
    // Two pairs that go in at once by chance are not compared with one.
    if (step.same) {
      offered++;
      const at = go(cube, own.moves.slice(0, step.from));
      expect(hasCross(go(at, step.same.moves))).toBe(true);
      expect(pairsIn(go(at, step.same.moves))).toBeGreaterThan(pairsIn(at));
    }
    expect(notesOf(step, own).join(' ')).toMatch(/instead of .* did nothing/);
    expect(summaryOf(own).join(' ')).toMatch(/Done well: .*Work on the/);
  }
  expect(whole).toBeGreaterThan(2);
  expect(offered).toBeGreaterThan(2);
});

test('what it offers instead does the same from where somebody was', () => {
  let offers = 0;
  // Some solves of the coach leave nothing to offer, so there are more of them when it was few.
  for (let i = 0; i < 7 || (offers < 3 && i < 30); i++) {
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
  expect(offers).toBeGreaterThan(2);
});

test('two looks are fine for somebody who does not know one', () => {
  const blamed: string[] = [];
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const moves = movesOf(planFor(cube, BASIC));
    const own = review({ sets: BASIC, unknown: [], cube, solve: { moves } });
    for (const step of own.steps) if ((step.id === 'oll' || step.id === 'pll') && step.grade !== null && !isWell(step)) blamed.push(JSON.stringify(step));
  }
  // Once in some hundred solves the coach itself goes a longer way round.
  expect(blamed.length, blamed.join('\n')).toBeLessThan(2);
});

test('a recording says the same as the typed moves', () => {
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const moves = movesOf(planFor(cube));
    const typed = review({ ...known, cube, solve: { moves } });
    const own = review({ ...known, cube, solve: { turns: reported(cube, moves) } });
    expect(own.isSolved).toBe(true);
    // With the moves, as it is a different solve every time.
    expect(own.steps.map(({ id }) => id), moves.join(' ')).toEqual(typed.steps.map(({ id }) => id));
    expect(own.steps.map(({ pairs }) => pairs)).toEqual(typed.steps.map(({ pairs }) => pairs));
    // The rotations are guessed, so it can come out a little different.
    expect(Math.abs(own.accuracy - typed.accuracy)).toBeLessThan(18);
    expect(own.steps.slice(1).filter(({ to, from }) => to > from).every(({ pause }) => pause! >= 0)).toBe(true);
    expect(typed.steps.every(({ pause }) => pause === undefined)).toBe(true);
  }
});

test('a cross with a pair in it is not taken for ZZ', () => {
  const cube = go(SOLVED, split("F2 L2 U2 L F2 L2 D2 F2 R2 D2 R D' B' R' U B2 U F2 D F"));
  const own = review({ ...known, cube, solve: { moves: split("y' B2 R F D' R' L2 U2 L U2 L' U' L U L' U L' U L U R U' R' U' R' U' R U' R' U2 R x R2 D2 R U R' D2 R U' R x' U2") } });
  expect(own.steps.map(({ id }) => id)).toEqual(['cross', 'pair', 'pair', 'pair', 'oll', 'pll']);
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

test('a cross is not taken for blocks', () => {
  const alg = split("B' F2 D2 L' R D");
  const cube = go(SOLVED, [...undo("y' U' L U2 L' U' L U L' R U R' U' F' U F U R U' R'"), ...undo("U' R U R'"), ...undo(alg.join(' '))]);
  for (const more of [[], split("U' R U R'")]) expect(review({ ...known, cube, solve: { moves: [...alg, ...more, "L'", 'D'] } }).method).not.toBe('roux');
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
  expect(waste('F U U R')).toEqual([]);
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

/** Goes over a solve with one pair left that ends in the case `had` is for, on which `done` is turned. The coach does the rest. */
function slipped(had: string, done: string, pair = "R U' R'") {
  const cube = go(SOLVED, [...undo(had), ...undo(pair)]);
  const moves = [...split(pair), ...split(done)];
  const [plan] = answer({ event: '333', cube: go(cube, moves), colours: [3], sets: FULL, unknown: [] }).plans;
  const own = review({ ...known, cube, solve: { moves: plan ? [...moves, ...movesOf(plan)] : moves } });
  expect(own.isSolved).toBe(true);
  own.steps.slice(1).forEach(({ from }, k) => expect(from).toBe(own.steps[k].to));
  return own;
}
const SUNE = "R U R' U R U2 R'";
const ANTISUNE = "R U2 R' U' R U' R'";
const T = "R U R' U' R' F R2 U' R' U' R U R' F'";
const JB = "R U R' F' R U R' U' R' F R2 U' R'";

test('an algorithm for another OLL is told from the right one, and the next try is a step of its own', () => {
  const own = slipped(ANTISUNE, SUNE);
  const [first, second] = own.steps.filter(({ id }) => id === 'oll');
  expect(first).toMatchObject({ caseName: 'OLL 26, Anti-Sune', slip: { meant: 'OLL 27, Sune' } });
  expect(second).toMatchObject({ again: 1, caseName: first.slip!.left });
  expect(second.slip).toBeUndefined();
  expect(isWell(first)).toBe(false);
  expect(isWell(second)).toBe(true);
  expect(notesOf(first, own).join(' ')).toMatch(/^You had OLL 26, Anti-Sune, but did the algorithm for OLL 27, Sune\. That left OLL .*, and took \d+ more turns\./);
  expect(titleOfStep(second, own.bottom)).toBe('OLL again');
});

test('a wrong PLL names the case it left', () => {
  const wrong = slipped(T, JB);
  const [first, second] = wrong.steps.filter(({ id }) => id === 'pll');
  expect(notesOf(first, wrong).join(' ')).toMatch(/^You had T perm, but did the algorithm for Jb perm\. That left \w+ perm, and took \d+ more turns\./);
  expect(second).toMatchObject({ again: 1, caseName: first.slip!.left });

  const turned = slipped(T, `U ${T}`);
  expect(notesOf(turned.steps.find(({ id }) => id === 'pll')!, turned)[0]).toBe('You had T perm, and did the right algorithm from the wrong side.');
});

test('a pair that goes in the wrong way round first is noticed, and one that comes out', () => {
  const seen = { misplaced: 0, lostPairs: 0 };
  for (let i = 0; i < 40 && (seen.misplaced === 0 || seen.lostPairs === 0); i++) {
    const cube = scrambled();
    const plan = planFor(cube);
    const place = plan.steps.findLastIndex(({ id }) => id === 'pair');
    if (place < 2) continue;
    const before = [...split(HOLDS[plan.hold].name), ...plan.steps.slice(0, place).flatMap(({ moves }) => moves)];
    for (const wrong of ["R U R'", "R U' R'", "F' U F", "F' U' F", "L' U L", "U' L' U L", "U R U' R'"]) {
      const now = go(cube, [...before, ...split(wrong)]);
      const [next] = answer({ event: '333', cube: upright(now), colours: [3], sets: FULL, unknown: [], hold: holdIndexOf(now) }).plans;
      const own = review({ ...known, cube, solve: { moves: [...before, ...split(wrong), ...next.steps.flatMap(({ moves }) => moves)] } });
      for (const step of own.steps) {
        const words = notesOf(step, own).join(' ');
        if (step.misplaced) {
          seen.misplaced++;
          expect(words).toMatch(/^It went in (the wrong way round|at the wrong slot) first and had to come out again, which took \d+ turns?\./);
        }
        if (step.lostPairs) {
          seen.lostPairs++;
          expect(words).toMatch(/The .* pairs? came out on the way and had to go in again\./);
        }
      }
    }
  }
  expect(seen.misplaced).toBeGreaterThan(0);
  expect(seen.lostPairs).toBeGreaterThan(0);
}, 20_000);

test('an algorithm that is two others in a row is still one', () => {
  const corners = "F R U' R' U' R U R' F' R U R' U' R' F R F'";
  const own = slipped(corners, corners);
  expect(own.steps.filter(({ id }) => id === 'pll')).toMatchObject([{ grade: 'best' }]);
  expect(own.steps.some(({ slip }) => slip)).toBe(false);
});

test('nothing went wrong in what the coach does itself', () => {
  for (let i = 0; i < 12; i++) {
    const cube = scrambled();
    const sets = i % 2 ? FULL : BASIC;
    const unknown = i % 3 === 0 ? ['2-look-oll:OLL 21 - H', '2-look-oll:OLL 26 - Anti-Sune', 'full-oll:OLL 21 - H'] : [];
    const plan = answer({ event: '333', cube, colours: [3], sets, unknown }).plans[0];
    const own = review({ cube, sets, unknown, solve: { moves: movesOf(plan) } });
    expect(own.steps.filter(({ slip, misplaced, lostPairs, again, isLong }) => slip || misplaced || lostPairs || again || isLong).map((step) => [plan.steps.map(({ moves }) => moves.join(' ')), step])).toEqual([]);
  }
});

const ZB: SetId[] = [...FULL, 'keyhole', 'xcross', 'zbls', 'zbll'];
const WITH_ZB = {
  cube: applyAlg(SOLVED, "B2 D2 B2 D R2 U' F2 D' U' B' D2 B2 U2 R2 D F D' F2 R"),
  moves: split("x' z' U' r' R2 U' R2 D' R2 U R' U' D' R' U' R L' U' L R' U R U R' U2 R U R D R' U2 R D' R'"),
};
test('ZBLS and ZBLL are called that, and not an OLL with a PLL that fell out', () => {
  const own = review({ cube: WITH_ZB.cube, sets: ZB, unknown: [], solve: { moves: WITH_ZB.moves } });
  expect(own.isSolved).toBe(true);
  expect(own.steps.map((step) => titleOfStep(step, own.bottom))).toEqual(['White x-cross', 'Green and orange pair', 'Blue and red pair', 'ZBLL']);
  const [pair, top] = own.steps.slice(-2);
  expect(pair.caseName).toMatch(/^ZBLS /);
  expect(top.caseName).toMatch(/^ZBLL /);
  expect(isWell(top)).toBe(true);
  for (const step of own.steps) expect(notesOf(step, own).length).toBeGreaterThan(0);
});

test('whoever knows neither had luck with the same turns, unless the algorithm is one of nothing else', () => {
  const own = review({ ...known, cube: WITH_ZB.cube, solve: { moves: WITH_ZB.moves } });
  expect(own.steps.filter(({ set }) => set === 'zbls')).toEqual([]);
  const sune = undo("R U R' U R U2 R'");
  const lucky = review({ ...known, cube: applyAlg(SOLVED, ['x2', ...sune, 'x2'].join(' ')), solve: { moves: ['x2', ...split("R U R' U R U2 R'")] } });
  expect(lucky.steps.filter(({ id }) => id === 'll')).toEqual([]);
});

test('the coach goes over its own ZBLS and ZBLL', () => {
  let seen = 0;
  for (let i = 0; i < 6; i++) {
    const cube = scrambled();
    const plan = planFor(cube, ZB);
    const own = review({ cube, sets: ZB, unknown: [], solve: { moves: movesOf(plan) } });
    const used = plan.steps.flatMap(({ set }) => (set === 'zbls' || set === 'zbll' ? [set] : []));
    const told = own.steps.flatMap(({ set }) => (set ? [set] : []));
    for (const set of used) expect(told, plan.steps.map(({ moves }) => moves.join(' ')).join(' / ')).toContain(set);
    if (used.includes('zbll')) expect(own.steps.at(-1)!.id).toBe('ll');
    seen += used.length;
  }
  expect(seen).toBeGreaterThan(0);
});
