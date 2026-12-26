import { applyAlg, HOLDS, opposite, type Stickers } from '../core/cube3';
import { applyAlg4, asCube3, onCube4 } from '../core/cube4';
import { solveCfop } from './cfop';
import { countTurns, fromColours, split } from './cube';
import { holdIndexOf, upright } from './guide';
import { LOOK_SKIP } from './judge';
import { caseId, casesOf } from './lists';
import type { Answer, Facts, Plan, PlanStep, Question } from './plan';
import { beatsOf, reduce, type ReduceStep } from './reduce';
import type { SetId } from './sets';
import { EDGES, paritiesOf } from './whole4';

/*
 * Solves a 4x4: reduce.ts makes a 3x3 of it with the cross done, and the coach for the 3x3 goes on from there.
 * Two things can then be left that a 3x3 never has: one edge the wrong way up, or two edges swapped.
 */

const TOPS = ['', 'U', "U'", 'U2'];
const OLL_PARITY = split(casesOf('4x4-oll-parity')[0].algs[0]);
const PLL_PARITY = split(casesOf('4x4-pll-parity')[0].algs[0]);
/** Doing a list that everybody knows by heart costs little to recognise. */
const LOOK_PARITY = 1.5;
const LOOK_ONE = 3;

/** A cube a 3x3 could be: with one edge of the last layer turned over, or two of them swapped. */
export function mended(cube: Stickers, { flipped, swapped }: { flipped: boolean; swapped: boolean }, top = opposite(cube[31])): Stickers {
  const result = cube.slice();
  const own = EDGES.map((places) => places.toSorted((a, b) => Number(cube[b] === top) - Number(cube[a] === top))).filter(([place]) => cube[place] === top);
  if (flipped) [result[own[0][0]], result[own[0][1]]] = [result[own[0][1]], result[own[0][0]]];
  if (swapped) [result[own[1][1]], result[own[2][1]]] = [result[own[2][1]], result[own[1][1]]];
  return result;
}

/** Lists that put a parity right together with what comes after it. */
const PARITY_SETS = ['4x4-oll-parity', '4x4-pll-parity'] as const satisfies readonly SetId[];

const SETTINGS = { crosses: 1, beam: 60 };
const isTopStep = ({ id }: PlanStep) => id !== 'pair' && id !== 'cross';
const isFlat = (cube: Stickers) => cube.subarray(0, 9).every((colour) => colour === cube[4]);
const isSolved = (cube: Stickers) => cube.every((colour, i) => colour === cube[Math.floor(i / 9) * 9 + 4]);
/** Up to a last turn of the top. */
const lastTurn = (cube: Stickers) => TOPS.find((turn) => isSolved(applyAlg(cube, turn)));

interface Line {
  cube: Stickers;
  steps: PlanStep[];
  beats: number;
}
const add = ({ cube, steps, beats }: Line, step: PlanStep, look = 0): Line => ({
  cube: step.moves.reduce(applyAlg4, cube), steps: [...steps, step], beats: beats + beatsOf(step.moves) + look,
});
const best = (lines: Line[]) => lines.reduce<Line | null>((a, b) => (a && a.beats <= b.beats ? a : b), null);

export function solveFour({ cube, colours, sets, unknown, method = 'yau', inRounds = true, firstSlice, centreOrder }: Question): Answer {
  const known = new Set(unknown);
  if (asCube3(cube) && isSolved(asCube3(cube)!)) return { plans: [] };
  const reduced = reduce(cube, { crosses: colours, method, inRounds, firstSlice, centreOrder });
  if (!reduced) throw new Error('No 4x4 looks like this');

  /** What the coach for the 3x3 would do from here, as moves of a 4x4. */
  const ask = (held: Stickers, own: ReadonlySet<SetId>): PlanStep[] => {
    const three = asCube3(held)!;
    const plan = solveCfop({
      cube: fromColours(upright(mended(three, paritiesOf(three))))!, bottom: three[31], style: 'easy', sets: own, unknown: known, hold: holdIndexOf(three), ...SETTINGS,
    });
    if (!plan) throw new Error('No solution was found for the 3x3 part');
    return plan.steps.filter(({ moves }) => moves.length > 0).map((step) => ({ ...step, moves: step.moves.map(onCube4) }));
  };

  const counts = new Map<string, number>();
  const start = applyAlg4(cube, HOLDS[reduced.hold].name);
  let begun: Line = { cube: start, steps: [], beats: 0 };
  reduced.steps.forEach((step, i) => {
    const facts = { before: counts.get(step.id) ?? 0, isLast: !reduced.steps.slice(i + 1).some(({ id }) => id === step.id), isTurned: step.isTurned, round: step.round, acts: step.acts, method };
    begun = add(begun, stepOf(step, facts));
    counts.set(step.id, facts.before + 1);
  });

  // Centres and edges are looked at above, but not the corners.
  if (!fromColours(upright(asCube3(begun.cube)!))) throw new Error('No 4x4 looks like this');

  const wishes = [new Set(sets)];
  const others = PARITY_SETS.filter((set) => !sets.includes(set));
  if (others.length > 0) wishes.push(new Set([...sets, ...others]));
  const lines = wishes.map((own) => {
    const pairs = ask(begun.cube, own).filter((step) => !isTopStep(step)).reduce((line, step) => add(line, step), begun);
    return lastLayer(pairs, own, ask, known);
  });
  const [easy, next] = lines.map((line) => planOf(line, reduced.hold, reduced.cross, others.filter((other) => line.steps.some(({ set }) => set === other))));
  return { plans: next?.fresh.length > 0 ? [easy, next] : [easy] };
}

/** Every case of a list, with the top turned first in each way. */
const withCases = (line: Line, set: (typeof PARITY_SETS)[number], part: number, name: string, unknown: ReadonlySet<string>): Line[] =>
  casesOf(set).filter((own) => !unknown.has(caseId(set, own.name))).flatMap(({ name: caseName, algs }) =>
    TOPS.map((turn) => add(line, { id: 'parity', part, name, moves: [...split(turn), ...split(algs[0])], facts: {}, set, caseName, caseId: caseId(set, caseName) }, LOOK_ONE)));

function lastLayer(pairs: Line, own: ReadonlySet<SetId>, ask: (cube: Stickers, own: ReadonlySet<SetId>) => PlanStep[], unknown: ReadonlySet<string>): Line {
  const three = asCube3(pairs.cube)!;
  const starts = paritiesOf(three).flipped
    ? TOPS.map((turn) => add(pairs, { id: 'parity', part: 2, name: 'OLL parity', moves: [...split(turn), ...OLL_PARITY], facts: {} }, LOOK_PARITY))
    : [pairs];
  // When the plain algorithm is all it takes, there is nothing to do at once.
  const atOnce = paritiesOf(three).flipped && own.has('4x4-oll-parity') && !starts.some(({ cube }) => isFlat(asCube3(cube)!))
    ? withCases(pairs, '4x4-oll-parity', 2, 'OLL with parity', unknown).filter(({ cube }) => isFlat(asCube3(cube)!))
    : [];
  const flat = best(atOnce) ?? best(starts.map((line) => {
    if (isFlat(asCube3(line.cube)!)) return line;
    return ask(line.cube, own).filter(({ part }) => part === 2).reduce((line, step) => add(line, step, LOOK_ONE), line);
  }))!;

  const top = asCube3(flat.cube)!;
  const done = lastTurn(top);
  if (done !== undefined) return done ? add(flat, { id: 'pll', part: 3, name: 'AUF', moves: [done], facts: {} }) : flat;
  const finish = (line: Line) => {
    const cube = asCube3(line.cube)!;
    const turn = lastTurn(cube);
    if (turn === '') return line;
    if (turn) {
      const [last, step] = [line.steps.at(-1)!, line.steps.slice(0, -1)];
      return { ...line, cube: applyAlg4(line.cube, turn), steps: [...step, { ...last, moves: [...last.moves, turn] }], beats: line.beats + 1 };
    }
    return ask(line.cube, own).filter(({ part }) => part === 3).reduce((line, step) => add(line, step, LOOK_ONE), line);
  };
  if (!paritiesOf(top).swapped) return finish(flat);
  const inOne = own.has('4x4-pll-parity')
    ? withCases(flat, '4x4-pll-parity', 3, 'PLL with parity', unknown).filter(({ cube }) => {
      const end = asCube3(cube);
      return end && lastTurn(end) !== undefined;
    }).map(finish)
    : [];
  if (inOne.length > 0) return best(inOne)!;
  return best(TOPS.map((turn) =>
    finish(add(flat, { id: 'parity', part: 3, name: 'PLL parity', moves: [...split(turn), ...PLL_PARITY], facts: {} }, LOOK_PARITY + LOOK_SKIP))))!;
}

const PARTS: Record<ReduceStep['id'], number> = { centre: 4, 'cross-edge': 0, centres: 4, edges: 5, 'last-edges': 5 };
const NAMES: Record<ReduceStep['id'], string> = { centre: 'Centre', 'cross-edge': 'Cross edge', centres: 'Centres', edges: 'Edges', 'last-edges': 'Last two edges' };
const stepOf = ({ id, moves, colours }: ReduceStep, facts: Facts): PlanStep =>
  ({ id: id === 'centres' ? 'centre' : id, part: PARTS[id], name: NAMES[id], moves, pieces: colours, facts });

function planOf({ steps, beats }: Line, hold: number, bottom: number, fresh: SetId[]): Plan {
  const moves = steps.flatMap((step) => step.moves);
  const turns = countTurns(moves);
  return { style: fresh.length > 0 ? 'next' : 'easy', hold, bottom, steps, turns, rotations: moves.length - turns, beats, price: beats, fresh };
}

