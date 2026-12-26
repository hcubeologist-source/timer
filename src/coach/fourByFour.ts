import { applyAlg, HOLDS, opposite, pieceAt, type Stickers } from '../core/cube3';
import { applyAlg4, asCube3, onCube4 } from '../core/cube4';
import { solveCfop } from './cfop';
import { countTurns, fromColours, split } from './cube';
import { holdIndexOf, upright } from './guide';
import { LOOK_SKIP } from './judge';
import { caseId, casesOf } from './lists';
import type { Answer, Facts, Plan, PlanStep, Question } from './plan';
import { beatsOf, reduce, type ReduceStep } from './reduce';
import type { SetId } from './sets';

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

const EDGES = [0, 1, 2, 3, 4, 5].flatMap((a) => [0, 1, 2, 3, 4, 5].flatMap((b) => (a < b && b !== opposite(a) ? [pieceAt(a, b)] : [])));
const CORNERS = [0, 3].flatMap((a) => [1, 4].flatMap((b) => [2, 5].map((c) => pieceAt(a, b, c))));

const isOdd = (places: readonly number[]) => places.reduce((odd, place, i) => places.slice(i + 1).reduce((odd, other) => odd !== other < place, odd), false);

/** What is wrong with a 4x4 that looks like a 3x3. */
export function paritiesOf(cube: Stickers): { flipped: boolean; swapped: boolean } {
  const home = fromColours(upright(cube))!;
  const pieceOf = (pieces: number[][], sticker: number) => pieces.findIndex((places) => places.includes(sticker));
  /** Turning top, bottom, left or right never moves a sticker between these and the others. */
  const isMain = (sticker: number) => [0, 3].includes(Math.floor(sticker / 9)) || ([2, 5].includes(Math.floor(sticker / 9)) && [3, 5].includes(sticker % 9));
  const flips = EDGES.filter((places) => {
    const main = places.find(isMain)!;
    return !isMain(home[main]);
  });
  const [edges, corners] = [EDGES, CORNERS].map((pieces) => isOdd(pieces.map((places) => pieceOf(pieces, home[places[0]]))));
  return { flipped: flips.length % 2 === 1, swapped: edges !== corners };
}

/** A cube a 3x3 could be: with one edge of the last layer turned over, or two of them swapped. */
function mended(cube: Stickers, { flipped, swapped }: { flipped: boolean; swapped: boolean }): Stickers {
  const result = cube.slice();
  const top = opposite(cube[31]);
  const own = EDGES.map((places) => places.toSorted((a, b) => Number(cube[b] === top) - Number(cube[a] === top))).filter(([place]) => cube[place] === top);
  if (flipped) [result[own[0][0]], result[own[0][1]]] = [result[own[0][1]], result[own[0][0]]];
  if (swapped) [result[own[1][1]], result[own[2][1]]] = [result[own[2][1]], result[own[1][1]]];
  return result;
}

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

export function solveFour({ cube, colours, sets, unknown, method = 'yau', inRounds = true }: Question): Answer {
  const known = new Set(unknown);
  if (asCube3(cube) && isSolved(asCube3(cube)!)) return { plans: [] };
  const reduced = reduce(cube, { crosses: colours, method, inRounds });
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
  if (!sets.includes('4x4-pll-parity')) wishes.push(new Set([...sets, '4x4-pll-parity']));
  const lines = wishes.map((own) => {
    const pairs = ask(begun.cube, own).filter((step) => !isTopStep(step)).reduce((line, step) => add(line, step), begun);
    return lastLayer(pairs, own, ask, known);
  });
  const [easy, next] = lines.map((line, i) => planOf(line, reduced.hold, reduced.cross, i > 0));
  const isNew = next?.steps.some(({ set }) => set === '4x4-pll-parity');
  return { plans: isNew ? [easy, next] : [easy] };
}

function lastLayer(pairs: Line, own: ReadonlySet<SetId>, ask: (cube: Stickers, own: ReadonlySet<SetId>) => PlanStep[], unknown: ReadonlySet<string>): Line {
  const three = asCube3(pairs.cube)!;
  const starts = paritiesOf(three).flipped
    ? TOPS.map((turn) => add(pairs, { id: 'parity', part: 2, name: 'OLL parity', moves: [...split(turn), ...OLL_PARITY], facts: {}, set: '4x4-oll-parity' }, LOOK_PARITY))
    : [pairs];
  const flat = best(starts.map((line) => {
    if (isFlat(asCube3(line.cube)!)) return line;
    return ask(line.cube, own).filter(({ part }) => part === 2).reduce((line, step) => add(line, step, LOOK_ONE), line);
  }))!;

  const top = asCube3(flat.cube)!;
  const done = lastTurn(top);
  if (done !== undefined) return done ? add(flat, { id: 'pll', part: 3, name: 'Line up', moves: [done], facts: {} }) : flat;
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
    ? casesOf('4x4-pll-parity').filter(({ name }) => !unknown.has(caseId('4x4-pll-parity', name))).flatMap(({ name, algs }) =>
      TOPS.flatMap((turn) => {
        const moves = [...split(turn), ...split(algs[0])];
        const line = add(flat, { id: 'parity', part: 3, name: 'PLL with parity', moves, facts: {}, set: '4x4-pll-parity', caseName: name, caseId: caseId('4x4-pll-parity', name) }, LOOK_ONE);
        const end = asCube3(line.cube);
        return end && lastTurn(end) !== undefined ? [finish(line)] : [];
      }))
    : [];
  if (inOne.length > 0) return best(inOne)!;
  return best(TOPS.map((turn) =>
    finish(add(flat, { id: 'parity', part: 3, name: 'PLL parity', moves: [...split(turn), ...PLL_PARITY], facts: {} }, LOOK_PARITY + LOOK_SKIP))))!;
}

const PARTS: Record<ReduceStep['id'], number> = { centre: 4, 'cross-edge': 0, centres: 4, edges: 5 };
const NAMES: Record<ReduceStep['id'], string> = { centre: 'Centre', 'cross-edge': 'Cross edge', centres: 'Centres', edges: 'Edges' };
const stepOf = ({ id, moves, colours }: ReduceStep, facts: Facts): PlanStep =>
  ({ id: id === 'centres' ? 'centre' : id, part: PARTS[id], name: NAMES[id], moves, pieces: colours, facts });

function planOf({ steps, beats }: Line, hold: number, bottom: number, isNext: boolean): Plan {
  const moves = steps.flatMap((step) => step.moves);
  const turns = countTurns(moves);
  return { style: isNext ? 'next' : 'easy', hold, bottom, steps, turns, rotations: moves.length - turns, beats, price: beats, fresh: isNext ? ['4x4-pll-parity'] : [] };
}

