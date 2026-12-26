import { expect, test } from 'vitest';
import { applyAlg, HOLDS, SOLVED } from '../core/cube3';
import { applyAlg4, asCube3, onCube4, SOLVED4, SPOTS4 } from '../core/cube4';
import { answer } from './coach';
import { countTurns, isRotation } from './cube';
import { fourCourse } from './course';
import { caseId, casesOf } from './lists';
import { pictureOf } from './pictures';
import type { Plan, Question } from './plan';
import { LEVELS } from './sets';
import { caseNameOf, describe, holdOf, reasonOf, spell, titleOf } from './words';
import { paritiesOf } from './whole4';

const FULL = [...LEVELS['444'][2].sets];
const PARITY = [...LEVELS['444'][3].sets];
const TURNS = [...'URFDLB'].flatMap((face) => ['', "'", '2'].flatMap((way) => [face + way, `${face}w${way}`]));
const scramble = () => Array.from({ length: 45 }, () => TURNS[Math.floor(Math.random() * TURNS.length)]).join(' ');
const ask = (cube: Uint8Array, change: Partial<Question> = {}): Plan[] =>
  answer({ event: '444', cube, colours: [0], sets: FULL, unknown: [], ...change }).plans;
const isWhole = (cube: Uint8Array) => cube.every((colour, i) => colour === cube[i - (i % 16)]);

test('solves every scramble, with whatever somebody knows', () => {
  for (let i = 0; i < 16; i++) {
    const cube = applyAlg4(SOLVED4, scramble());
    const colours = i % 3 ? [i % 6] : [0, 1, 2, 3, 4, 5];
    const { sets } = LEVELS['444'][i % 4];
    const plans = ask(cube, { colours, sets });
    expect(plans[0].style).toBe('easy');
    for (const plan of plans) {
      const course = fourCourse(plan, cube);
      const end = course.cubes.at(-1)!;
      expect(isWhole(end)).toBe(true);
      expect(end[3 * 16]).toBe(plan.bottom);
      expect(colours).toContain(plan.bottom);
      const moves = plan.steps.flatMap((step) => step.moves);
      expect(plan.turns).toBe(countTurns(moves));
      expect(plan.turns).toBeLessThan(210);
      expect(plan.rotations).toBe(moves.filter(isRotation).length);
      for (const { set } of plan.steps) if (set) expect([...sets, ...plan.fresh]).toContain(set);
    }
  }
}, 60_000);

/** How many edges are whole. */
const joined = (cube: Uint8Array) =>
  new Set(SPOTS4.flatMap(({ at }, i) => {
    const same = SPOTS4.flatMap((other, k) => (Math.floor(k / 16) === Math.floor(i / 16) && other.at.every((n, axis) => n === (Math.abs(n) === 1 ? -at[axis] : at[axis])) ? [k] : []));
    const back = (sticker: number) => cube[SPOTS4.findIndex((other, k) => k !== sticker && other.at.every((n, axis) => n === SPOTS4[sticker].at[axis]))];
    const isEdge = at.filter((n) => Math.abs(n) === 1).length === 1;
    return isEdge && same.length === 1 && cube[i] === cube[same[0]] && back(i) === back(same[0]) ? [[cube[i], back(i)].sort().join()] : [];
  })).size;

test('pairs the edges a few at a time, each with one slice and back', () => {
  for (const method of ['yau', 'redux'] as const) {
    for (let i = 0; i < 3; i++) {
      const cube = applyAlg4(SOLVED4, scramble());
      const [plan] = ask(cube, { method });
      const course = fourCourse(plan, cube);
      const at = plan.steps.flatMap(({ facts }, step) => (facts.round ? [step] : []));
      expect(at.length).toBeGreaterThan(0);
      for (const step of at) {
        const { moves, facts, pieces } = plan.steps[step];
        const slices = moves.filter((move) => /^[UD]w/.test(move));
        if (facts.round !== 'flip') expect(slices).toHaveLength(2);
        const begin = course.steps.length - plan.steps.length + step;
        const [from, to] = [begin, begin + 1].map((place) => joined(course.cubes[course.starts[place]]));
        expect(to - from).toBe(pieces!.length);
        // The captions tell of every edge once.
        const told = facts.acts!.flatMap(({ kind, colours }) => (kind === 'line' ? [] : colours)).map((pair) => [...pair].sort().join());
        expect(new Set(told).size).toBe(told.length);
      }
      const centres = plan.steps.findLastIndex(({ id }) => id === 'centre');
      const first = plan.steps.findIndex(({ id }) => id !== 'centre');
      if (method === 'redux') expect(centres).toBeLessThan(first);
    }
  }
});

test('puts edges in from the front, turning the cube for it', () => {
  let [front, others] = [0, 0];
  for (const method of ['yau', 'redux', 'yau'] as const) {
    for (let i = 0; i < 4; i++) {
      const [plan] = ask(applyAlg4(SOLVED4, scramble()), { method });
      const rounds = plan.steps.filter(({ facts }) => facts.round);
      // With eight edges left it begins with three. One of the eight that is done already may be one of them.
      const left = rounds.reduce((sum, { pieces }) => sum + pieces!.length, 0);
      if (method === 'yau' && left >= 7) expect(rounds[0].pieces!.length).toBeGreaterThanOrEqual(left - 5);
      const text = rounds.map(({ moves }) => moves.join(' ')).join(' | ');
      front += text.match(/\bR [UD]['2]? R'|\bL' [UD]['2]? L(?!')/g)?.length ?? 0;
      others += (text.match(/\bR' U['2]? R(?!')|\bL U['2]? L'|\bF'? U['2]? F|\bB/g) ?? []).length;
      const centres = plan.steps.filter(({ part }) => part === 4).flatMap(({ moves }) => moves);
      expect(centres.filter((move) => /^[FB]w/.test(move)).length).toBeLessThan(3);
    }
  }
  expect(others).toBeLessThan(front / 3);
}, 60_000);

test('holds the cross underneath when its last edge goes in', () => {
  for (let i = 0; i < 6; i++) {
    const cube = applyAlg4(SOLVED4, scramble());
    const [plan] = ask(cube);
    const last = plan.steps.findLastIndex(({ id }) => id === 'cross-edge');
    const course = fourCourse(plan, cube);
    const end = course.cubes[course.starts[course.steps.length - plan.steps.length + last + 1]];
    if (plan.steps.slice(last + 1).some(({ moves }) => moves[0]?.startsWith('z'))) continue;
    expect([53, 54, 57, 58].map((place) => end[place])).toEqual([0, 0, 0, 0]);
  }
});

test('pairs two at a time when the centres come first, and three only to begin or to end with', () => {
  for (let i = 0; i < 8; i++) {
    const [plan] = ask(applyAlg4(SOLVED4, scramble()), { method: 'redux', inRounds: i % 2 === 0 });
    const edges = plan.steps.filter(({ id }) => id === 'edges');
    expect(edges.every(({ facts }) => facts.round)).toBe(true);
    const sizes = edges.map(({ pieces }) => pieces!.length);
    expect(sizes.join('-')).not.toBe('3-2-3');
    // Where two at a time does not come out, four times three does.
    if (sizes.join('-') !== '3-3-3-3') expect(sizes.filter((n) => n === 2).length, sizes.join('-')).toBeGreaterThanOrEqual(2);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(3);
  }
}, 60_000);

test('pairs them any way that is easy when somebody does not want rounds', () => {
  for (let i = 0; i < 2; i++) {
    const cube = applyAlg4(SOLVED4, scramble());
    const [plan] = ask(cube, { inRounds: false });
    expect(plan.steps.some(({ facts }) => facts.round)).toBe(false);
    expect(isWhole(fourCourse(plan, cube).cubes.at(-1)!)).toBe(true);
  }
});

test('says what is done in a step, and it is', () => {
  for (let i = 0; i < 8; i++) {
    const cube = applyAlg4(SOLVED4, scramble());
    const [plan] = ask(cube);
    const course = fourCourse(plan, cube);
    course.steps.forEach((step, at) => {
      const now = course.cubes[course.starts[at + 1]];
      const centres = [0, 1, 2, 3, 4, 5].map((face) => new Set([5, 6, 9, 10].map((place) => now[face * 16 + place])));
      if (step.id === 'centre') {
        for (const [colour] of step.pieces!) expect(centres.some((own) => own.size === 1 && own.has(colour))).toBe(true);
      }
      if (step.id === 'edges') {
        expect(step.pieces!.length > 0 || step.facts.isLast).toBe(true);
        expect(centres.every((own) => own.size === 1)).toBe(!step.facts.isTurned);
        if (step.facts.isLast) expect(asCube3(now)).not.toBeNull();
      }
      for (const text of [titleOf(step, plan), reasonOf(step, plan), spell(step.moves, '444'), ...step.moves.map((move) => describe(move, '444'))]) {
        expect(text).toMatch(/^\S(.*\S)?$/);
        expect(text).not.toMatch(/undefined|null/);
      }
    });
    // How it is held can only be told once the centres are there, and from then on all the way.
    const known = course.cubes.map((_, done) => course.heldAt(done) !== null);
    expect(known[0]).toBe(false);
    expect(known.lastIndexOf(false)).toBe(known.indexOf(true) - 1);
    expect(known.indexOf(true)).toBeLessThanOrEqual(course.starts[course.steps.findIndex(({ id }) => id === 'edges')]);
    const end = course.cubes.at(-1)!;
    expect(course.heldAt(course.moves.length)!.join()).toBe(Array.from({ length: 54 }, (_, place) => end[Math.floor(place / 9) * 16 + 5]).join());
    expect(holdOf(course.heldAt(course.moves.length)!)).toMatch(/^White underneath, (red|green|orange|blue) in front$/);
  }
});

test('knows both parities', () => {
  const three = (alg: string) => paritiesOf(asCube3(applyAlg4(SOLVED4, alg))!);
  const [flip] = casesOf('4x4-oll-parity')[0].algs;
  const swap = casesOf('4x4-pll-parity')[0].algs[0];
  expect(three(flip).flipped).toBe(true);
  expect(three(swap)).toEqual({ flipped: false, swapped: true });
  for (let i = 0; i < 20; i++) {
    const alg = Array.from({ length: 20 }, () => TURNS.filter((turn) => !turn.includes('w'))[Math.floor(Math.random() * 18)]).join(' ');
    expect(paritiesOf(applyAlg(SOLVED, `${alg} x y'`))).toEqual({ flipped: false, swapped: false });
    expect(three(`${alg} ${swap} ${alg}`).swapped).toBe(true);
    expect(three(`${alg} ${flip} z`).flipped).toBe(true);
  }
});

test('does PLL and parity at once for somebody who knows how, and else shows it as the next level', () => {
  const swap = casesOf('4x4-pll-parity').find(({ name }) => name.startsWith('Pa'))!;
  const id = caseId('4x4-pll-parity', swap.name);
  // Solved but for one case, seen from the cube held the other way up.
  const undo = swap.algs[0].split(' ').reverse().map((move) => (move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : `${move}'`)).join(' ');
  const cube = applyAlg4(SOLVED4, `x2 ${undo}`);
  const sets = (plan?: Plan) => plan?.steps.map(({ caseId, name }) => caseId ?? name).join();
  const [own] = ask(cube, { sets: PARITY });
  expect(sets(own)).toContain(id);
  expect(caseNameOf(own.steps.at(-1)!)).toBe('Pa');
  const [easy, next] = ask(cube);
  expect(sets(easy)).toContain('PLL parity');
  expect(sets(next)).toContain(id);
  expect(next.fresh).toContain('4x4-pll-parity');
  expect(sets(ask(cube, { sets: PARITY, unknown: [id] })[0])).not.toContain(id);
});

test('begins 3-2-3 with the slice, and lines all three up in the middle', () => {
  // The places of an edge in the middle layers, upper and lower half: front left, front right, and so on round.
  const MIDDLE = [[2, 0, 4, 3], [2, 3, 1, 0], [5, 0, 1, 3], [5, 3, 4, 0]];
  const inTheMiddle = (cube: Uint8Array) => MIDDLE.flatMap(([f, k, g, h], slot) => (cube[f * 16 + 4 + k] === cube[f * 16 + 8 + k] && cube[g * 16 + 4 + h] === cube[g * 16 + 8 + h] ? [slot] : []));
  for (const firstSlice of ['Uw', "Uw'", 'any'] as const) {
    let [rounds, begun] = [0, 0];
    for (let i = 0; i < 6; i++) {
      const cube = applyAlg4(SOLVED4, scramble());
      const [plan] = ask(cube, { firstSlice });
      const at = plan.steps.findIndex(({ facts }) => facts.round);
      const step = plan.steps[at];
      const left = plan.steps.reduce((sum, { facts, pieces }) => sum + (facts.round ? pieces!.length : 0), 0);
      // Two edges crosswise are turned over in one swap. Anything longer is lining up, also when it adds only two.
      if (step.facts.round === 'flip') expect(step.facts.acts!.filter(({ kind }) => kind === 'line').length, step.moves.join(' ')).toBeLessThan(2);
      if (left < 7 || step.facts.round !== 'line') continue;
      rounds++;
      const slice = step.moves.find((move) => /^Uw/.test(move))!;
      if (firstSlice !== 'any') expect(slice).toBe(firstSlice);
      if (/^(Uw|[yz]'?2? Uw)/.test(step.moves.join(' '))) begun++;
      const course = fourCourse(plan, cube);
      const begin = course.steps.length - plan.steps.length + at;
      const then = course.cubes[course.starts[begin + 1]];
      expect(inTheMiddle(then).length).toBeGreaterThanOrEqual(3);
      // An open slot is in front for the next round, and the cube only ever goes round one way until then.
      if (inTheMiddle(then).length === 3) expect(inTheMiddle(then), step.moves.join(' ')).not.toEqual(expect.arrayContaining([0, 1]));
      const since = step.moves.slice(step.moves.indexOf(slice) + 1);
      expect(since.filter((move) => /^(3?Dw|3Uw|[xyz])/.test(move) && move !== 'y2' && move !== (slice === 'Uw' ? 'y' : "y'")), step.moves.join(' ')).toEqual([]);
      expect(reasonOf(step, plan)).toContain(slice === 'Uw' ? 'on the left, and put its other half in at the lower right' : 'on the right, and put its other half in at the lower left');
    }
    expect(begun).toBeGreaterThanOrEqual(rounds / 3);
  }
}, 60_000);

test('makes the last four centres one after the other round the cube, in the order somebody likes', () => {
  const round = { BOGR: [5, 4, 2, 1], BRGO: [5, 1, 2, 4] };
  let odd = 0;
  for (const method of ['yau', 'redux'] as const) {
    for (const centreOrder of ['BOGR', 'BRGO', 'any'] as const) {
      for (let i = 0; i < 3; i++) {
        const [plan] = ask(applyAlg4(SOLVED4, scramble()), { method, centreOrder, colours: [i === 0 ? 3 : 0] });
        const made = plan.steps.filter(({ name }) => name === 'Centres').map(({ pieces }) => pieces!.map(([colour]) => colour));
        expect(made.length).toBeLessThanOrEqual(3);
        // The last two come together, and one that is whole already needs no step. Once in a thousand it is not to be had.
        if (made.at(-1)!.length !== 2 || made.slice(0, -1).some((step) => step.length !== 1)) odd++;
        if (made.length < 3) continue;
        const [[one], [next]] = made;
        expect(one % 3).not.toBe(next % 3);
        if (centreOrder !== 'any') expect(next).toBe(round[centreOrder][(round[centreOrder].indexOf(one) + 1) % 4]);
      }
    }
  }
  expect(odd).toBeLessThan(2);
}, 60_000);

test('swaps the last edges in from the side, and never with the front alone', () => {
  const orange = "U2 B D F' L B U' D2 F U2 D2 F' R2 F R2 B' U2 R B2 Fw2 Uw2 F' R' Fw2 L' U2 Rw2 R2 B Uw2 B Uw F B2 R2 L2 Fw' D2 Rw' U2 L2 Uw2 L Fw'";
  const cubes = [orange, ...Array.from({ length: 7 }, scramble)].map((moves) => applyAlg4(SOLVED4, moves));
  let odd = 0;
  for (const cube of cubes) {
    const [plan] = ask(cube);
    const later = plan.steps.filter(({ facts }) => facts.round).slice(1).map(({ moves }) => moves.join(' '));
    odd += later.filter((moves) => /(^| )(F U['2]? F'|F' U['2]? F)( |$)/.test(moves)).length;
  }
  expect(odd).toBeLessThan(2);
}, 60_000);

test('does OLL and parity at once where there is a case for it', () => {
  const own = casesOf('4x4-oll-parity').find(({ name }) => name === 'Sune (FR)')!;
  const id = caseId('4x4-oll-parity', own.name);
  const undo = own.algs[0].split(' ').reverse().map((move) => (move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : `${move}'`)).join(' ');
  const cube = applyAlg4(SOLVED4, `x2 ${undo}`);
  const ids = (plan: Plan) => plan.steps.map((step) => step.caseId ?? step.name);
  const [known] = ask(cube, { sets: PARITY });
  expect(ids(known)).toContain(id);
  expect(isWhole(fourCourse(known, cube).cubes.at(-1)!)).toBe(true);
  const [easy, next] = ask(cube);
  expect(ids(easy)).toContain('OLL parity');
  expect(ids(next)).toContain(id);
  expect(next.fresh).toContain('4x4-oll-parity');
  expect(ids(ask(cube, { sets: PARITY, unknown: [id] })[0])).not.toContain(id);
});

test('has nothing to say about a solved cube, held any way', () => {
  for (const { name } of HOLDS) expect(ask(applyAlg4(SOLVED4, name))).toEqual([]);
  expect(() => ask(SOLVED4.map((colour, i) => (i === 0 ? 1 : colour)))).toThrow('4x4');
});

test('writes and says turns of several layers', () => {
  expect(['R', "r'", 'u2', 'M', 'y'].map(onCube4)).toEqual(['R', "3Rw'", '3Uw2', 'M', 'y']);
  expect(describe("Rw'", '444')).toBe('Two layers on the right down');
  expect(describe('3Rw', '444')).toBe('Three layers on the right up');
  expect(describe('3Uw2', '444')).toBe('Three layers on top, half a turn');
  expect(describe('2R2', '444')).toBe('Only the layer beside the right side, half a turn');
  expect(describe("2L'", '444')).toBe('Only the layer beside the left side up');
  expect(describe('M2', '444')).toBe('Both middle layers, half a turn');
  expect(spell(['Uw', "3Rw'", '2R2', "F'"], '444')).toBe('wide U, triple wide R prime, inner R 2, F prime');
});

test('draws every case, with yellow on top', () => {
  const drawn = casesOf('4x4-pll-parity').map(({ algs }) => pictureOf('4x4-pll-parity', algs[0]));
  for (const paths of drawn) {
    const cells = (face: string) => paths.find(([own]) => own === face)?.[1].match(/M/g)?.length ?? 0;
    expect(cells('D')).toBe(16);
    for (const side of 'RFLB') expect(cells(side)).toBe(4);
    expect(paths.at(-1)).toEqual(['', expect.stringMatching(/^M.*L/), 'arrows']);
  }
  expect(new Set(drawn.map((paths) => JSON.stringify(paths))).size).toBe(drawn.length);
});

test('draws OLL with parity by what is yellow, and no two alike', () => {
  const drawn = casesOf('4x4-oll-parity').map(({ algs }) => pictureOf('4x4-oll-parity', algs[0]));
  for (const paths of drawn) expect(paths.map(([face]) => face).sort()).toEqual(['', 'D']);
  expect(new Set(drawn.map((paths) => JSON.stringify(paths))).size).toBe(drawn.length);
});
