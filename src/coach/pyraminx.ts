import type { Stickers } from '../core/cube3';
import { CORNERS, parsePyraminx, PYRAMINX, PYRAMINX_HOLDS, PYRAMINX_SPOTS, pyraminxSource, SIDE_COLOURS } from '../core/pyraminx';
import { once, onceEach, split } from './cube';
import { priceOf } from './judge';
import { caseId, casesOf, type PyraminxList } from './lists';
import type { Answer, Facts, Plan, PlanStep, Question, Style } from './plan';

/*
 * Solves a Pyraminx the way people do: the tips, then a V, which is all of one side but one edge. Then come the last
 * four edges at once, or the edge at the back and the last three, or the last edge of that side and the top. It is small enough to look at every
 * start up to the length of a good one.
 */

/** For each of the 36 places, the sticker that is there, told by the place it belongs to. */
type State = Uint8Array;
const HOME: State = Uint8Array.from({ length: 36 }, (_, i) => i);
function after(state: State, moves: State): State {
  const result = new Uint8Array(36);
  for (let i = 0; i < 36; i++) result[i] = state[moves[i]];
  return result;
}
const undone = (moves: State): State => {
  const result = new Uint8Array(36);
  moves.forEach((place, i) => (result[place] = i));
  return result;
};
const moveOf = onceEach((token: string): State => parsePyraminx(token).map(pyraminxSource).reduce(after, HOME));
const doing = (moves: readonly string[]) => moves.reduce((state, move) => after(state, moveOf(move)), HOME);

const TIPS = PYRAMINX_SPOTS.flatMap(({ near }, i) => (Math.max(...near) > 2 ? [i] : []));
/** The places of the edge between two corners, and of the piece under the tip of a corner. */
const edgeAt = (a: number, b: number) => PYRAMINX_SPOTS.flatMap(({ near }, i) => (i % 9 >= 3 && i % 9 < 6 && near[a] > 1 && near[b] > 1 ? [i] : []));
const centreAt = (corner: number) => PYRAMINX_SPOTS.flatMap(({ near }, i) => (i % 9 >= 6 && near[corner] > 1.5 ? [i] : []));
const sideOf = (sticker: number) => Math.floor(sticker / 9);
const [U, L, R, B] = [0, 1, 2, 3];
const EDGES = [[U, L], [U, R], [U, B], [L, R], [L, B], [R, B]].map(([a, b]) => edgeAt(a, b));
const CENTRES = [U, L, R, B].map(centreAt);
const TELLING = [...EDGES, ...CENTRES].map(([place]) => place);
const keyOf = (state: State) => TELLING.reduce((key, place) => key + String.fromCharCode(48 + state[place]), '');

/** The puzzle held another way, with everything named by where it is then. */
const HOLD_MOVES = PYRAMINX_HOLDS.map(({ turns }) => doing(turns));
const UNHOLD = HOLD_MOVES.map(undone);
const heldAs = (state: State, hold: number) => after(after(UNHOLD[hold], state), HOLD_MOVES[hold]);

/** Tells stickers of one colour apart. Null when the colours cannot belong to a Pyraminx. */
function fromColours(colours: Stickers): State | null {
  if (colours.length !== 36) return null;
  const homeOf = (stickers: Stickers, places: readonly number[]) => places.map((place) => stickers[place]);
  const state = HOME.slice();
  for (const pieces of [EDGES, CENTRES, [U, L, R, B].map((corner) => TIPS.filter((place) => PYRAMINX_SPOTS[place].near[corner] > 2))]) {
    for (const places of pieces) {
      const own = homeOf(colours, places);
      const from = pieces.find((other) => homeOf(PYRAMINX, other).toSorted().join() === own.toSorted().join());
      if (!from) return null;
      places.forEach((place, i) => (state[place] = from.find((home) => PYRAMINX[home] === own[i])!));
    }
  }
  return state;
}

/** Thirds a wrist can go each way before the hand has to take hold again. */
const REACH = 1;
const REGRIP = 1.1;
/** Beats of a turn and which way it takes a wrist. The index fingers do the top, and nobody likes to turn the back. */
const FINGERS: Record<string, { beats: number; hand?: 0 | 1; by?: number }> = {
  R: { beats: 1, hand: 0, by: 1 }, "R'": { beats: 1, hand: 0, by: -1 }, "L'": { beats: 1.05, hand: 1, by: 1 }, L: { beats: 1.05, hand: 1, by: -1 },
  U: { beats: 1 }, "U'": { beats: 1 }, B: { beats: 2.6 }, "B'": { beats: 2.6 },
};
const TIP_BEATS = 0.8;
const SPIN_BEATS = 1.8;

/** The beats a list of moves takes in the easiest way of doing it. */
export function pyraminxEffort(moves: readonly string[]): number {
  const wide = 2 * REACH + 1;
  // Both wrists, as one number, beginning anywhere with the middle a little easier.
  let costs = Array.from({ length: wide * wide }, (_, i) => 0.25 * (Math.abs(Math.floor(i / wide) - REACH) + Math.abs((i % wide) - REACH)));
  for (const move of moves) {
    const best = Math.min(...costs);
    if (move[0] === 'y') {
      costs = costs.map(() => best + SPIN_BEATS);
      continue;
    }
    if (move[0] === move[0].toLowerCase()) {
      costs = costs.map((cost) => cost + TIP_BEATS);
      continue;
    }
    const { beats, hand, by = 0 } = FINGERS[move];
    const step = hand === 0 ? wide : 1;
    const wristOf = (i: number) => (hand === 0 ? Math.floor(i / wide) : i % wide);
    const gripped = costs.map((_, i) => {
      const own = costs[i];
      if (hand === undefined) return own;
      // That hand lets go and takes hold again somewhere else.
      const others = Array.from({ length: wide }, (_, to) => costs[i + (to - wristOf(i)) * step]);
      return Math.min(own, Math.min(...others) + REGRIP);
    });
    costs = costs.map((_, i) => {
      if (hand === undefined) return gripped[i] + beats;
      const from = wristOf(i) - by;
      return from < 0 || from >= wide ? Infinity : gripped[i - by * step] + beats;
    });
  }
  return Math.min(...costs);
}

/** Seeing what there is to do, in beats. */
export const PYRAMINX_LOOK = { edge: 2.2, 'pyraminx-last-layer': 2, 'pyraminx-l3e': 2.4, 'pyraminx-l4e': 3.6 } as const;
/** The start is planned before the clock starts, and each turn more is harder to hold in mind than the one before. */
export const planning = (turns: number) => 0.35 * (turns * (turns + 1)) / 2;

const amountOf = (move: string) => (move.endsWith("'") ? 2 : 1);
/** Two lists of moves in a row, with turns of the same corner where they meet made one. */
function joined(first: readonly string[], second: readonly string[]): string[] {
  const last = first.at(-1);
  if (!last || second.length === 0 || last[0] !== second[0][0]) return [...first, ...second];
  const amount = (amountOf(last) + amountOf(second[0])) % 3;
  if (amount === 0) return joined(first.slice(0, -1), second.slice(1));
  return [...first.slice(0, -1), last[0] + ['', '', "'"][amount], ...second.slice(1)];
}

interface Way {
  moves: string[];
  does: State;
  beats: number;
  list: PyraminxList;
  name: string;
}
const TOPS = ['', 'U', "U'"];

/** Every way to do the algorithms of a list, by the state they are for, with the open edge in front. */
const waysOf = onceEach((list: Way['list']) => {
  const table = new Map<string, Way>();
  for (const { name, algs } of casesOf(list)) {
    for (const before of TOPS) {
      for (const last of TOPS) {
        const moves = joined(before ? [before] : [], joined(split(algs[0]), last ? [last] : []));
        const does = doing(moves);
        const key = keyOf(undone(does));
        const way: Way = { moves, does, beats: pyraminxEffort(moves), list, name };
        const old = table.get(key);
        if (!old || way.beats < old.beats) table.set(key, way);
      }
    }
  }
  return table;
});

const MOVES = [U, L, R, B].flatMap((corner) => ['', "'"].map((way) => ({ corner, name: CORNERS[corner] + way, does: moveOf(CORNERS[corner] + way) })));
/** The edges underneath and the slots they are in: in front, back left and back right. */
const SLOTS = [EDGES[3], EDGES[4], EDGES[5]];
const SLOT_NAMES = ['front', 'back left', 'back right'];
const BELOW = CENTRES.slice(1).flat();

interface Insert {
  moves: string[];
  does: State;
  beats: number;
}
/** Ways to put in the last edge of the side underneath, by its slot and where one of its stickers is. */
const inserts = once(() => {
  const table = new Map<string, Insert[]>();
  const path: string[] = [];
  const go = (state: State, last: number, left: number) => {
    if (path.length > 0 && last !== U && BELOW.every((place) => state[place] === place)) {
      const open = SLOTS.flatMap((slot, i) => (state[slot[0]] === slot[0] ? [] : [i]));
      if (open.length === 1) {
        const key = `${open[0]} ${state[SLOTS[open[0]][0]]}`;
        const list = table.get(key) ?? [];
        list.push({ moves: path.slice(), does: state, beats: pyraminxEffort(path) });
        table.set(key, list);
      }
    }
    if (left === 0) return;
    for (const { corner, name, does } of MOVES) {
      if (corner === last) continue;
      path.push(name);
      go(after(state, does), corner, left - 1);
      path.pop();
    }
  };
  go(HOME, -1, LONGEST_INSERT);
  for (const [key, list] of table) table.set(key, list.sort((a, b) => a.beats - b.beats).slice(0, INSERTS_KEPT));
  return table;
});
/** The edge at the back, on top between the two that are done, and the three ways the top can be turned. */
const BACK = EDGES[2];
const SPUN_TOPS = ['', 'U', "U'"].map(moveOf);
/** Whether the edge at the back is right once the top is turned to match. */
const isBackDone = (state: State) => SPUN_TOPS.some((turn) => [BACK[0], CENTRES[U][0]].every((place) => state[turn[place]] === place));

/** Ways to put in the edge at the back without the rest of the V coming apart, by where it is and how the top is turned. */
const backs = once(() => {
  const table = new Map<string, Insert[]>();
  const path: string[] = [];
  const go = (state: State, last: number, left: number) => {
    if (path.length > 0 && last !== U && BELOW.every((place) => state[place] === place) && SLOTS.slice(1).every(([place]) => state[place] === place)) {
      // Where the edge and the top would have had to be for this to put them right.
      for (const turn of SPUN_TOPS) {
        const key = `${state[turn[BACK[0]]]} ${state[turn[CENTRES[U][0]]]}`;
        table.set(key, [...(table.get(key) ?? []), { moves: path.slice(), does: state, beats: pyraminxEffort(path) }]);
      }
    }
    if (left === 0) return;
    for (const { corner, name, does } of MOVES) {
      if (corner === last) continue;
      path.push(name);
      go(after(state, does), corner, left - 1);
      path.pop();
    }
  };
  go(HOME, -1, LONGEST_INSERT);
  // Somebody puts it in the easy way. A longer one that happens to solve the rest is nothing they could see.
  for (const [key, list] of table) {
    const easiest = Math.min(...list.map(({ beats }) => beats));
    table.set(key, list.filter(({ beats }) => beats < easiest + AS_EASY));
  }
  return table;
});
const AS_EASY = 0.6;
const LONGEST_INSERT = 6;
const INSERTS_KEPT = 14;

/** Longer starts than this are not worth it, unless there is nothing shorter. */
const LONGEST_START = 6;

interface Start {
  /** The corner on top. */
  top: number;
  /** Turns, by the corner they are about on the puzzle as it was scrambled. */
  path: { corner: number; way: string }[];
  state: State;
  /** Every edge underneath is in as well. */
  isLayer: boolean;
}

const edgesUnder = [U, L, R, B].map((top) => EDGES.filter(([a, b]) => ![a, b].some((place) => PYRAMINX_SPOTS[place].near[top] > 1)));

/**
 * How far a Pyraminx is for each corner that could be on top: 1 with a V underneath, 2 with all of that side and
 * 3 once only tips are left. `missing` has the edges that are not in yet, by their colours, and with a V `back` the
 * one across from it, on top between the two that are in. It has to be held with yellow underneath and green in front.
 */
export function pyraminxProgress(colours: Stickers): { stage: number; missing: number[][]; back?: { colours: number[]; isDone: boolean } }[] {
  const state = fromColours(colours);
  return [U, L, R, B].map((top) => {
    if (!state) return { stage: 0, missing: [] };
    const missing = edgesUnder[top].filter(([place]) => state[place] !== place);
    const isRight = CENTRES.every(([place], corner) => corner === top || state[place] === place);
    const stage = !isRight || missing.length > 1 ? 0 : missing.length === 1 ? 1 : TELLING.every((place) => state[place] === place) ? 3 : 2;
    const across = stage === 1 && EDGES.find((places) => PYRAMINX_SPOTS[places[0]].near[top] > 1 && !missing[0].some((place) => [U, L, R, B].some((corner) => corner !== top && [place, places[0]].every((one) => PYRAMINX_SPOTS[one].near[corner] > 1))));
    const isDone = across && ['', "'", null].some((way) => {
      const now = way === null ? state : after(state, moveOf(CORNERS[top] + way));
      return [across[0], CENTRES[top][0]].every((place) => now[place] === place);
    });
    return {
      stage, missing: missing.map((places) => places.map(colourOf).sort((a) => (a === SIDE_COLOURS[top] ? -1 : 1))),
      ...(across && { back: { colours: across.map(colourOf), isDone: Boolean(isDone) } }),
    };
  });
}

function startsFrom(state: State, tops: readonly number[], longest: number): Start[] {
  const starts: Start[] = [];
  const path: Start['path'] = [];
  const go = (now: State, last: number, left: number) => {
    const wrong = [U, L, R, B].filter((corner) => now[CENTRES[corner][0]] !== CENTRES[corner][0]);
    if (wrong.length < 2) {
      for (const top of tops) {
        if (top === last || (wrong.length === 1 && wrong[0] !== top)) continue;
        const done = edgesUnder[top].filter(([place]) => now[place] === place).length;
        if (done >= 2) starts.push({ top, path: path.slice(), state: now, isLayer: done === 3 });
      }
    }
    // Each turn puts one more of them right at the most, and one may stay as it is.
    if (left === 0 || wrong.length - 1 > left) return;
    for (const { corner, name, does } of MOVES) {
      if (corner === last) continue;
      path.push({ corner, way: name.slice(1) });
      go(after(now, does), corner, left - 1);
      path.pop();
    }
  };
  go(state, -1, longest);
  return starts;
}

/** What can come after a start. */
interface Ending {
  /** What it goes by: the whole side first, the edge at the back first, or the last four at once. */
  kind: 'layer' | 'back' | 'four';
  /** The last edge underneath or the one at the back, if it goes in by itself, and where it comes from. */
  insert?: { moves: string[]; slot: number | 'back'; from: number; beats: number; isStuck: boolean };
  /** Turning it round before the algorithm. */
  spin: string[];
  way?: Way;
  beats: number;
  turns: number;
}
interface Found extends Ending {
  price: number;
  hold: number;
  start: Start;
  first: string[];
}

/**
 * Nobody can see from the start what will be left at the end, so an easy end is luck and not a reason for a
 * worse start. It counts this much, and the rest as much as is usual.
 */
const LUCK = 0.35;
const USUAL = { layer: 9, four: 12, back: 15, edge: 16 };

/** A whole side in this many turns is seen at once. */
const QUICK_LAYER = 3;

const SPINS = ['', 'y', "y'"];

/** When nothing is left but turning the top to match, or not even that. */
function topOnly(state: State): Ending[] {
  const last = TOPS.find((turn) => keyOf(turn ? after(state, moveOf(turn)) : state) === SOLVED_KEY);
  if (last === undefined) return [];
  if (!last) return [{ kind: 'layer', spin: [], beats: 0, turns: 0 }];
  return [{ kind: 'layer', spin: [], way: { moves: [last], does: moveOf(last), beats: 1, list: 'pyraminx-last-layer', name: '' }, beats: 1, turns: 1 }];
}

/** Once the side underneath is done: the last three edges, from any of the three sides. */
function endings(state: State, unknown: readonly string[]): Ending[] {
  const done = topOnly(state);
  if (done.length > 0) return done;
  return algorithms('pyraminx-last-layer', state, unknown);
}

const algorithms = (list: Way['list'], state: State, unknown: readonly string[]): Ending[] =>
  SPINS.flatMap((spin) => {
    const way = waysOf(list).get(keyOf(spin ? spun(state, spin) : state));
    if (!way || unknown.includes(caseId(list, way.name))) return [];
    return [{ kind: list === 'pyraminx-l4e' ? 'four' : list === 'pyraminx-l3e' ? 'back' : 'layer', spin: spin ? [spin] : [], way, beats: (spin ? SPIN_BEATS : 0) + PYRAMINX_LOOK[list] + way.beats, turns: way.moves.length }];
  });
const lastFour = (state: State, unknown: readonly string[]) => algorithms('pyraminx-l4e', state, unknown);

function edgeFirst(state: State, unknown: readonly string[]): Ending[] {
  const slot = SLOTS.findIndex(([place]) => state[place] !== place);
  const from = undone(state)[SLOTS[slot][0]];
  return (inserts().get(`${slot} ${from}`) ?? []).flatMap(({ moves, does, beats }) =>
    endings(after(state, does), unknown).map((rest) =>
      ({ ...rest, insert: { moves, slot, from, beats, isStuck: SLOTS[slot].includes(from) }, beats: PYRAMINX_LOOK.edge + beats + rest.beats, turns: moves.length + rest.turns })));
}

/** The edge at the back first, and then the three round the front. */
function backFirst(state: State, unknown: readonly string[]): Ending[] {
  if (isBackDone(state)) return algorithms('pyraminx-l3e', state, unknown);
  const places = undone(state);
  const [from, top] = [places[BACK[0]], places[CENTRES[U][0]]];
  const isStuck = SPUN_TOPS.some((turn) => turn[BACK[1]] === from && turn[CENTRES[U][0]] === top);
  return (backs().get(`${from} ${top}`) ?? []).flatMap(({ moves, does, beats }) => {
    const now = after(state, does);
    const done = topOnly(now);
    return (done.length > 0 ? done : algorithms('pyraminx-l3e', now, unknown)).map((rest) =>
      ({ ...rest, kind: 'back' as const, insert: { moves, slot: 'back' as const, from, beats, isStuck }, beats: PYRAMINX_LOOK.edge + beats + rest.beats, turns: moves.length + rest.turns }));
  });
}

/** What somebody would do: the last edge goes in the easy way, whatever that leaves on top. */
function likely(all: readonly Ending[]): Ending[] {
  const worth = ({ insert, beats }: Ending) => insert!.beats + LUCK * (beats - insert!.beats);
  const inserted = all.filter(({ insert }) => insert).sort((a, b) => worth(a) - worth(b));
  return [...all.filter(({ insert }) => !insert), ...inserted.slice(0, 1)];
}

const colourOf = (sticker: number) => SIDE_COLOURS[sideOf(sticker)];
/** Where the last edge is, for somebody holding the puzzle: on top, or in its place the wrong way round. */
const SPOT_NAMES = ['top left', 'top right', 'at the back', 'in front', 'back left', 'back right'];

/** The colours before an algorithm, place by place. */
export const pyraminxCase = (alg: string): number[] => [...undone(doing(split(alg)))].map(colourOf);

export function solvePyraminx({ cube, colours, sets, unknown }: Question): Answer {
  const colourless = fromColours(cube);
  if (!colourless) throw new Error('No Pyraminx looks like this');
  if (colourless.every((sticker, place) => sticker === place)) return { plans: [] };

  // The tips have nothing to do with the rest.
  const tips = [U, L, R, B].flatMap((corner) => {
    const isRight = (state: State) => TIPS.every((place) => PYRAMINX_SPOTS[place].near[corner] < 2 || sideOf(state[place]) === sideOf(state[place + 6]));
    const way = ['', "'"].find((way) => isRight(after(colourless, moveOf(CORNERS[corner].toLowerCase() + way))));
    return isRight(colourless) ? [] : [{ corner, way: way! }];
  });
  const tops = [U, L, R, B].filter((top) => colours.includes(SIDE_COLOURS[top]));
  const own = new Set(sets);

  let starts: Start[] = [];
  for (let longest = LONGEST_START; starts.length === 0 && longest < 9; longest++) starts = startsFrom(colourless, tops, longest);
  const shortest = [U, L, R, B].map((top) => Math.min(...starts.filter((start) => start.top === top).map(({ path }) => path.length)));

  const [knowsBack, knowsFour] = [own.has('pyraminx-l3e'), own.has('pyraminx-l4e')];
  const wishes: { style: Style; kinds: Ending['kind'][] }[] = [
    { style: 'easy', kinds: knowsFour ? ['four', ...(knowsBack ? ['back' as const] : ['layer' as const])] : [knowsBack ? 'back' : 'layer'] },
    { style: 'short', kinds: ['layer', ...(knowsBack ? ['back' as const] : []), ...(knowsFour ? ['four' as const] : [])] },
  ];
  if (!knowsFour) wishes.push({ style: 'next', kinds: [knowsBack ? 'four' : 'back'] });
  const best: (Found | undefined)[] = wishes.map(() => undefined);
  // Many starts lead to the same thing.
  const layers = onceEach((key: string) => endings(stateOf(key), unknown));
  const fours = onceEach((key: string) => {
    const state = stateOf(key);
    return [...lastFour(state, unknown), ...backFirst(state, unknown), ...edgeFirst(state, unknown)];
  });
  /** Without knowing what comes after a start, what it costs at least. */
  const known = ({ isLayer }: Start, kinds: Ending['kind'][]) => (1 - LUCK) * USUAL[isLayer ? 'layer' : kinds.includes('four') ? 'four' : kinds.includes('back') ? 'back' : 'edge'];
  for (const start of starts.sort((a, b) => a.path.length - b.path.length)) {
    const count = start.path.length;
    const least = count + planning(count);
    const isWorth = wishes.some(({ style, kinds }, i) =>
      (style === 'short' ? priceOf(style, least, count) : least + known(start, kinds)) < (best[i]?.price ?? Infinity));
    if (!isWorth) continue;
    PYRAMINX_HOLDS.forEach(({ goes, turns }, hold) => {
      if (goes[start.top] !== U) return;
      const first = start.path.map(({ corner, way }) => CORNERS[goes[corner]] + way);
      const state = textOf(heldAs(start.state, hold));
      // Between two that are the same, the way it was scrambled is the easier one to begin in.
      const beats = pyraminxEffort(first) + planning(count) + turns.length * 0.2;
      // Two turns of one corner in a row are one turn, which would belong to neither step.
      const isApart = ({ insert }: Ending) => insert?.moves[0][0] !== first.at(-1)?.[0];
      const after = start.isLayer ? layers(state) : fours(state).filter(isApart);
      wishes.forEach(({ style, kinds }, i) => {
        if (start.isLayer && style === 'next') return;
        // Whoever goes on from a V does not look for the whole side, unless it is as good as there.
        if (start.isLayer && style === 'easy' && !kinds.includes('layer') && count > QUICK_LAYER) return;
        const allowed = start.isLayer ? after : after.filter(({ kind }) => kinds.includes(kind));
        for (const rest of style === 'short' ? allowed : likely(allowed)) {
          const price = style === 'short' ? priceOf(style, beats + rest.beats, count + rest.turns) : beats + known(start, kinds) + LUCK * rest.beats;
          if (price < (best[i]?.price ?? Infinity)) best[i] = { ...rest, price, hold, start, first };
        }
      });
    });
  }

  if (!best[0]) {
    // Without the cases it takes, the whole side first always works.
    if (knowsBack) return solvePyraminx({ event: 'pyram', cube, colours, sets: sets.filter((set) => set !== 'pyraminx-l3e'), unknown });
    if (unknown.length > 0) return solvePyraminx({ event: 'pyram', cube, colours, sets, unknown: [] });
    throw new Error('No solution was found for this Pyraminx');
  }
  const plans = best.map((found, i) => found && planOf(found, wishes[i].style, tips, shortest, knowsBack ? 'pyraminx-l4e' : 'pyraminx-l3e'));
  if (plans[1] && plans[1].turns >= plans[0]!.turns) plans[1] = undefined;
  const seen = new Set<string>();
  return {
    plans: plans.filter((plan): plan is Plan => {
      if (!plan) return false;
      const key = `${plan.hold} ${plan.steps.map(({ moves }) => moves.join(' ')).join(' ')}`;
      return !seen.has(key) && Boolean(seen.add(key));
    }),
  };
}

const SOLVED_KEY = keyOf(HOME);
const textOf = (state: State) => String.fromCharCode(...state);
const stateOf = (text: string): State => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
const SPUN = new Map(SPINS.filter(Boolean).map((spin) => [spin, { turn: moveOf(spin), back: undone(moveOf(spin)) }]));
/** The same state after turning the whole puzzle round. */
const spun = (state: State, spin: string) => {
  const { turn, back } = SPUN.get(spin)!;
  return after(after(back, state), turn);
};

function planOf({ hold, start, first, insert, spin, way, price }: Found, style: Style, tips: readonly { corner: number; way: string }[], shortest: readonly number[], fresh: PyraminxList): Plan {
  const { goes } = PYRAMINX_HOLDS[hold];
  const steps: PlanStep[] = [];
  if (tips.length > 0) {
    const moves = tips.map(({ corner, way }) => ({ corner: goes[corner], way })).sort((a, b) => a.corner - b.corner).map(({ corner, way }) => CORNERS[corner].toLowerCase() + way);
    steps.push({ id: 'tips', part: -1, name: 'Tips', moves, facts: {}, cost: pyraminxEffort(moves) });
  }
  const { top, state, isLayer } = start;
  if (first.length > 0) {
    const edges = edgesUnder[top].filter(([place]) => state[place] === place).map((places) => places.map(colourOf).sort((a, b) => Number(b === SIDE_COLOURS[top]) - Number(a === SIDE_COLOURS[top])));
    const facts: Facts = { shortest: shortest[top], edges };
    steps.push({ id: 'v', part: 0, name: isLayer ? 'Layer' : 'V', moves: first, facts });
  }
  if (insert) {
    const { slot, from, isStuck } = insert;
    const place = EDGES.findIndex((places) => places.includes(from));
    // As they are on the puzzle, with the side underneath first.
    const colours = (slot === 'back' ? BACK : SLOTS[slot]).map((place) => colourOf(HOLD_MOVES[hold][place])).sort((a) => (a === SIDE_COLOURS[start.top] ? -1 : 1));
    steps.push({
      id: 'edge', part: 1, name: 'Edge', moves: insert.moves, colours,
      facts: { edge: { where: SPOT_NAMES[place], hidden: place === 2 || place > 3 }, slot: slot === 'back' ? slot : SLOT_NAMES[slot], stuck: isStuck },
    });
  }
  if (way) {
    steps.push({
      id: 'll', part: way.list === 'pyraminx-l4e' ? 3 : 2, name: !way.name ? 'AUF' : way.list === 'pyraminx-l4e' ? 'Last four edges' : 'Last three edges',
      moves: [...spin, ...way.moves], facts: {}, ...(way.name && { set: way.list, caseName: way.name, caseId: caseId(way.list, way.name) }),
    });
  }
  const all = steps.flatMap(({ moves }) => moves);
  return {
    style, hold, bottom: SIDE_COLOURS[top], steps, turns: all.filter((move) => move[0] !== 'y').length, rotations: spin.length,
    beats: steps.reduce((sum, { moves }) => sum + pyraminxEffort(moves), 0), price, fresh: style === 'next' ? [fresh] : [],
  };
}
