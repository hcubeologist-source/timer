import { expect, test } from 'vitest';
import { applyAlg, HOLDS, SOLVED, SPOTS, type Stickers } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { answer } from './coach';
import { countTurns } from './cube';
import { effort } from './fingers';
import { upright } from './guide';
import { casesOf } from './lists';
import type { Plan, Question } from './plan';
import { LEVELS, type CoachEvent } from './sets';

const isCorner = SPOTS.map(({ at }) => at.every((n) => n !== 0));
const centres = [0, 1, 2, 3, 4, 5].map((face) => face * 9 + 4);
/** All of one colour on every side, corners only for a 2x2. */
const isSolved = (cube: Stickers, event: CoachEvent) =>
  centres.every((centre) => {
    const side = [...cube.slice(centre - 4, centre + 5)].filter((_, i) => event === '333' || isCorner[centre - 4 + i]);
    return new Set(side).size === 1;
  });
const held = (cube: Stickers, plan: Plan) => applyAlg(cube, HOLDS[plan.hold].name);
const follow = (cube: Stickers, plan: Plan) =>
  plan.steps.map(((now) => ({ moves }) => (now = applyAlg(now, moves.join(' '))))(held(cube, plan)));
const ask = (event: CoachEvent, own: Partial<Question> = {}) => {
  const cube = applyAlg(SOLVED, QUICK[event]());
  return { cube, ...answer({ event, cube, colours: [3], sets: LEVELS[event][0].sets, unknown: [], ...own }) };
};

test.each([...LEVELS['333'].map((level) => ['333', level] as const), ...LEVELS['222'].map((level) => ['222', level] as const)])(
  'every scramble of %s has solutions for $id',
  (event, level) => {
    for (let i = 0; i < 8; i++) {
      const { cube, plans } = ask(event, { sets: level.sets });
      expect(plans.length).toBeGreaterThan(0);
      expect(plans[0].style).toBe('easy');
      for (const plan of plans) {
        expect(isSolved(follow(cube, plan).at(-1)!, event)).toBe(true);
        // A 2x2 has no centres, so there it is the colour of the finished side.
        if (event === '333') expect(HOLDS[plan.hold].faces[plan.bottom]).toBe(3);
        else if (plan.steps[0].name !== 'Layer but one') expect(follow(cube, plan)[0][27]).toBe(plan.bottom);
        expect(plan.turns).toBe(countTurns(plan.steps.flatMap(({ moves }) => moves)));
        const allowed = [...level.sets, ...plan.fresh];
        for (const { set } of plan.steps) if (set) expect(allowed).toContain(set);
      }
      const [easy, short] = ['easy', 'short'].map((style) => plans.find((plan) => plan.style === style));
      if (short) expect(short.turns).toBeLessThan(easy!.turns);
    }
  },
);

test('each step of a 3x3 does what it is called', () => {
  const below = (cube: Stickers, places: number[]) => places.every((place) => cube[place] === cube[Math.floor(place / 9) * 9 + 4]);
  const cross = [28, 30, 32, 34, 25, 16, 52, 43];
  const slots = [[29, 24, 21, 17, 14], [27, 26, 23, 15, 12]];
  for (let i = 0; i < 10; i++) {
    const { cube, plans } = ask('333', { sets: LEVELS['333'][2].sets });
    const [plan] = plans;
    const cubes = follow(cube, plan);
    plan.steps.forEach(({ id, name }, step) => {
      if (id === 'cross' || id === 'pair') expect(below(cubes[step], cross)).toBe(true);
      if (name === 'OLL') expect(new Set(cubes[step].slice(0, 9)).size).toBe(1);
      if (id === 'oll' || id === 'pll') expect(below(cubes[step], [...slots.flat(), ...cross])).toBe(true);
    });
    expect(plan.steps.filter(({ id }) => id === 'pair').length + (plan.steps[0].facts.extra ?? 0)).toBeLessThanOrEqual(4);
  }
});

test('any colour can be underneath', () => {
  for (const event of ['333', '222'] as const) {
    for (const colour of centres.keys()) {
      const { cube, plans } = ask(event, { colours: [colour] });
      expect(plans.every(({ bottom }) => bottom === colour)).toBe(true);
      expect(isSolved(follow(cube, plans[0]).at(-1)!, event)).toBe(true);
    }
  }
});

test('goes on from the middle of a solve, held as it is', () => {
  for (let i = 0; i < 10; i++) {
    const { cube, plans: [plan] } = ask('333');
    let now = held(cube, plan);
    const done = plan.steps.slice(0, 2 + (i % 3)).flatMap(({ moves }) => moves);
    now = applyAlg(now, done.slice(0, done.length - (i % 2)).join(' '));
    // Named by where the centres are, as a smart cube reports it.
    const upright = HOLDS.find(({ name }) => {
      const turned = applyAlg(now, name);
      return centres.every((centre, face) => turned[centre] === face);
    })!;
    const cubeNow = applyAlg(now, upright.name);
    const hold = HOLDS.findIndex(({ faces }) => centres.every((centre, place) => faces[now[centre]] === place));
    const { plans } = answer({ event: '333', cube: cubeNow, colours: [plan.bottom], sets: LEVELS['333'][0].sets, unknown: [], hold });
    expect(plans).toHaveLength(1);
    expect(plans[0].hold).toBe(hold);
    expect(isSolved(follow(cubeNow, plans[0]).at(-1)!, '333')).toBe(true);
  }
});

test('leaves out cases somebody does not know', () => {
  let left = 0;
  for (let i = 0; i < 6; i++) {
    const scramble = QUICK['333']();
    const cube = applyAlg(SOLVED, scramble);
    const question: Question = { event: '333', cube, colours: [3], sets: LEVELS['333'][2].sets, unknown: [] };
    const used = answer(question).plans[0].steps.find(({ set }) => set === 'full-oll');
    if (!used) continue;
    left++;
    const { plans } = answer({ ...question, unknown: [used.caseId!] });
    expect(plans.flatMap(({ steps }) => steps).some(({ caseId }) => caseId === used.caseId)).toBe(false);
    expect(isSolved(follow(cube, plans[0]).at(-1)!, '333')).toBe(true);
  }
  expect(left).toBeGreaterThan(0);
});

test('has nothing to do for a solved cube only', () => {
  const question: Question = { event: '333', cube: SOLVED, colours: [3], sets: LEVELS['333'][0].sets, unknown: [] };
  expect(answer(question).plans).toEqual([]);
  const twisted = SOLVED.slice();
  twisted[0] = 3;
  expect(() => answer({ ...question, cube: twisted })).toThrow();
});

test('knows easy turning from awkward turning', () => {
  const beats = (alg: string) => effort(alg.split(' '));
  expect(beats("R U R' U'")).toBeLessThan(beats("F U F' U'"));
  expect(beats("R U R'")).toBeLessThan(beats("B U B'"));
  expect(beats("R U R' U R U2 R'")).toBeLessThan(beats("R U y R' U R U2 R'"));
  expect(beats("M2 U M2 U2 M2 U M2")).toBeLessThan(beats("R2 B2 L2 F2 R2 B2 L2"));
});

/** A cube on which only the given algorithm is left to do, with white underneath. */
const leftWith = (alg: string, auf = '') => {
  const back = alg.split(' ').reverse().map((move) => (move[1] === '2' ? move : move[1] === "'" ? move[0] : `${move}'`)).join(' ');
  return upright(applyAlg(SOLVED, `x2 ${auf} ${back}`));
};

test.each(LEVELS['333'])('finds the way on from every last layer for $id', ({ sets }) => {
  for (const list of ['full-pll', 'full-oll', 'coll'] as const) {
    for (const { algs } of casesOf(list)) {
      for (const [auf, hold] of [['', undefined], ['U', 12]] as const) {
        const cube = leftWith(algs[0], auf);
        const { plans } = answer({ event: '333', cube, colours: [0], sets, unknown: [], hold });
        expect(plans.length).toBeGreaterThan(0);
        for (const plan of plans) {
          expect(isSolved(follow(cube, plan).at(-1)!, '333')).toBe(true);
          expect(plan.steps.every(({ part }) => part >= 2)).toBe(true);
        }
      }
    }
  }
});

test('sees that the top is flat already', () => {
  const [{ algs: [jPerm] }] = casesOf('full-pll').filter(({ name }) => name === 'Jb Perm');
  const { plans: [plan] } = answer({ event: '333', cube: leftWith(jPerm), colours: [0], sets: LEVELS['333'][4].sets, unknown: [] });
  expect(plan.steps.map(({ caseName }) => caseName)).toEqual(['Jb Perm']);
});

test.each([
  ['vls', 'VLS 3', 'back right'],
  // Another slot has a case that looks just like this one.
  ['zbls', "X- X L'", 'front right'],
] as const)('knows a last pair of %s from every side: %s', (list, name, slot) => {
  const alg = casesOf(list).find((one) => one.name === name)!.algs[0].split(' ');
  const hold = HOLDS.findIndex(({ faces }) => faces[0] === 3);
  const turned = ['', 'y', 'y2', "y'"].map((spin) => {
    const question: Question = { event: '333', cube: leftWith(alg.join(' '), spin), colours: [0], sets: [...LEVELS['333'][1].sets, list], unknown: [], hold };
    const [{ caseName, facts, moves }] = answer(question).plans[0].steps;
    expect(caseName).toBe(name);
    expect(facts.slot).toBe(slot);
    expect(moves.slice(-alg.length)).toEqual(alg);
    return moves.slice(0, -alg.length).join(' ');
  });
  // The cube is turned once at most, and not at all when it is held right.
  expect(turned.sort()).toEqual(['', 'y', "y'", 'y2']);
});
