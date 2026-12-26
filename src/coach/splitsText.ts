import type { Stickers } from '../core/cube3';
import { asCube3 } from '../core/cube4';
import { countTurns, isRotation } from './cube';
import type { Plan, PlanStep } from './plan';
import { afterMoves, holdsOf } from './positions';
import type { Review } from './review';
import { titleOfStep } from './reviewWords';
import type { CoachEvent, SetId } from './sets';
import { SCRAMBLED } from './tutor';
import { ALL, crossOf, joinedEdges, paritiesOf, wholeCentres } from './whole4';
import { COLOURS, titleOf } from './words';

/* Solutions as text, the way cubers write them down: the scramble, then a line for each step with a note after it. */

export interface Split {
  moves: readonly string[];
  note: string;
}

const LETTERS = 'WRGYOB';
/** Which colour of an edge is said first. */
const FIRST = 'WYBGRO';
const edgeName = (colours: readonly number[]) => colours.map((face) => LETTERS[face]).join('');
const sorted = (name: string) => [...name].sort((a, b) => FIRST.indexOf(a) - FIRST.indexOf(b)).join('');
const looseName = (colours: readonly number[]) => sorted(edgeName(colours));
export const ORDINALS = ['1st', '2nd', '3rd', '4th'];
/** Steps such as "Red edge" in the middle of a line, but OLL as it is. */
const small = (title: string) => (/^[A-Z]{2}/.test(title) ? title : title[0].toLowerCase() + title.slice(1));

/** Names pairs by when they were done, with those that came along with the cross counted. */
function counter() {
  let done = 0;
  return (n: number) => {
    const from = Math.min(done, ORDINALS.length - n);
    done += n;
    return ORDINALS.slice(Math.max(0, from), from + n).join('/');
  };
}

/** The list a last pair is from, if it does something for the top too. */
const listed = (set?: SetId) => (set && ['wv', 'sv', 'vls', 'zbls'].includes(set) ? `, ${set.toUpperCase()}` : '');

function noteOf(step: PlanStep, plan: Pick<Plan, 'bottom'>, pairs: (n: number) => string): string {
  switch (step.id) {
    case 'hold':
      return 'inspection';
    case 'cross':
      if (step.facts.extra) pairs(step.facts.extra);
      return small(titleOf(step, plan));
    case 'pair':
      return `${pairs(1)} pair${listed(step.set)}`;
    case 'centre':
      return step.pieces!.flat().map((face) => COLOURS[face]).join('/');
    case 'cross-edge':
      return step.pieces!.map(edgeName).join('/');
    case 'edges':
      return step.pieces!.length > 0 ? step.pieces!.map(looseName).join('/') : 'centres back';
    default:
      return small(titleOf(step, plan));
  }
}

export function splitsOfPlan(steps: readonly PlanStep[], plan: Pick<Plan, 'bottom'>): Split[] {
  const pairs = counter();
  return steps.map((step) => ({ moves: step.moves, note: noteOf(step, plan, pairs) }));
}

/** What is done in each part of a 4x4 solve. Edges in the middle count once the centres are whole again. */
const LOOKS: Record<number, (state: Stickers, bottom: number) => string[]> = {
  0: (state, bottom) => crossOf(state, bottom).map((other) => edgeName([bottom, other])),
  4: (state) => wholeCentres(state).map((colour) => COLOURS[colour]),
  5: (state) => (wholeCentres(state).length === ALL.length ? joinedEdges(state).map(looseName) : []),
};
interface Line {
  moves: string[];
  note: string;
  /** The number of moves done after it. */
  to: number;
}

/** Splits a part of a 4x4 solve wherever there is more done than before, such as each edge of the cross. */
function finely(part: number, from: number, to: number, moves: readonly string[], states: readonly Stickers[], bottom: number): Line[] {
  let done = LOOKS[part](states[from], bottom);
  const lines: Line[] = [];
  let start = from;
  for (let i = from + 1; i <= to; i++) {
    const now = LOOKS[part](states[i], bottom);
    if (now.length <= done.length) continue;
    lines.push({ moves: moves.slice(start, i), note: now.filter((name) => !done.includes(name)).join('/'), to: i });
    [done, start] = [now, i];
  }
  return lines;
}

/** Whether only the top layer is left, with its colour on top already. */
function isNearlySolved(state: Stickers): boolean {
  const cube = asCube3(state);
  if (!cube) return false;
  const sides = ALL.map((face) => Array.from(cube.subarray(face * 9, face * 9 + 9)).filter((colour) => colour === cube[face * 9 + 4]).length);
  return sides.filter((n) => n === 9).length >= 2 && sides.every((n) => n >= 6);
}

/** A solve somebody did. `cube` is the puzzle before the first move. */
export function splitsOfReview(event: CoachEvent, { steps, moves, bottom, isSolved }: Review, cube: Stickers): Split[] {
  if (steps.length === 0) return [{ moves, note: isSolved ? '' : 'not finished' }];
  const pairs = counter();
  const isBig = event === '444';
  const states = [cube];
  if (isBig) moves.forEach((move, i) => states.push(afterMoves(event, states[i], [move])));
  const lines: Line[] = [{ moves: moves.slice(0, steps[0].from), note: 'inspection', to: steps[0].from }];
  for (const step of steps) {
    const { from, to } = step;
    const title = titleOfStep(step, bottom);
    const add = (note: string, start = from, end = to) => lines.push({ moves: moves.slice(start, end), note, to: end });
    const isStage = isBig && step.id === 'stage';
    if (isStage && title.endsWith(' centre')) {
      add(small(title).replace(' centre', ''));
      continue;
    }
    const isPairing = isBig && step.id === 'rest' && wholeCentres(states[from]).length === ALL.length && !asCube3(states[from]);
    if ((isStage && step.part in LOOKS) || isPairing) {
      const part = isPairing ? 5 : step.part;
      const own = finely(part, from, to, moves, states, bottom);
      if (part !== 4) {
        // What came about by itself, and stayed, is told where it did. The edges of the cross are told already.
        const told = lines.flatMap(({ note }) => note.split('/'));
        const stays = LOOKS[part](states[own[0]?.to ?? to], bottom);
        for (const name of LOOKS[part](states[from], bottom)) {
          if (!stays.includes(name) || told.some((other) => sorted(other) === sorted(name))) continue;
          const line = lines.find(({ to, note }) => note !== 'inspection' && LOOKS[part](states[to], bottom).includes(name));
          if (line) line.note += `/${name}`;
        }
      }
      // The layer with the cross is turned to where it belongs.
      const last = lines.at(-1)!;
      while (part === 5 && last.note !== 'inspection' && own[0]?.moves.length > 1 && own[0].moves[0][0] === 'D' && !own[0].moves[0].includes('w')) {
        last.moves.push(own[0].moves.shift()!);
        last.to++;
      }
      lines.push(...own);
      const end = own.at(-1)?.to ?? from;
      if (own.length === 0 || (end < to && isPairing)) add(small(title), end);
      else if (end < to) lines.at(-1)!.moves.push(...moves.slice(end, to));
      continue;
    }
    if (isBig && title === 'PLL with parity') {
      const isEven = (state: Stickers) => isNearlySolved(state) && !paritiesOf(asCube3(state)!).swapped;
      const even = states.findIndex((state, i) => i > from && i < to && isEven(state));
      // Turning the top is no algorithm.
      if (even > 0 && countTurns(moves.slice(even, to)) > 1) {
        add('PLL parity', from, even);
        add('PLL', even);
        continue;
      }
    }
    if (step.id === 'cross' && step.pairs.length > 0) pairs(step.pairs.length);
    const n = Math.max(1, step.pairs.length);
    add(step.id === 'pair' ? `${pairs(n)} pair${n > 1 ? 's' : ''}${listed(step.set)}` : step.id === 'f2l' ? 'F2L' : small(title));
  }
  return lines;
}

const isSame = (a: Stickers, b: Stickers) => a.length === b.length && a.every((colour, i) => colour === b[i]);
/** On a 4x4 people write r for Rw and 3r for 3Rw. */
const written = (move: string) => move.replace(/^(\d*)([URFDLB])w/, (_, depth, face) => depth + face.toLowerCase());

/** Lines of moves with their notes. */
export const linesOf = (splits: readonly Split[]) =>
  splits.filter(({ moves }) => moves.length > 0).map(({ moves, note }) => `${moves.map(written).join(' ')}${note ? ` // ${note}` : ''}`);

/** The whole solution as text. `cube` is the puzzle before the first move, however it is held. */
export function writeSplits(event: CoachEvent, scramble: string, cube: Stickers, splits: readonly Split[]): string {
  const moves = splits.flatMap(({ moves, note }) => moves.map((move) => ({ move, note })));
  // How the puzzle is taken is one line, even when the first step begins with it.
  const from = moves.findIndex(({ move }) => !isRotation(move));
  let taken = moves.slice(0, Math.max(0, from)).map(({ move }) => move);
  let left = taken.length;
  const rest = splits.map(({ moves, note }) => {
    const skip = Math.min(left, moves.length);
    left -= skip;
    return { moves: moves.slice(skip), note };
  });
  let scrambled: Stickers | null = null;
  try {
    scrambled = SCRAMBLED[event](scramble);
  } catch {
    // An imported scramble can be in another notation. The moves are still worth having.
  }
  const start = afterMoves(event, cube, taken);
  if (scrambled && !isSame(scrambled, cube)) {
    // A scramble with wide turns can leave it held another way than the solution begins.
    const turns = holdsOf(event).find((turns) => isSame(afterMoves(event, scrambled!, turns), start));
    if (turns) taken = turns;
    else scrambled = null;
  }
  return [...(scrambled ? [scramble, ''] : []), ...linesOf([{ moves: taken, note: 'inspection' }, ...rest])].join('\n');
}
