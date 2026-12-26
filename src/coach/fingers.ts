/*
 * How hard an algorithm is to turn, worked out from what the hands do. Each wrist can only turn so far
 * before the hand has to let go and take hold again, and each layer has a finger that reaches it well or
 * badly depending on where the wrist is. This tries every way the hands can go through the moves and
 * takes the easiest. One beat is about the time of a plain R or U.
 */

import { mirrored } from './cube';
import { turningHands } from './hands';

/** Where a wrist can be: thumb underneath, in front, on top, and one quarter beyond that. */
const WRISTS = [-1, 0, 1, 2] as const;
const HOME = 1;
const SIZE = WRISTS.length;

/** Letting go with one hand and taking hold again. */
const REGRIP = 1.1;
/** The last quarter of a wrist turn is a strain. */
const STRAIN = 0.45;

/** What one hand has to do for a move: turn its wrist by so many quarters, or only be somewhere. */
interface Way {
  hand: 'right' | 'left' | 'either';
  /** Quarters the wrist goes round. */
  by?: number;
  /** Beats, one for each place the wrist can be in before the move, or the same everywhere. */
  beats: number | readonly [number, number, number, number];
}

const right = (beats: Way['beats'], by?: number): Way => ({ hand: 'right', beats, by });
const left = (beats: Way['beats'], by?: number): Way => ({ hand: 'left', beats, by });
const any = (beats: number): Way => ({ hand: 'either', beats });

/** The left hand mirrors the right one: L' turns its wrist up as R does the other. */
const WAYS: Record<string, readonly Way[]> = {
  R: [right(1, 1)],
  "R'": [right(1, -1)],
  R2: [right(1.45, 2), right(1.45, -2)],
  r: [right(1.1, 1)],
  "r'": [right(1.1, -1)],
  r2: [right(1.6, 2), right(1.6, -2)],
  "L'": [left(1.1, 1)],
  L: [left(1.1, -1)],
  L2: [left(1.6, 2), left(1.6, -2)],
  "l'": [left(1.25, 1)],
  l: [left(1.25, -1)],
  l2: [left(1.8, 2), left(1.8, -2)],
  // Index fingers: the right one flicks U and the left one U'. Each can also push the other way.
  U: [right([1.15, 1, 1, 1.5]), left([1.7, 1.35, 1.5, 2])],
  "U'": [left([1.15, 1, 1, 1.5]), right([1.6, 1.3, 1.35, 2])],
  U2: [right([1.5, 1.35, 1.35, 1.9]), left([1.55, 1.4, 1.4, 2])],
  // The right index pulls F when the thumb is underneath, and the thumb or index pushes F' back.
  F: [right([1.1, 1.3, 1.45, 1.8]), left([1.8, 1.6, 1.6, 2])],
  "F'": [right([1.5, 1.2, 1.2, 1.7]), left([1.2, 1.35, 1.5, 1.9])],
  F2: [right([1.8, 1.9, 2, 2.4])],
  // Ring fingers underneath.
  D: [left([1.4, 1.25, 1.5, 2])],
  "D'": [right([1.4, 1.25, 1.5, 2])],
  D2: [left([1.9, 1.75, 2, 2.5]), right([1.9, 1.75, 2, 2.5])],
  B: [right([1.75, 2.1, 1.9, 2.3])],
  "B'": [right([1.75, 2.1, 1.7, 2.1]), left([1.9, 2.1, 1.8, 2.3])],
  B2: [right([2.1, 2.7, 2.4, 2.8])],
  "M'": [any(1.1)],
  M: [any(1.6)],
  M2: [any(1.5)],
  S: [any(1.9)],
  "S'": [any(1.9)],
  S2: [any(2.7)],
  E: [any(2.1)],
  "E'": [any(2.1)],
  E2: [any(2.7)],
  u: [any(1.9)],
  "u'": [any(1.9)],
  u2: [any(2.6)],
  d: [any(1.9)],
  "d'": [any(1.9)],
  d2: [any(2.6)],
  f: [any(1.6)],
  "f'": [any(1.6)],
  f2: [any(2.3)],
  b: [any(2.5)],
  "b'": [any(2.5)],
  b2: [any(3.2)],
};

/** Turning the whole cube takes both hands, which can take hold as they like afterwards. */
const ROTATIONS: Record<string, number> = { x: 1.7, y: 2.3, z: 2.3 };
const HALF_ROTATION = 1;
/** At the start of a step the hands are free anyway, and part of the turn goes under in looking. */
const FIRST_ROTATION = 0.6;

/** Where both wrists are, as one number: the right one times SIZE plus the left one. */
const GRIPS = SIZE * SIZE;
const START = Float64Array.from({ length: GRIPS }, (_, i) =>
  0.3 * (Number(Math.floor(i / SIZE) !== HOME) + Number(i % SIZE !== HOME)),
);

/** Every way to do a move, as from, to and beats in a row. */
const STEPS = new Map(Object.entries(WAYS).map(([move, ways]) => {
  const steps: number[] = [];
  for (const { hand, by = 0, beats } of ways) {
    for (let from = 0; from < GRIPS; from++) {
      const wrists = [Math.floor(from / SIZE), from % SIZE];
      const own = hand === 'left' ? 1 : 0;
      const time = typeof beats === 'number' ? beats : beats[wrists[own]];
      wrists[own] += by;
      if (wrists[own] < 0 || wrists[own] >= SIZE) continue;
      steps.push(from, wrists[0] * SIZE + wrists[1], time + (by !== 0 && WRISTS[wrists[own]] === 2 ? STRAIN : 0));
    }
  }
  return [move, Float64Array.from(steps)];
}));

/**
 * The same with the left hand alone. It never lets go, so a turn takes as long wherever it comes. The fingers
 * reach the top and the right side, the thumb pushes the front, and whatever lies in the hand is hard to turn.
 */
const ONE_HAND: Record<string, readonly [quarter: number, half: number]> = {
  U: [1, 1.5], R: [1.05, 1.6], r: [1.25, 1.95], F: [1.7, 2.8], D: [1.5, 2.3], f: [1.9, 3], u: [1.9, 2.8], d: [2, 2.9],
  l: [2.2, 3.2], L: [2.6, 3.6], M: [2.4, 3], S: [3, 4], E: [3, 4], B: [3.2, 4.4], b: [3.2, 4.4],
  x: [1.4, 2.2], z: [1.5, 2.3], y: [1.7, 2.5],
};
const oneHanded = (moves: readonly string[]) =>
  moves.reduce((sum, move, i) => sum + ONE_HAND[move[0]][move[1] === '2' ? 1 : 0] * (i === 0 && move[0] in ROTATIONS ? FIRST_ROTATION : 1), 0);

/** The beats a list of moves takes in the easiest way of doing it. */
export function effort(moves: readonly string[]): number {
  if (moves.length === 0) return 0;
  const hands = turningHands();
  // The right hand does what the left one does in a mirror.
  if (hands !== 'both') return oneHanded(hands === 'left' ? moves : mirrored(moves));
  // The hands may begin anywhere, with home a little easier.
  let costs = START.slice();
  let next = new Float64Array(GRIPS);
  for (let place = 0; place < moves.length; place++) {
    const move = moves[place];
    const rotation = ROTATIONS[move[0]];
    if (rotation !== undefined) {
      costs.fill(Math.min(...costs) + (rotation + (move[1] === '2' ? HALF_ROTATION : 0)) * (place === 0 ? FIRST_ROTATION : 1));
      continue;
    }
    const steps = STEPS.get(move);
    if (!steps) throw new Error(`No finger can do ${move}`);
    regrip(costs);
    next.fill(Infinity);
    for (let i = 0; i < steps.length; i += 3) {
      const cost = costs[steps[i]] + steps[i + 2];
      if (cost < next[steps[i + 1]]) next[steps[i + 1]] = cost;
    }
    [costs, next] = [next, costs];
  }
  return Math.min(...costs);
}

const rows = new Float64Array(SIZE);
const columns = new Float64Array(SIZE);

/** Either hand may take hold anew before a move. */
function regrip(costs: Float64Array) {
  rows.fill(Infinity);
  columns.fill(Infinity);
  let best = Infinity;
  for (let i = 0; i < GRIPS; i++) {
    const r = Math.floor(i / SIZE);
    const l = i % SIZE;
    if (costs[i] < rows[r]) rows[r] = costs[i];
    if (costs[i] < columns[l]) columns[l] = costs[i];
    if (costs[i] < best) best = costs[i];
  }
  for (let i = 0; i < GRIPS; i++) {
    const anew = Math.min(rows[Math.floor(i / SIZE)], columns[i % SIZE], best + REGRIP) + REGRIP;
    if (anew < costs[i]) costs[i] = anew;
  }
}
