import { expect, test } from 'vitest';
import { applyPyraminx, PYRAMINX, PYRAMINX_HOLDS } from '../core/pyraminx';
import { scramblePyraminx } from '../core/smallPuzzles';
import { answer } from './coach';
import { countTurns, isRotation } from './cube';
import { caseId, casesOf } from './lists';
import { pictureOf } from './pictures';
import type { Question } from './plan';
import { pyraminxEffort } from './pyraminx';
import { LEVELS } from './sets';

const SIDES = [3, 5, 1, 2];
const LAYER = [...LEVELS.pyram[0].sets];
const L4E = [...LEVELS.pyram[1].sets];
const ask = (scramble: string, change: Partial<Question> = {}) =>
  answer({ event: 'pyram', cube: applyPyraminx(PYRAMINX, scramble), colours: SIDES, sets: LAYER, unknown: [], ...change }).plans;
const isSolved = (stickers: Uint8Array) => [0, 1, 2, 3].every((side) => new Set(stickers.slice(side * 9, side * 9 + 9)).size === 1);

test('solves every scramble, on the sides somebody begins on', () => {
  for (let i = 0; i < 40; i++) {
    const scramble = scramblePyraminx();
    const colours = i % 2 ? SIDES : [SIDES[(i / 2) % 4]];
    const plans = ask(scramble, { colours, sets: i % 3 ? LAYER : L4E });
    expect(plans[0].style).toBe('easy');
    for (const plan of plans) {
      const moves = plan.steps.flatMap((step) => step.moves);
      const held = applyPyraminx(applyPyraminx(PYRAMINX, scramble), PYRAMINX_HOLDS[plan.hold].turns.join(' '));
      const end = applyPyraminx(held, moves.join(' '));
      expect(isSolved(end)).toBe(true);
      expect(end[0]).toBe(plan.bottom);
      expect(colours).toContain(plan.bottom);
      const [start, edge] = ['v', 'edge'].map((id) => plan.steps.find((step) => step.id === id));
      if (start && edge) expect(edge.moves[0][0]).not.toBe(start.moves.at(-1)![0]);
      expect(plan.turns).toBe(countTurns(moves));
      expect(plan.turns).toBeLessThan(26);
      expect(plan.rotations).toBe(moves.filter(isRotation).length);
    }
    const uses = (style: string) => plans.find((plan) => plan.style === style)?.steps.some(({ set }) => set === 'pyraminx-l4e');
    if (i % 3) expect(uses('easy')).toBe(false);
    expect(uses('next') ?? true).toBe(true);
  }
});

test('after a V, the last four edges are always a known case or already right', () => {
  let four = 0;
  for (let i = 0; i < 30; i++) four += Number(ask(scramblePyraminx(), { sets: L4E })[0].steps.some(({ id }) => id === 'll'));
  // It is so for four in five.
  expect(four).toBeGreaterThan(14);
});

test('says how many turns the start needs at least', () => {
  for (let i = 0; i < 15; i++) {
    for (const { steps } of ask(scramblePyraminx())) {
      const start = steps.find(({ id }) => id === 'v');
      if (start) expect(start.facts.shortest).toBeLessThanOrEqual(start.moves.length);
      if (start) expect(start.facts.edges).toHaveLength(start.name === 'V' ? 2 : 3);
    }
  }
});

test('leaves out cases somebody does not know', () => {
  const unknown = casesOf('pyraminx-last-layer').slice(0, 3).map(({ name }) => caseId('pyraminx-last-layer', name));
  for (let i = 0; i < 15; i++) {
    for (const plan of ask(scramblePyraminx(), { unknown })) expect(plan.steps.some((step) => unknown.includes(step.caseId ?? ''))).toBe(false);
  }
  // With none at all there is still an answer.
  const all = casesOf('pyraminx-last-layer').map(({ name }) => caseId('pyraminx-last-layer', name));
  for (let i = 0; i < 5; i++) expect(ask(scramblePyraminx(), { unknown: all }).length).toBeGreaterThan(0);
});

test('knows a solved one, only tips, and a wrong one', () => {
  expect(ask('')).toEqual([]);
  expect(ask("u l'")[0].steps.map(({ id }) => id)).toEqual(['tips']);
  expect(ask("u l'")[0].turns).toBe(2);
  const broken = PYRAMINX.slice();
  [broken[3], broken[30]] = [broken[30], broken[3]];
  broken[4] = broken[5] = 0;
  expect(() => answer({ event: 'pyram', cube: broken, colours: SIDES, sets: LAYER, unknown: [] })).toThrow('Pyraminx');
});

test('turning the back or taking hold again costs more', () => {
  expect(pyraminxEffort(['R', 'U', "R'"])).toBeLessThan(pyraminxEffort(['R', 'B', "R'"]));
  expect(pyraminxEffort(['R', 'L', 'R'])).toBeGreaterThan(pyraminxEffort(['R', "L'", "R'"]));
});

test('draws every case, and no two alike', () => {
  for (const list of ['pyraminx-last-layer', 'pyraminx-l4e'] as const) {
    const drawn = casesOf(list).map(({ algs }) => JSON.stringify(pictureOf(list, algs[0]).toSorted()));
    expect(new Set(drawn).size).toBe(drawn.length);
  }
});
