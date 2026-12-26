import { HOLDS, type Stickers } from '../core/cube3';
import { CORNER_AT, carried, parseSkewb, SKEWB, SKEWB_CORNERS, SKEWB_SPOTS, skewbSource, writtenOut } from '../core/skewb';
import { isRotation, onceEach, split } from './cube';
import { priceOf } from './judge';
import { caseId, casesOf, type SkewbList } from './lists';
import type { Answer, Plan, PlanStep, Question, Style } from './plan';
import { nextSets, type SetId } from './sets';

/*
 * Solves a Skewb the way people do: all of one side with the colours round it, then what is left on top. That
 * is one algorithm for the top and one for the centres round the side, or for those who know them one for
 * everything. Every way to do the first side in few turns is looked at, held in whichever way it turns best.
 */

/** For each of the 30 places, the sticker that is there, told by the place it belongs to. */
type State = Uint8Array;
const HOME: State = Uint8Array.from({ length: 30 }, (_, i) => i);
function after(state: State, moves: State): State {
  const result = new Uint8Array(30);
  for (let i = 0; i < 30; i++) result[i] = state[moves[i]];
  return result;
}
const undone = (moves: State): State => {
  const result = new Uint8Array(30);
  moves.forEach((place, i) => (result[place] = i));
  return result;
};
const moveOf = onceEach((token: string): State => parseSkewb(token).map(skewbSource).reduce(after, HOME));
const doing = (moves: readonly string[]) => moves.reduce((state, move) => after(state, moveOf(move)), HOME);
const isSolved = (state: State) => state.every((sticker, place) => sticker === place);
const sideOf = (sticker: number) => Math.floor(sticker / 5);
const textOf = (state: State) => String.fromCharCode(...state);

/** The places of each corner, and of the one at the front, top and right, which tells how the puzzle is held. */
const CORNER_PLACES = CORNER_AT.map((at) => SKEWB_SPOTS.flatMap((spot, i) => (i % 5 > 0 && spot.at.join() === at.join() ? [i] : [])));
const [FIXED] = CORNER_PLACES;
const [UP, DOWN] = [0, 3];

/** All the ways to hold it: the turns that lead there, and where each corner and side goes. */
const HELD = HOLDS.map(({ name }) => {
  const turns = split(name);
  const does = doing(turns);
  return {
    turns, does, back: undone(does),
    corner: CORNER_AT.map((at) => {
      const to = turns.flatMap(parseSkewb).reduce((v, turn) => carried(turn, v), at).join();
      return CORNER_AT.findIndex((other) => other.join() === to);
    }),
  };
});
const holdOf = new Map(HELD.map(({ does }, i) => [textOf(does), i]));
/** The way it is held after one turn of the whole puzzle and another. */
const both = HELD.map(({ does }) => HELD.map((other) => holdOf.get(textOf(after(does, other.does)))!));
/** Everything named by where it is once it is held another way. */
const heldAs = (state: State, hold: number) => after(after(HELD[hold].back, state), HELD[hold].does);

/** For each corner and way, how it is held once the other half has been turned instead of this one. */
const INSTEAD = CORNER_AT.map((_, axis) => ([1, -1] as const).map((way) => {
  const whole = Uint8Array.from(SKEWB_SPOTS, ({ at, normal }) => {
    const [to, faces] = [at, normal].map((v) => carried({ axis, way }, v).join());
    return SKEWB_SPOTS.findIndex((spot) => spot.at.join() === to && spot.normal.join() === faces);
  });
  return holdOf.get(textOf(undone(whole)))!;
}));

/** Tells stickers of one colour apart. Null when the colours cannot belong to a Skewb. */
function fromColours(colours: Stickers): State | null {
  if (colours.length !== 30) return null;
  const state = HOME.slice();
  const named = (stickers: Stickers, places: readonly number[]) => places.map((place) => stickers[place]);
  for (const places of CORNER_PLACES) {
    const own = named(colours, places);
    const from = CORNER_PLACES.find((other) => named(SKEWB, other).toSorted().join() === own.toSorted().join());
    if (!from) return null;
    places.forEach((place, i) => (state[place] = from.find((home) => SKEWB[home] === own[i])!));
  }
  for (let side = 0; side < 6; side++) state[side * 5] = colours[side * 5] * 5;
  return new Set(state).size === 30 ? state : null;
}

/** How it is held, and the same puzzle with the corner at the front, top and right at home. That one stays there in four of the turns. */
export function uprightSkewb(colours: Stickers): { hold: number; state: Uint8Array } | null {
  const held = fromColours(colours);
  if (!held) return null;
  const hold = HELD.findIndex(({ back }) => FIXED.every((place) => held[back[place]] === place));
  return { hold, state: after(held, HELD[hold].back) };
}
/** Colours of the sides that are done with everything round them, on a puzzle that is upright. */
export const layersOf = (state: Uint8Array): number[] =>
  [0, 1, 2, 3, 4, 5].filter((side) => [0, 1, 2, 3, 4].every((n) => state[side * 5 + n] === side * 5 + n));

/** Beats of a turn. Both hands reach the corners at the back, and the ones in front are for the hammers. */
const BEATS: Record<string, number> = { R: 1, r: 1, B: 1.1, b: 1.15, F: 1.25, L: 1.6, l: 1.75, f: 1.8 };
/** Four turns that everybody has in their hands. */
const HAMMER_BEATS = 3.1;
const HAMMERS = ["R' F R F'", "F R' F' R"];
const SPIN_BEATS = 1.7;

/** The beats a list of moves takes. */
export function skewbEffort(moves: readonly string[]): number {
  let beats = 0;
  for (let i = 0; i < moves.length; i++) {
    if (HAMMERS.includes(moves.slice(i, i + 4).join(' '))) {
      beats += HAMMER_BEATS;
      i += 3;
    } else beats += isRotation(moves[i]) ? (isRotation(moves[i - 1] ?? '') ? 0.5 : 1) * SPIN_BEATS : BEATS[moves[i][0]];
  }
  return beats;
}

/** Seeing what there is to do, in beats. The centres round the side cannot all be seen at once. */
export const SKEWB_LOOK = { top: 2, centres: 2.2, all: 4.6 };
/** The first side is planned before the clock starts, and each turn more is harder to hold in mind than the one before. */
export const planningSkewb = (turns: number) => 0.35 * (turns * (turns + 1)) / 2;

interface Way {
  moves: string[];
  /** The same with the hammers by their letters. */
  short: string;
  does: State;
  beats: number;
  list: SkewbList;
  name: string;
}

const isBelowDone = (state: State) => [15, 16, 17, 18, 19].every((place) => state[place] === place);
/** The same puzzle with the side underneath at home. Null if it is not done. */
function settled(state: State): State | null {
  for (const { does } of HELD) {
    const named = after(does, state);
    if (isBelowDone(named)) return named;
  }
  return null;
}
/** What tells the cases for the top apart: where its colour is. */
const topKey = (state: State) => Array.from(state, (sticker) => (sideOf(sticker) === UP ? 1 : 0)).join('');

/** Every way to do the algorithms of a list, by the state they are for, with the side that is done underneath. */
const waysOf = onceEach((kind: 'top' | 'centres' | 'skewb-advanced' | 'skewb-ns') => {
  const table = new Map<string, Way>();
  const isHalf = kind === 'top' || kind === 'centres';
  const list = isHalf ? 'skewb-intermediate' : kind;
  for (const { name, group, algs } of casesOf(list)) {
    if (isHalf && group.startsWith('OLL') !== (kind === 'top')) continue;
    const alg = split(algs[0]);
    const lead = alg.findIndex((move) => !isRotation(move));
    const rest = alg.slice(lead);
    const moves = writtenOut(rest);
    const does = doing(moves);
    for (const { turns, does: held } of HELD) {
      const all = after(held, does);
      const before = settled(undone(all));
      if (!before) continue;
      const way: Way = { moves: [...turns, ...moves], short: rest.some((move) => 'SH'.includes(move[0])) ? [...turns, ...rest].join(' ') : '', does: all, beats: skewbEffort([...turns, ...moves]), list, name };
      const key = kind === 'top' ? topKey(before) : textOf(before);
      const old = table.get(key);
      if (!old || way.beats < old.beats) table.set(key, way);
    }
  }
  return table;
});

/** What can come after the first side. */
interface Ending {
  ways: Way[];
  beats: number;
  turns: number;
}
const turnsIn = (moves: readonly string[]) => moves.filter((move) => !isRotation(move)).length;
const endingOf = (ways: Way[], look: number): Ending => ({ ways, beats: look + ways.reduce((sum, { beats }) => sum + beats, 0), turns: ways.reduce((sum, { moves }) => sum + turnsIn(moves), 0) });

/** The top and then the centres. */
function inTwo(state: State, unknown: readonly string[]): Ending | null {
  const isOpen = (way?: Way): way is Way => way !== undefined && !unknown.includes(caseId(way.list, way.name));
  const isFlat = [0, 1, 2, 3, 4].every((place) => sideOf(state[place]) === UP);
  const top = isFlat ? undefined : waysOf('top').get(topKey(state));
  if (!isFlat && !isOpen(top)) return null;
  const left = top ? settled(after(state, top.does))! : state;
  if (isSolved(left)) return endingOf(top ? [top] : [], top ? SKEWB_LOOK.top : 0);
  const centres = waysOf('centres').get(textOf(left));
  if (!isOpen(centres)) return null;
  return endingOf([...(top ? [top] : []), centres], (top ? SKEWB_LOOK.top : 0) + SKEWB_LOOK.centres);
}
function endings(state: State, sets: ReadonlySet<SetId>, unknown: readonly string[]): Ending[] {
  if (isSolved(state)) return [endingOf([], 0)];
  const two = inTwo(state, unknown);
  return [
    ...(two ? [two] : []),
    ...(['skewb-advanced', 'skewb-ns'] as const).flatMap((list) => {
      const way = sets.has(list) ? waysOf(list).get(textOf(state)) : undefined;
      return way && !unknown.includes(caseId(list, way.name)) ? [endingOf([way], SKEWB_LOOK.all)] : [];
    }),
  ];
}

/** The four turns that leave the corner at the front, top and right alone, by the corner they are about. */
const MOVES = [2, 5, 6, 7].flatMap((corner) => ([1, -1] as const).map((way) => ({ corner, way, does: skewbSource({ axis: corner, way }) })));
/** The corner across from each. Turning about it does the same, with the puzzle held another way afterwards. */
const ACROSS = CORNER_AT.map((at) => CORNER_AT.findIndex((other) => other.every((n, i) => n === -at[i])));

/** For each side, how many turns it is from being done, by where its five stickers are. */
const distances = onceEach((side: number) => {
  const own = [0, 1, 2, 3, 4].map((n) => side * 5 + n);
  const far = new Map([[String.fromCharCode(...own), 0]]);
  // Where each sticker goes with each turn.
  const goes = MOVES.map(({ does }) => undone(does));
  let edge = [own];
  for (let depth = 1; edge.length > 0; depth++) {
    edge = edge.flatMap((places) => goes.flatMap((to) => {
      const next = places.map((place) => to[place]);
      const key = String.fromCharCode(...next);
      return far.has(key) ? [] : [(far.set(key, depth), next)];
    }));
  }
  return far;
});
function farFrom(state: State, side: number): number {
  const places = [0, 0, 0, 0, 0];
  for (let i = 0; i < 30; i++) if (sideOf(state[i]) === side) places[state[i] - side * 5] = i;
  return distances(side).get(String.fromCharCode(...places))!;
}

interface Start {
  side: number;
  path: (typeof MOVES)[number][];
  state: State;
}
function startsFrom(state: State, side: number, longest: number): Start[] {
  const starts: Start[] = [];
  const path: Start['path'] = [];
  const go = (now: State, last: number, left: number) => {
    const far = farFrom(now, side);
    if (far > left) return;
    // What comes after it is done is something else.
    if (far === 0) return void starts.push({ side, path: path.slice(), state: now });
    for (const move of MOVES) {
      if (move.corner === last) continue;
      path.push(move);
      go(after(now, move.does), move.corner, left - 1);
      path.pop();
    }
  };
  go(state, -1, longest);
  return starts;
}

/** The easiest way to turn a path that ends with its side underneath, for each way of holding it then. `from` is how it is held now. */
function written({ path, side }: Start, from: number): { moves: string[]; hold: number; end: number; beats: number }[] {
  interface Best { beats: number; moves: string[]; hold: number }
  let bests: (Best | undefined)[] = [];
  HELD.forEach(({ turns }, hold) => (bests[both[from][hold]] = { beats: 0.2 * turns.length, moves: [], hold }));
  for (const { corner, way } of path) {
    const next: typeof bests = [];
    bests.forEach((best, held) => {
      if (!best) return;
      for (const own of [corner, ACROSS[corner]]) {
        const at = HELD[held].corner[own];
        const to = own === corner ? held : both[held][INSTEAD[at][way === 1 ? 0 : 1]];
        const beats = best.beats + BEATS[SKEWB_CORNERS[at]];
        if (beats < (next[to]?.beats ?? Infinity)) next[to] = { ...best, beats, moves: [...best.moves, SKEWB_CORNERS[at] + (way === 1 ? '' : "'")] };
      }
    });
    bests = next;
  }
  return bests.flatMap((best, end) => (best && HELD[end].does[DOWN * 5] === side * 5 ? [{ ...best, end }] : []));
}

/** More turns than the shortest way that are worth a look, and ways to do one side that are looked at closely. */
const LONGER = 1;
/** Nobody can see from the start what will be left at the end, so an easy end counts only this much. */
const LUCK = 0.35;

interface Found {
  price: number;
  start: Start;
  way: ReturnType<typeof written>[number];
  ending: Ending;
}

export function solveSkewb({ cube, colours, sets, unknown }: Question): Answer {
  const upright = uprightSkewb(cube);
  if (!upright) throw new Error('No Skewb looks like this');
  const { hold: from, state } = upright;
  if (isSolved(state)) return { plans: [] };

  const starts = colours.flatMap((side) => startsFrom(state, side, farFrom(state, side) + (layersOf(state).includes(side) ? 0 : LONGER)));
  const fresh = nextSets('skewb', sets);
  const wishes: { style: Style; own: ReadonlySet<SetId> }[] = [{ style: 'easy', own: new Set(sets) }, { style: 'short', own: new Set(sets) }];
  if (fresh.length > 0) wishes.push({ style: 'next', own: new Set([...sets, ...fresh]) });
  const best: (Found | undefined)[] = wishes.map(() => undefined);
  const ends = wishes.map(({ own, style }) => onceEach((key: string) => {
    const all = endings(Uint8Array.from(key, (letter) => letter.charCodeAt(0)), own, unknown);
    // The next level is there to show what is new.
    return style === 'next' ? all.filter(({ ways }) => ways.some(({ list }) => fresh.includes(list))) : all;
  }));
  for (const start of starts) {
    const count = start.path.length;
    for (const way of written(start, from)) {
      const key = textOf(heldAs(start.state, way.end));
      const beats = way.beats + planningSkewb(count);
      wishes.forEach(({ style }, i) => {
        for (const ending of ends[i](key)) {
          const [first] = ending.ways;
          // Two turns about one corner in a row are one turn, which would belong to neither step.
          if (first && first.moves[0][0] === way.moves.at(-1)?.[0]) continue;
          const price = style === 'short' ? priceOf(style, beats + ending.beats, count + ending.turns) : beats + LUCK * ending.beats;
          if (price < (best[i]?.price ?? Infinity)) best[i] = { price, start, way, ending };
        }
      });
    }
  }
  if (!best[0]) {
    if (unknown.length > 0) return solveSkewb({ event: 'skewb', cube, colours, sets, unknown: [] });
    throw new Error('No solution was found for this Skewb');
  }
  const plans = best.map((found, i) => found && planOf(found, wishes[i].style, farFrom(state, found.start.side), wishes[i].style === 'next' ? fresh : []));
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

function planOf({ price, start, way, ending }: Found, style: Style, shortest: number, fresh: SetId[]): Plan {
  const steps: PlanStep[] = [];
  if (way.moves.length > 0) steps.push({ id: 'layer', part: 0, name: 'Layer', moves: way.moves, facts: { shortest } });
  for (const { list, name, moves, short } of ending.ways) {
    const id = list !== 'skewb-intermediate' ? 'll' : name.includes('Perm') ? 'pll' : 'oll';
    steps.push({
      id, part: id === 'oll' ? 2 : 3, name: id === 'll' ? 'Top and centres' : id.toUpperCase(), moves, facts: short ? { hammers: short } : {},
      set: list, caseName: name, caseId: caseId(list, name),
    });
  }
  const all = steps.flatMap(({ moves }) => moves);
  return {
    style, hold: way.hold, bottom: start.side, steps, turns: turnsIn(all), rotations: all.length - turnsIn(all),
    beats: steps.reduce((sum, { moves }) => sum + skewbEffort(moves), 0), price, fresh,
  };
}

/** The colours before an algorithm, place by place, with the side that is done underneath. */
export function skewbCase(alg: string): number[] {
  const before = undone(doing(writtenOut(split(alg))));
  // Some cases on the page are held another way than the one before the algorithm.
  const held = HELD.map(({ back }) => settled(after(before, back))).find((state) => state !== null);
  return [...(held ?? before)].map(sideOf);
}

