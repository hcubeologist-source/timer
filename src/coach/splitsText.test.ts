import { expect, test } from 'vitest';
import { applyAlg, HOLDS, SOLVED } from '../core/cube3';
import { QUICK } from '../core/quickSolvers';
import { answer } from './coach';
import { split } from './cube';
import type { Plan, PlanStep, Question } from './plan';
import { afterMoves, holdsOf, isSolvedAs } from './positions';
import { review } from './review';
import { reviewStages } from './reviewStages';
import { LEVELS, type CoachEvent } from './sets';
import { splitsOfPlan, splitsOfReview, writeSplits } from './splitsText';
import { SCRAMBLED } from './tutor';
import { kindOf, readMoves } from './typed';

const FACES = split('U R F D L B Uw Rw Fw Dw Lw Bw');
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const SCRAMBLES: Record<CoachEvent, () => string> = {
  '333': () => QUICK['333'](),
  '333oh': () => QUICK['333'](),
  '222': () => Array.from({ length: 12 }, () => pick(['U', 'R', 'F']) + pick(['', "'", '2'])).join(' '),
  '444': () => Array.from({ length: 45 }, () => pick(FACES) + pick(['', "'", '2'])).join(' '),
  pyram: () => [...Array.from({ length: 12 }, () => pick([...'ULRB']) + pick(['', "'"])), 'l', "b'"].join(' '),
  skewb: () => QUICK.skewb(),
};
const setsFor = (event: CoachEvent) => LEVELS[event].at(-1)!.sets;
const planFor = (event: CoachEvent, scramble: string, more: Partial<Question> = {}): Plan =>
  answer({ event, cube: SCRAMBLED[event](scramble), colours: [3], sets: setsFor(event), unknown: [], ...more }).plans[0];
const stepsOf = (event: CoachEvent, plan: Plan): PlanStep[] =>
  [{ id: 'hold', part: -1, name: '', facts: {}, moves: event === 'pyram' ? [...holdsOf(event)[plan.hold]] : split(HOLDS[plan.hold].name) }, ...plan.steps];
/** What anybody who gets the text does with it: scrambles, and turns the rest. */
const solves = (event: CoachEvent, text: string) => {
  const [scramble, empty, ...lines] = text.split('\n');
  expect(empty).toBe('');
  return isSolvedAs(event, afterMoves(event, SCRAMBLED[event](scramble), readMoves(lines.join('\n'), kindOf(event)!)));
};
const notesIn = (text: string) => text.split('\n').slice(2).map((line) => line.split(' // ')[1]);

test.each(['333', '222', '444', 'pyram', 'skewb'] as const)('a solution to %s that is copied solves the scramble', (event) => {
  for (let i = 0; i < (event === '444' ? 2 : 6); i++) {
    const scramble = SCRAMBLES[event]();
    const cube = SCRAMBLED[event](scramble);
    const plan = planFor(event, scramble, { method: i % 2 === 0 ? 'yau' : 'redux' });
    const steps = stepsOf(event, plan);
    const text = writeSplits(event, scramble, cube, splitsOfPlan(steps, plan));
    expect(text.startsWith(`${scramble}\n\n`)).toBe(true);
    expect(solves(event, text)).toBe(true);
    expect(notesIn(text).every((note) => note && !/undefined|null/.test(note))).toBe(true);

    // The same solve, done by somebody.
    const question = { event, cube, solve: { moves: steps.flatMap(({ moves }) => moves) }, sets: setsFor(event), unknown: [] };
    const own = event === '333' ? review(question) : reviewStages(question);
    const written = writeSplits(event, scramble, cube, splitsOfReview(event, own, cube));
    expect(solves(event, written)).toBe(true);
    expect(notesIn(written).every((note) => note && !/undefined|null/.test(note))).toBe(true);
    if (event === '333') expect(notesIn(written).filter((note) => note.includes('pair')).at(-1)).toMatch(/4th pairs?(, (WV|SV|VLS|ZBLS))?$/);
  }
}, 60_000);

test('splits a 4x4 solve into the lines cubers write', () => {
  const scramble = "F' U' R' B' U2 L2 F2 D2 F U2 R2 B' R' F D2 B' D2 R2 D' Uw2 Rw2 R Fw2 D F2 L' Uw2 U' Rw2 L Uw2 Fw D2 F U2 Fw' D Uw R2 F' Uw2 Rw L";
  const solve = `x' // inspection
D2 F D' U2 r U' r2 // white/WR
r' U r 3u' U l' U2 l // yellow
z x2 R' U' r2 3r2 F // WB
x' F' r 3r' U // WG
L' U' 3r r' U' U' 3r U' 3r r' U' U' 3r r U r // red
U' r r U2 r2 // blue
U r U' r' // green/orange
x' y' x' R U' R' d' R U' R' u D' l l' L D2 // WO
u U' L' U L R U' R' y 3d' U' L' U L y u2 u2 U' F U' F' u' // BO/YO/GR
U L' U L u U' L' U L u' // BR/GO
3d R U' R' u R U' R' u' // YB/YG/YR
R U' R' U' R U R' // 1st pair
L U2 L' U' L U L' // 2nd pair
R' U2 R U R' U' R // 3rd pair
L' U2 L U' L' U' L // 4th pair
U2 3r' U 3r2 U' 3r2 U' 3r2 U 3r' // OLL
U U' r2 F2 U2 r2 R2 U2 F2 r2 // PLL parity
R U R' F' R U2 R' U2 R' F R U R U2 R' // PLL`;
  const cube = SCRAMBLED['444'](scramble);
  const own = reviewStages({ event: '444', cube, solve: { moves: readMoves(solve, 4) }, sets: setsFor('444'), unknown: [] });
  const text = writeSplits('444', scramble, cube, splitsOfReview('444', own, cube));
  const inOrder = (line: string) => line.replace(/ \/\/ (.*)$/, (_, note: string) => ` // ${note.split('/').sort().join('/')}`);
  expect(text.split('\n').slice(2).map(inOrder)).toEqual(solve.split('\n').map(inOrder));
}, 60_000);

test('says how the cube is taken in one line, whatever the scramble leaves it like', () => {
  const [scramble, plain] = ["R U F' Rw Uw2", "R U F' Rw Uw2 x"];
  const cube = applyAlg(SOLVED, plain);
  const moves = ["x'", "x'", 'y', 'y', 'R', 'U'];
  expect(writeSplits('333', scramble, cube, [{ moves, note: 'white cross' }])).toBe(`${scramble}\n\nx' y2 // inspection\nR U // white cross`);
  // Nothing says how a cube got to where this one is.
  expect(writeSplits('333', 'R U', cube, [{ moves: ['F'], note: 'AUF' }])).toBe('F // AUF');
});

test('tells what is not finished', () => {
  const scramble = SCRAMBLES['444']();
  const plan = planFor('444', scramble);
  const cube = SCRAMBLED['444'](scramble);
  const edges = plan.steps.findLastIndex(({ id }) => id === 'edges');
  const moves = [...split(HOLDS[plan.hold].name), ...plan.steps.slice(0, edges).flatMap((step) => step.moves), 'R', 'U'];
  const own = reviewStages({ event: '444', cube, solve: { moves }, sets: setsFor('444'), unknown: [] });
  const text = writeSplits('444', scramble, cube, splitsOfReview('444', own, cube));
  expect(text.split('\n').at(-1)).toBe('R U // not finished');
}, 60_000);
