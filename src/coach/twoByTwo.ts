import { HOLDS, pieceAt, SPOTS } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { countTurns, HOME, joined, moveOf, movesOf, onceEach, split, uprightAfter, type Cube } from './cube';
import { HOLD_MOVES } from './cfop';
import { effort } from './fingers';
import { dislike, LOOK, LOOK_SKIP, PLAN_TURN, priceOf, SAME_PIECE } from './judge';
import { caseId, casesOf, listsOf, type ListId } from './lists';
import type { Plan, PlanStep, Style } from './plan';
import type { SetId } from './sets';

/*
 * Solves a 2x2. It is small enough to look at every start there is: all ways to hold it, and all turns up
 * to the length that gives a face. Where a start leads to a case somebody knows, that is a solution. Only
 * the corners of a cube are looked at, and only the top, right and front are turned, which is enough.
 */

const [U, R, F, D, L, B] = [...FACES].map((_, i) => i);
/** The 24 stickers of the corners, on a cube with 54. */
const PLACES = SPOTS.flatMap(({ at }, i) => (at.every((n) => n !== 0) ? [i] : []));
const indexOf = new Map(PLACES.map((place, i) => [place, i]));
/** Like Cube, for the corners alone. */
type Corners = Uint8Array;
const cornersOf = (cube: Cube): Corners => Uint8Array.from(PLACES, (place) => indexOf.get(cube[place])!);
const then = (state: Corners, moves: Corners): Corners => moves.map((place) => state[place]);
const backwards = (moves: Corners): Corners => {
  const result = new Uint8Array(24);
  moves.forEach((place, i) => (result[place] = i));
  return result;
};
const SOLVED = cornersOf(HOME);
const faceOf = (sticker: number) => Math.floor(PLACES[sticker] / 9);

/** Stickers of the corner that U, R and F leave alone, which tells how a state is held. */
const FIXED = indexOf.get(pieceAt(D, B, L).find((place) => Math.floor(place / 9) === D)!)!;
const TURNED = HOLD_MOVES.map(cornersOf);
const holdOf = (() => {
  const holds: number[] = [];
  TURNED.forEach((moves, i) => (holds[moves[FIXED]] = i));
  return holds;
})();
const UNTURNED = TURNED.map(backwards);

const corners = [[U, F, R], [U, F, L], [U, B, L], [U, B, R], [D, F, R], [D, F, L], [D, B, L], [D, B, R]];
/** One sticker of each corner says all about it. */
const TELLING = corners.map((faces) => indexOf.get(pieceAt(...faces)[0])!);

/** The same for states that differ only in which colours are where, as after turning the whole cube. */
function keyOf(state: Corners): number {
  const rename = UNTURNED[holdOf[state[FIXED]]];
  let key = 0;
  for (const place of TELLING) key = key * 24 + rename[state[place]];
  return key;
}
const SOLVED_KEY = keyOf(SOLVED);

const DOWN = SOLVED.reduce<number[]>((list, _, i) => (faceOf(i) === D ? [...list, i] : list), []);
const UP = SOLVED.reduce<number[]>((list, _, i) => (faceOf(i) === U ? [...list, i] : list), []);
const SIDE = SOLVED.reduce<number[]>((list, _, i) => (faceOf(i) !== D && faceOf(i) !== U ? [...list, i] : list), []);
const hasFace = (state: Corners) => {
  const face = faceOf(state[DOWN[0]]);
  return faceOf(state[DOWN[1]]) === face && faceOf(state[DOWN[2]]) === face && faceOf(state[DOWN[3]]) === face;
};
/** Neighbours along the bottom edge of each side. */
const BARS = [F, R, B, L].map((side) => SIDE.filter((i) => faceOf(i) === side && SAME_PIECE[PLACES[i]].some((p) => Math.floor(p / 9) === D)));
const barsOf = (state: Corners) => BARS.filter(([a, b]) => faceOf(state[a]) === faceOf(state[b])).length;

interface Way {
  moves: string[];
  does: Corners;
  beats: number;
  turns: number;
  set: SetId;
  list: ListId;
  name: string;
}

const AUF = ['', 'U', 'U2', "U'"];
const SPINS = ['', 'y', 'y2', "y'"];
const FLIPS = ['', 'z2'];

const flatKey = (state: Corners) => {
  const top = (faceOf(state[DOWN[0]]) + 3) % 6;
  return UP.map((place) => Number(faceOf(state[place]) === top)).join('') + SIDE.map((place) => Number(faceOf(state[place]) === top)).join('');
};

/** Every way to do the algorithms of a list, by the state they are for. */
const waysOf = onceEach((list: ListId) => {
  const table = new Map<number | string, Way>();
  const isFlat = list === 'ortega-oll';
  const set = (Object.keys(LOOK) as SetId[]).find((id) => listsOf(id).includes(list))!;
  for (const { name, algs } of casesOf(list)) {
    const alg = split(algs[0]);
    const beats = effort(alg) + dislike(alg);
    // Some end with the cube turned over, and lining up needs the layer on top again.
    const { names: back } = uprightAfter(movesOf(alg));
    for (const flip of list === 'pbl' ? FLIPS : ['']) {
      for (const spin of isFlat ? [''] : SPINS) {
        // A list that begins with a turn of the cube needs no other before it.
        if (spin && 'xyz'.includes(alg[0][0])) continue;
        for (const auf of 'xyz'.includes(alg[0][0]) ? [''] : AUF) {
          const start = joined([flip, spin].filter(Boolean), joined(auf ? [auf] : [], alg));
          const own = cornersOf(movesOf(start));
          const cost = beats + (flip ? 3 : 0) + (spin ? 2.4 : 0) + (auf ? 1 : 0);
          for (const last of isFlat ? [''] : AUF) {
            const end = last ? [...back, last] : [];
            const moves = joined(start, end);
            const does = then(own, cornersOf(movesOf(end)));
            const before = backwards(does);
            // The corner that never moves tells the colour underneath, so it cannot be the one that is twisted.
            // The same is found from another side.
            if (list.startsWith('tcll') && faceOf(before[FIXED]) !== D) continue;
            const key = isFlat ? flatKey(before) : keyOf(before);
            const way: Way = { moves, does, beats: cost + (last ? 1 + 2 * back.length : 0), turns: countTurns(moves), set, list, name };
            const old = table.get(key);
            if (!old || way.beats < old.beats) table.set(key, way);
          }
        }
      }
    }
  }
  return table;
});

const MOVES = ['U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'"].map((name) => ({ name, does: cornersOf(moveOf(name)) }));

/** Lists that finish the cube in one go. */
const FINISH: ListId[] = ['cll', 'eg-1', 'eg-2', 'leg-1', 'tcll-plus', 'tcll-minus'];

/** One kind of solution to look out for. */
export interface Wish {
  style: Style;
  sets: ReadonlySet<SetId>;
}
export interface SmallSearch {
  cube: Cube;
  bottoms: readonly number[];
  unknown: ReadonlySet<string>;
  wishes: readonly Wish[];
}
interface Found {
  price: number;
  hold: number;
  path: string[];
  state: Corners;
  ways: Way[];
}

/** Longer starts than this are not worth it, unless there is nothing shorter. */
const LONGEST_START = 5;

/** The best solution for each wish, all found in one go. */
export function solveTwo({ cube, bottoms, unknown, wishes }: SmallSearch): (Plan | null)[] {
  const knows = (way: Way | undefined): way is Way => way !== undefined && !unknown.has(caseId(way.list, way.name));
  const wanted = FINISH.map((list) => wishes.flatMap(({ sets }, i) => ([...sets].some((set) => listsOf(set).includes(list)) ? [i] : [])));
  const finish = FINISH.flatMap((list, i) => (wanted[i].length > 0 ? [{ table: waysOf(list), wanted: wanted[i] }] : []));
  const everyone = wishes.map((_, i) => i);
  const [flat, both] = [waysOf('ortega-oll'), waysOf('pbl')];
  const start = cornersOf(cube);

  const best: (Found | undefined)[] = wishes.map(() => undefined);
  const offer = (to: readonly number[], hold: number, path: string[], state: Corners, ways: Way[], looks: number) => {
    const first = effort(path) + dislike(path) + path.length * PLAN_TURN;
    const beats = first + ways.reduce((sum, way) => sum + way.beats + LOOK[way.set]!, 0) + looks * LOOK_SKIP;
    const turns = path.length + ways.reduce((sum, way) => sum + way.turns, 0);
    for (const i of to) {
      const price = priceOf(wishes[i].style, beats, turns);
      if (price < (best[i]?.price ?? Infinity)) best[i] = { price, hold, path: [...path], state, ways };
    }
  };

  /** What can follow from here. */
  const look = (hold: number, path: string[], state: Corners) => {
    const key = keyOf(state);
    if (key === SOLVED_KEY) offer(everyone, hold, path, state, [], 0);
    for (const { table, wanted: to } of finish) {
      const way = table.get(key);
      if (knows(way)) offer(to, hold, path, state, [way], 0);
    }
    if (!hasFace(state)) return;
    const flattened: { state: Corners; ways: Way[] }[] = [];
    const top = flatKey(state);
    if (!top.slice(0, 4).includes('0')) flattened.push({ state, ways: [] });
    else {
      const way = flat.get(top);
      if (knows(way)) flattened.push({ state: then(state, way.does), ways: [way] });
    }
    for (const next of flattened) {
      const now = keyOf(next.state);
      const way = both.get(now);
      if (now === SOLVED_KEY) offer(everyone, hold, path, state, next.ways, 1);
      else if (knows(way)) offer(everyone, hold, path, state, [...next.ways, way], next.ways.length === 0 ? 1 : 0);
      else if (!way) {
        for (const auf of ['U', 'U2', "U'"]) {
          if (keyOf(then(next.state, cornersOf(moveOf(auf)))) !== SOLVED_KEY) continue;
          offer(everyone, hold, path, state, [...next.ways, { moves: [auf], does: cornersOf(moveOf(auf)), beats: 1, turns: 1, set: 'ortega', list: 'pbl', name: '' }], 0);
        }
      }
    }
  };

  const colours = new Set(bottoms);
  const holds = HOLDS.flatMap((_, hold) => {
    const state = start.map((_, i) => UNTURNED[hold][start[TURNED[hold][i]]]);
    // The corner at the back and left stays where it is, so the colour under it is the colour of the face.
    return colours.has(HOLDS[hold].faces.indexOf(faceOf(state[FIXED]))) ? [{ hold, state }] : [];
  });
  for (let longest = LONGEST_START; best.every((found) => !found) && longest < 9; longest += 2) {
    for (const { hold, state } of holds) {
      const path: string[] = [];
      const go = (now: Corners, last: number, left: number) => {
        look(hold, path, now);
        if (left === 0) return;
        for (let move = 0; move < 9; move++) {
          if (Math.floor(move / 3) === last) continue;
          path.push(MOVES[move].name);
          go(then(now, MOVES[move].does), Math.floor(move / 3), left - 1);
          path.pop();
        }
      };
      go(state, -1, longest);
    }
  }
  return best.map((found, i) => found ? planOf(found, wishes[i].style) : null);
}

function planOf({ hold, path, state, ways, price }: Found, style: Style): Plan {
  const steps: PlanStep[] = [];
  if (path.length > 0) {
    const isLayer = hasFace(state) && barsOf(state) === 4;
    steps.push({ id: isLayer ? 'layer' : 'face', part: 0, name: isLayer ? 'Layer' : hasFace(state) ? 'Face' : 'Layer but one', moves: path, facts: {} });
  }
  for (const way of ways) {
    const isFlat = way.list === 'ortega-oll';
    const name = !way.name ? 'Line up' : isFlat ? 'OLL' : way.list === 'pbl' ? 'PBL' : way.list.startsWith('tcll') ? 'TCLL' : way.list.toUpperCase();
    steps.push({
      id: isFlat ? 'oll' : way.list === 'pbl' ? 'pll' : 'll', part: isFlat ? 2 : 3, name, moves: way.moves, facts: {},
      set: way.name ? way.set : undefined, caseName: way.name || undefined, caseId: way.name ? caseId(way.list, way.name) : undefined,
    });
  }
  const all = steps.flatMap(({ moves }) => moves);
  const turns = countTurns(all);
  return {
    style, hold, bottom: HOLDS[hold].faces.indexOf(faceOf(state[FIXED])), steps, turns, rotations: all.length - turns, fresh: [],
    beats: steps.reduce((sum, { moves }) => sum + effort(moves), 0), price,
  };
}
