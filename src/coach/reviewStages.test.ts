import { expect, test } from 'vitest';
import { HOLDS, SOLVED, type Stickers } from '../core/cube3';
import { SOLVED4 } from '../core/cube4';
import { PYRAMINX, PYRAMINX_HOLDS } from '../core/pyraminx';
import { SKEWB } from '../core/skewb';
import { answer } from './coach';
import { isRotation, split } from './cube';
import type { Plan, Question } from './plan';
import { afterMoves, isSolvedAs, takenFor } from './positions';
import { wasteOf } from './review';
import { reviewStages } from './reviewStages';
import { notesOf, summaryOf, takenAs, titleOfStep, whyNoSteps, worstOf } from './reviewWords';
import { LEVELS, type CoachEvent } from './sets';
import { walkOf } from './walk';

type Other = Exclude<CoachEvent, '333' | '333oh'>;
const START: Record<Other, Stickers> = { '222': SOLVED, '444': SOLVED4, pyram: PYRAMINX, skewb: SKEWB };
const FACES: Record<Other, string[]> = { '222': split('U R F'), '444': split('U R F D L B Uw Rw Fw Dw Lw Bw'), pyram: split('U L R B'), skewb: split('R r B b F L l f') };
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const scrambled = (event: Other) =>
  afterMoves(event, START[event], Array.from({ length: event === '444' ? 45 : 14 }, () => pick(FACES[event]) + pick(event === 'pyram' || event === 'skewb' ? ['', "'"] : ['', "'", '2'])));
const setsOf = (event: Other) => LEVELS[event].at(-1)!.sets;
const planFor = (event: Other, cube: Stickers, more: Partial<Question> = {}) => answer({ event, cube, colours: [3], sets: setsOf(event), unknown: [], ...more }).plans[0] as Plan | undefined;
const holdOf = (event: Other, { hold }: Plan) => (event === 'pyram' ? PYRAMINX_HOLDS[hold].turns : split(HOLDS[hold].name));
const movesOf = (event: Other, plan: Plan) => [...holdOf(event, plan), ...plan.steps.flatMap(({ moves }) => moves)];
const goOver = (event: Other, cube: Stickers, moves: readonly string[]) => reviewStages({ event, cube, solve: { moves }, sets: setsOf(event), unknown: [] });

test.each([['222', 12], ['pyram', 16], ['skewb', 16]] as const)('finds nothing much wrong with the coach on %s', (event, times) => {
  let sum = 0;
  for (let i = 0; i < times; i++) {
    const cube = scrambled(event);
    const plan = planFor(event, cube);
    if (!plan) continue;
    const own = goOver(event, cube, movesOf(event, plan));
    expect(own.isSolved).toBe(true);
    expect(own.taken).toBeUndefined();
    expect(own.bottom).toBe(3);
    expect(own.steps.length).toBeGreaterThan(0);
    expect(own.turns).toBe(plan.turns);
    // Every move belongs to one step, in order.
    expect(own.steps.at(-1)!.to).toBe(own.moves.length);
    own.steps.slice(1).forEach(({ from }, k) => expect(from).toBe(own.steps[k].to));
    for (const step of own.steps) {
      expect(titleOfStep(step, own.bottom)).toBeTruthy();
      expect(notesOf(step, own).join(' ')).not.toMatch(/undefined|NaN/);
    }
    sum += own.accuracy / times;
  }
  expect(sum).toBeGreaterThan(80);
});

test('goes over the edge at the back and the last three as steps of their own', () => {
  let found = 0;
  for (let i = 0; i < 30 && found < 5; i++) {
    const cube = scrambled('pyram');
    const plan = planFor('pyram', cube, { sets: [...LEVELS.pyram[1].sets] });
    const at = plan?.steps.findIndex(({ facts }) => facts.slot === 'back') ?? -1;
    if (!plan || at < 0 || plan.steps[at + 1]?.set !== 'pyraminx-l3e') continue;
    found++;
    const own = reviewStages({ event: 'pyram', cube, solve: { moves: movesOf('pyram', plan) }, sets: [...LEVELS.pyram[1].sets], unknown: [] });
    const titles = own.steps.map((step) => titleOfStep(step, own.bottom));
    const last = titles.indexOf('Last three edges');
    expect(titles.join()).not.toContain('Last four edges');
    expect(titles[last - 1]).toMatch(/^\w+ and \w+ edge$/);
    expect(own.accuracy).toBeGreaterThan(70);
  }
  expect(found).toBeGreaterThan(0);
});

test.each(['222', 'pyram'] as const)('finds a detour on %s, and offers a way that gets to the same place', (event) => {
  for (let i = 0; i < 8; i++) {
    const cube = scrambled(event);
    const plan = planFor(event, cube);
    if (!plan || plan.steps.filter(({ part }) => part >= 0).length < 2) continue;
    const last = plan.steps.at(-1)!;
    // A long way round before the last algorithm, that leads back to the same place.
    const detour = event === 'pyram' ? split("R L R' L' R L R' L' R L R' L' R' L R L' R' L R L' R' L R L'") : split("R U R' U' F' U F U2 U2 F' U' F U R U' R'");
    const moves = [...holdOf(event, plan), ...plan.steps.slice(0, -1).flatMap((step) => step.moves), ...detour, ...last.moves];
    const own = goOver(event, cube, moves);
    if (!own.isSolved) continue;
    const worst = worstOf(own);
    expect(worst, moves.join(' ')).toBeDefined();
    expect(own.accuracy).toBeLessThan(80);
    expect(own.waste.length).toBeGreaterThan(0);
    expect(summaryOf(own).join(' ')).toMatch(/Work on .* first/);
    own.steps.forEach(({ from, best }, place) => {
      if (!best) return;
      const before = own.moves.slice(0, from);
      const other = goOver(event, cube, [...before, ...best.moves]);
      expect(other.steps[place].grade, best.moves.join(' ')).not.toBeNull();
      const walk = walkOf(event, [best], afterMoves(event, cube, before));
      expect(walk.moves).toEqual(best.moves);
      expect([...walk.cubes.at(-1)!]).toEqual([...afterMoves(event, cube, [...before, ...best.moves])]);
    });
  }
});

test.each(['222', '444', 'pyram'] as const)('finds how a %s was held when nobody wrote it down', (event) => {
  for (let i = 0; i < 3; i++) {
    const cube = scrambled(event);
    const plan = planFor(event, cube);
    if (!plan || holdOf(event, plan).length === 0) continue;
    const written = plan.steps.flatMap(({ moves }) => moves);
    const taken = takenFor(event, cube, written);
    expect(taken).not.toBeNull();
    expect(isSolvedAs(event, afterMoves(event, cube, [...taken!, ...written]))).toBe(true);
    if (taken!.length > 0) expect(takenAs(taken!, cube, event)).toMatch(event === 'pyram' ? /Pyraminx held with \w+ underneath and \w+ in front/ : /cube held with \w+ on top and \w+ in front/);
  }
}, 30_000);

test('has something to say when there are no steps', () => {
  const nothing = goOver('pyram', afterMoves('pyram', PYRAMINX, split("R U L' B R' U L B'")), ['U']);
  expect(whyNoSteps(nothing, 'pyram')).toMatch(/no V in it yet/);
  expect(whyNoSteps(goOver('222', afterMoves('222', SOLVED, split("R U2 F R' U F2 R U'")), ['x']), '222')).toBe('There are no turns in it.');
});

test('turns of one layer that could have been one, on every puzzle', () => {
  const idle = (event: Other, alg: string) => {
    const moves = split(alg);
    const states = moves.reduce((all, move) => [...all, afterMoves(event, all.at(-1)!, [move])], [afterMoves(event, START[event], event === 'pyram' ? ['R', 'U', 'B'] : ['F', 'R', 'U'])]);
    return wasteOf(moves, states.map((real) => ({ real })), [], event === 'pyram' ? 3 : 4).map(({ from, to, instead }) => `${moves.slice(from, to).join(' ')} > ${instead.join(' ')}`);
  };
  // Another layer beside it is another turn.
  expect(idle('444', 'R Rw U')).toEqual([]);
  expect(idle('444', 'Rw 3Rw2 Rw U')).toEqual(['Rw 3Rw2 Rw > Rw2 3Rw2']);
  expect(idle('pyram', "R R U'")).toEqual(["R R > R'"]);
  expect(idle('pyram', "R r U'")).toEqual([]);
  expect(idle('pyram', "L R R' U")).toEqual(["R R' > "]);
  expect(split("y R U'").filter(isRotation)).toEqual(['y']);
});
