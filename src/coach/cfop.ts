import { HOLDS, pieceAt, sourceOf } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import {
  after, countTurns, heldAs, HOME, joined, mirrored, moveOf, movesOf, once, onceEach, seen, SPIN_NAMES, SPINS, split, undone, uprightAfter,
  withoutSpins, type Cube,
} from './cube';
import { effort } from './fingers';
import { oncePerHands, turningHands } from './hands';
import { otherAlgs } from './oneHanded';
import {
  avoided, dislike, FROM_BEHIND, isHidden, LOOK, LOOK_KEYHOLE, LOOK_PAIR, LOOK_SKIP, LOST_SIGHT, LUCK, PLAN_PAIR, PLAN_TURN, priceOf, SAME_LAYER, SAME_PIECE, SEARCH, STUCK,
} from './judge';
import { caseId, casesOf } from './lists';
import type { Facts, Plan, PlanStep, Spot, Style } from './plan';
import type { SetId } from './sets';

/*
 * Solves a cube the way people do it with CFOP: cross, four pairs, last layer. Every cross of about the
 * shortest length is a beginning. From each, every known way of adding a pair leads on, and the most
 * promising positions are kept after each pair. The ones that finish are ranked by the whole solve, so an
 * awkward cross or an easy last layer counts. The cube is always seen as it lies in the hands, with the
 * cross underneath.
 */

const [U, R, F, D, L, B] = [...FACES].map((_, i) => i);
const onFace = (places: number[], face: number) => places.find((place) => Math.floor(place / 9) === face)!;
const ALL = [0, 1, 2, 3];

/** Slots in the order a turn of the cube about y takes them. */
export const SLOT_FACES = [[F, R], [F, L], [B, L], [B, R]];
const SLOT_NAMES = ['front right', 'front left', 'back left', 'back right'];
/** One sticker of the corner and one of the edge tell where both are and how they are twisted. */
export const SLOTS = SLOT_FACES.map(([a, b]) => ({ corner: onFace(pieceAt(D, a, b), D), edge: onFace(pieceAt(a, b), a) }));
const CROSS = [F, R, B, L].map((side) => onFace(pieceAt(D, side), D));

/** Which slot a place lies in, or -1. */
const slotAt = SAME_PIECE.map((places) =>
  SLOTS.findIndex(({ corner, edge }) => places.includes(corner) || places.includes(edge)),
);

export const hasCross = (cube: Cube) => CROSS.every((place) => cube[place] === place);
const hasPair = (cube: Cube, slot: number) =>
  cube[SLOTS[slot].corner] === SLOTS[slot].corner && cube[SLOTS[slot].edge] === SLOTS[slot].edge;
export const openSlots = (cube: Cube) => ALL.filter((slot) => !hasPair(cube, slot));

const AUF = ['', 'U', 'U2', "U'"];
const AUF_MOVES = AUF.map((name) => (name ? moveOf(name) : HOME));
const withAuf = (turns: number, moves: readonly string[]) => (turns ? joined([AUF[turns]], moves) : moves.slice());

interface Way {
  moves: string[];
  does: Cube;
  /** What turning it costs, with something added for turns people dislike. */
  beats: number;
  turns: number;
  /** For a way to add a pair, the slot it fills. */
  slot: number;
  set?: SetId;
  name?: string;
  /** The part of the beats that is for turns avoided while adding pairs. */
  awkward?: number;
  /** For a keyhole: the slot that has to be open, and the piece that is home already. */
  through?: number;
  home?: 'corner' | 'edge';
}
export const toil = (moves: readonly string[]) => effort(moves) + dislike(moves);
const wayOf = (moves: string[], slot = -1, does = movesOf(moves)): Way =>
  ({ moves, does, slot, beats: toil(moves), turns: countTurns(moves) });

/** The same for adding a pair, where some turns are avoided more. */
export const pairToil = (moves: readonly string[]) => toil(moves) + avoided(moves);
const SHORT_AVOIDS = 8;
const pairWayOf = (...given: Parameters<typeof wayOf>): Way => {
  const way = wayOf(...given);
  const awkward = avoided(way.moves);
  return { ...way, beats: way.beats + awkward, awkward };
};

function push<K, T>(map: Map<K, T[]>, key: K, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

/** Ends with the cube the way up it began. */
const upright = (moves: string[]): string[] => [...moves, ...uprightAfter(movesOf(moves)).names];

/* Pairs */

const pairKey = (corner: number, edge: number) => corner * 54 + edge;
const pairKeyOf = (cube: Cube, slot: number) => pairKey(cube.indexOf(SLOTS[slot].corner), cube.indexOf(SLOTS[slot].edge));
/** More ways than this for one place hardly ever make a better solve. */
const WAYS_KEPT = 6;
const WORTH_KNOWING = 4;

/** For each slot, the ways to fill it by where its two pieces are, easiest first. */
const pairWays = oncePerHands(() => {
  const algs = new Map<string, string[]>();
  for (const { algs: own } of casesOf('f2l')) {
    for (const alg of own) {
      const moves = withoutSpins(split(alg));
      if (!moves.every((name) => 'URFDLBurfdlb'.includes(name[0]))) continue;
      for (const version of [moves, mirrored(moves)]) algs.set(version.join(' '), version);
    }
  }
  const table = ALL.map(() => new Map<number, Way[]>());
  for (const alg of algs.values()) {
    for (const spin of ALL) {
      const turned = seen(alg, spin);
      for (const auf of alg[0][0] === 'U' ? [0] : ALL) {
        const moves = withAuf(auf, turned);
        const does = movesOf(moves);
        if (does[4] !== 4 || does[22] !== 22 || !hasCross(does)) continue;
        const [slot, ...others] = openSlots(does);
        if (slot === undefined || others.length > 0) continue;
        push(table[slot], pairKeyOf(undone(does), slot), pairWayOf(moves, slot, does));
      }
    }
  }
  for (const places of table) {
    for (const [key, ways] of places) {
      ways.sort((a, b) => a.beats - b.beats);
      const known = new Set<string>();
      places.set(key, ways.filter(({ does, beats }) => {
        const result = does.join();
        if (known.size === WAYS_KEPT || known.has(result) || beats > ways[0].beats + WORTH_KNOWING) return false;
        known.add(result);
        return true;
      }));
    }
  }
  return table;
});

/** What people call each case, by where the two pieces are for a pair that goes to the front right. */
const pairNames = once(() => {
  const names = new Map<number, string>();
  for (const { name, algs } of casesOf('f2l')) {
    const from = undone(movesOf(withoutSpins(split(algs[0]))));
    for (const auf of AUF_MOVES) names.set(pairKeyOf(after(from, auf), 0), name);
  }
  return names;
});

/** For each slot, ways to bring what is in it up to the top. */
const takeOuts = oncePerHands(() =>
  ALL.map((spin) =>
    ["R U R'", "R U' R'", "R U2 R'", "F' U F", "F' U' F", "F' U2 F"].map((alg) => pairWayOf(seen(split(alg), spin), spin)),
  ),
);

/** Short ways to put in a single piece at the front right. The last ones are for a corner with its bottom colour on top. */
const INSERTS = [
  "R U R'", "R U' R'", "R U2 R'", "F' U F", "F' U' F", "F' U2 F", "R' F R F'", "F R' F' R",
  "R U2 R' U' R U R'", "F' U2 F U F' U' F", "R U R' U' R U R'", "F' U' F U F' U' F",
];
const KEYHOLES_KEPT = 2;

/**
 * For each slot with one of its pieces home, the ways to put in the other alone. The bottom brings another
 * open slot along, so that nothing solved is in the way, and turns back afterwards.
 */
const keyholeWays = oncePerHands(() => {
  const table = ALL.map(() => new Map<number, Way[]>());
  for (const insert of INSERTS) {
    for (const spin of ALL) {
      const moves = seen(split(insert), spin);
      for (const [there, back] of [['D', "D'"], ['D2', 'D2'], ["D'", 'D']]) {
        for (const auf of ALL) {
          const starts = auf ? [[AUF[auf], there], [there, AUF[auf]]] : [[there]];
          const [way] = starts.map((start) => pairWayOf([...start, ...moves, back])).sort((a, b) => a.beats - b.beats);
          const slots = openSlots(way.does);
          if (!hasCross(way.does) || slots.length !== 2) continue;
          for (const slot of slots) {
            const from = undone(way.does);
            const [corner, edge] = [from.indexOf(SLOTS[slot].corner), from.indexOf(SLOTS[slot].edge)];
            const home = corner === SLOTS[slot].corner ? 'corner' : edge === SLOTS[slot].edge ? 'edge' : null;
            if (!home) continue;
            push(table[slot], pairKey(corner, edge), { ...way, slot, home, through: slots.find((other) => other !== slot)!, set: 'keyhole', name: 'Keyhole' });
          }
        }
      }
    }
  }
  for (const places of table) {
    for (const [key, ways] of places) {
      ways.sort((a, b) => a.beats - b.beats);
      places.set(key, ways.filter((way, i) => ways.slice(0, i).filter((other) => other.through === way.through).length < KEYHOLES_KEPT));
    }
  }
  return table;
});

/* The top layer */

const TOP_FACE = [...Array(9).keys()];
const TOP_PLACES = [...TOP_FACE, ...[F, L, B, R].flatMap((face) => [0, 1, 2].map((i) => face * 9 + i))];
const TOP_EDGES = [F, L, B, R].map((side) => onFace(pieceAt(U, side), U));
const TOP_CORNERS = SLOT_FACES.map(([a, b]) => onFace(pieceAt(U, a, b), U));
const isTop = (sticker: number) => sticker < 9;
const bits = (cube: Cube, places: readonly number[]) => places.map((place) => Number(isTop(cube[place]))).join('');

/** What an algorithm for the top brings about, and all it needs to know for that. */
const LOOKS = {
  /** Every edge the right way up. */
  edges: (cube: Cube) => bits(cube, TOP_EDGES),
  /** The whole face in one colour. */
  flat: (cube: Cube) => bits(cube, TOP_PLACES),
  /** The corners solved, but for a turn of the layer. */
  corners: (cube: Cube) => TOP_CORNERS.map((place) => cube[place]).join(),
  /** All of it solved. */
  done: (cube: Cube) => TOP_PLACES.map((place) => cube[place]).join(),
};
type Look = keyof typeof LOOKS;
/** Whether there is nothing left to do for it. The sides say something about a face that is not flat yet, not here. */
export const isLook = (cube: Cube, look: 'edges' | 'flat') =>
  (look === 'edges' ? TOP_EDGES : TOP_FACE).every((place) => isTop(cube[place]));

function topWays(set: Exclude<SetId, 'xcross' | 'keyhole' | 'ortega' | 'tcll'>, look: Look, wanted: (name: string) => boolean = () => true) {
  const table = new Map<string, Way>();
  const keyOf = LOOKS[look];
  const add = (moves: string[], name?: string) => {
    const own = wayOf(moves);
    for (const last of look === 'done' || look === 'corners' ? ALL : [0]) {
      const does = last ? after(own.does, AUF_MOVES[last]) : own.does;
      const key = keyOf(undone(does));
      const lined = look === 'done' && last ? joined(moves, [AUF[last]]) : moves;
      // Corners may be left a turn of the layer away, so nothing is added for that.
      const way = { ...own, does: look === 'done' ? does : own.does, moves: lined, beats: own.beats + lined.length - moves.length, turns: countTurns(lined), set, name };
      const old = table.get(key);
      if (!old || way.beats < old.beats) table.set(key, way);
    }
  };
  if (look === 'done' || look === 'corners') add([]);
  for (const { name, algs } of casesOf(set)) {
    if (!wanted(name)) continue;
    const alg = upright(split(algs[0]));
    for (const auf of ALL) add(withAuf(auf, alg), name);
  }
  if (turningHands() === 'both') return table;
  // What is good with one hand is often not what people do with two. A case goes by its name, whatever solves it.
  const names = new Map([...table].map(([key, { name }]) => [key, name]));
  for (const alg of otherAlgs(set)) {
    const does = movesOf(alg);
    if (!hasCross(does) || openSlots(does).length > 0) continue;
    const name = names.get(keyOf(undone(does)));
    if (name && wanted(name)) for (const auf of ALL) add(withAuf(auf, alg), name);
  }
  return table;
}

/** Whoever does not know the case does others until it is right. More than this many in a row is no longer a solution. */
const MOST_REPEATS = 3;

/** Algorithms somebody knows that together lead from here to where nothing is left to do for this look. */
function around(cube: Cube, table: ReadonlyMap<string, Way>, look: Look, known: readonly Way[]): Way[] | null {
  const seenBefore = new Set([LOOKS[look](cube)]);
  let edge = [{ cube, path: [] as Way[], beats: 0 }];
  for (let i = 0; i < MOST_REPEATS; i++) {
    const next: typeof edge = [];
    for (const at of edge) {
      for (const way of known) next.push({ cube: after(at.cube, way.does), path: [...at.path, way], beats: at.beats + way.beats });
    }
    next.sort((a, b) => a.beats - b.beats);
    const isOver = (at: Cube) => (look === 'edges' || look === 'flat' ? isLook(at, look) : table.get(LOOKS[look](at))?.name === undefined && table.has(LOOKS[look](at)));
    const found = next.find((at) => isOver(at.cube));
    if (found) return found.path;
    edge = next.filter((at) => {
      const key = LOOKS[look](at.cube);
      if (seenBefore.has(key)) return false;
      seenBefore.add(key);
      return true;
    });
  }
  return null;
}

const TOP = {
  edges: oncePerHands(() => topWays('2-look-oll', 'edges', (name) => name.endsWith('Edges'))),
  corners: oncePerHands(() => topWays('2-look-oll', 'flat', (name) => !name.endsWith('Edges'))),
  oll: oncePerHands(() => topWays('full-oll', 'flat')),
  coll: oncePerHands(() => topWays('coll', 'corners')),
  place: oncePerHands(() => topWays('2-look-pll', 'corners', (name) => name.endsWith('Swap'))),
  cycle: oncePerHands(() => topWays('2-look-pll', 'done', (name) => !name.endsWith('Swap'))),
  pll: oncePerHands(() => topWays('full-pll', 'done')),
  zbll: oncePerHands(() => topWays('zbll', 'done')),
};

/* The last pair, with a view to the top */

const LAST_PAIR_SETS = ['wv', 'sv', 'vls', 'zbls'] as const;
export type LastPairSet = (typeof LAST_PAIR_SETS)[number];
const slotPlaces = SLOTS.map(({ corner, edge }) => [...TOP_PLACES, ...SAME_PIECE[corner], ...SAME_PIECE[edge]]);
const slotEdgePlaces = slotPlaces.map((places) => places.filter((place) => SAME_PIECE[place].length === 2));
/** ZBLS looks only at the edges, the others at everything that will be on top. */
const lastPairKey = (cube: Cube, slot: number, set: LastPairSet) =>
  `${slot} ${pairKeyOf(cube, slot)} ${bits(cube, (set === 'zbls' ? slotEdgePlaces : slotPlaces)[slot])}`;

const lastPairTables = oncePerHands(() => onceEach((set: LastPairSet) => {
  const table = new Map<string, Way>();
  const own = casesOf(set).map(({ name, algs }) => ({ name, alg: upright(split(algs[0])) }));
  const others = turningHands() === 'both' ? [] : otherAlgs(set).map((alg) => ({ name: undefined, alg }));
  for (const { name: known, alg } of [...own, ...others]) {
    for (const version of [alg, mirrored(alg)]) {
      for (const auf of ALL) {
        const moves = withAuf(auf, version);
        const does = movesOf(moves);
        const [slot, ...others] = openSlots(does);
        if (!hasCross(does) || slot === undefined || others.length > 0) continue;
        const key = lastPairKey(undone(does), slot, set);
        const old = table.get(key);
        const name = known ?? old?.name;
        if (!name) continue;
        const way = { ...wayOf(moves, slot, does), set, name };
        if (!old || way.beats < old.beats) table.set(key, way);
      }
    }
  }
  return table;
}));
const lastPairWays = (set: LastPairSet) => lastPairTables()(set);

/** The case somebody has before the last pair, in a list that looks at the top as well. The cross is underneath. */
export function lastPairCase(cube: Cube, set: LastPairSet): string | undefined {
  const [slot, ...others] = openSlots(cube);
  return slot === undefined || others.length > 0 ? undefined : lastPairWays(set).get(lastPairKey(cube, slot, set))?.name;
}
/** The same for a list that looks at more of the top than its colour. */
export const wholeTopCase = (cube: Cube, set: 'coll' | 'zbll') => (set === 'coll' ? TOP.coll().get(LOOKS.corners(cube)) : TOP.zbll().get(LOOKS.done(cube)))?.name;

/* The cross */

const EDGE_PLACES = SAME_PIECE.flatMap((places, i) => (places.length === 2 ? [i] : []));
const edgeIndex = new Map(EDGE_PLACES.map((place, i) => [place, i]));
const FACE_MOVES = [...FACES].flatMap((face) => [face, `${face}2`, `${face}'`]);
/** Where each move takes the sticker at each edge place. */
const edgeMoves = once(() =>
  FACE_MOVES.map((name) => {
    const to = undone(moveOf(name));
    return Uint8Array.from(EDGE_PLACES, (place) => edgeIndex.get(to[place])!);
  }),
);

/** The fewest turns that solve the cross, for every place its four edges can be in. */
const crossDistance = once(() => {
  const distance = new Int8Array(24 ** 4).fill(-1);
  const home = CROSS.reduce((code, place) => code * 24 + edgeIndex.get(place)!, 0);
  distance[home] = 0;
  let edge = [home];
  for (let turns = 1; edge.length > 0; turns++) {
    const next: number[] = [];
    for (const code of edge) {
      const [a, b, c, d] = [Math.floor(code / 13824), Math.floor(code / 576) % 24, Math.floor(code / 24) % 24, code % 24];
      for (const to of edgeMoves()) {
        const reached = ((to[a] * 24 + to[b]) * 24 + to[c]) * 24 + to[d];
        if (distance[reached] >= 0) continue;
        distance[reached] = turns;
        next.push(reached);
      }
    }
    edge = next;
  }
  return distance;
});

/** Enough to choose from. Some positions have tens of thousands. */
const MOST_CROSSES = 6000;

/** Every way to solve the cross in at most `slack` turns more than needed, but no more than `most`. */
function crosses(cube: Cube, slack: number, most: number) {
  const distance = crossDistance();
  const moves = edgeMoves();
  const start = CROSS.map((sticker) => edgeIndex.get(cube.indexOf(sticker))!);
  const codeOf = (a: number, b: number, c: number, d: number) => ((a * 24 + b) * 24 + c) * 24 + d;
  const shortest = distance[codeOf(start[0], start[1], start[2], start[3])];
  const found: string[][] = [];
  const path: number[] = [];
  const go = (a: number, b: number, c: number, d: number, left: number) => {
    const needed = distance[codeOf(a, b, c, d)];
    if (needed > left || found.length >= MOST_CROSSES) return;
    if (needed === 0) return void found.push(path.map((move) => FACE_MOVES[move]));
    const last = path.length > 0 ? Math.floor(path[path.length - 1] / 3) : -1;
    for (let move = 0; move < 18; move++) {
      const face = Math.floor(move / 3);
      // Opposite faces in one order only, as the other is the same.
      if (face === last || (last >= 0 && face % 3 === last % 3 && face < last)) continue;
      const to = moves[move];
      path.push(move);
      go(to[a], to[b], to[c], to[d], left - 1);
      path.pop();
    }
  };
  // Short ones first, so that a limit cuts off the longest.
  const longest = shortest === 0 ? 0 : Math.max(shortest, Math.min(shortest + slack, most));
  go(start[0], start[1], start[2], start[3], longest);
  return { shortest, found };
}

/** Roughly how awkward each layer is, to choose which crosses to look at closely. */
const ROUGH: Record<string, number> = { U: 1, R: 1, F: 1.4, D: 1.35, L: 1.15, B: 2.2 };
const rough = (moves: readonly string[]) =>
  turningHands() === 'both' ? moves.reduce((sum, name) => sum + ROUGH[name[0]] + (name[1] === '2' ? 0.4 : 0), 0) : effort(moves);

/* The whole solve */

/** What a pair still missing is likely to cost, so that a cross that brings one along is judged fairly. */
const PAIR_BEATS = 10.5;
const PAIR_TURNS = 7.2;
/** What planning a cross takes. */
export const crossLook = (turns: number, extra: number, sets: ReadonlySet<SetId>) =>
  turns * PLAN_TURN + Math.max(0, extra) * PLAN_PAIR[sets.has('xcross') ? 'practised' : 'new'];
/** Turning the whole cube about y before a pair. */
export const SPIN_BEATS = 1.4 + LOST_SIGHT;

interface Route {
  cube: Cube;
  /** Turns about y since the first way of holding it. */
  spin: number;
  beats: number;
  turns: number;
  step?: PlanStep;
  before?: Route;
  /** Moves that brought out pieces for the next pair, whichever it will be. */
  lead?: string[];
}

export interface Search {
  /** With white on top and green in front. */
  cube: Cube;
  bottom: number;
  sets: ReadonlySet<SetId>;
  unknown: ReadonlySet<string>;
  style: Style;
  /** How the cube is held already, if it is. */
  hold?: number;
  /** How many crosses and how many positions to keep. */
  crosses: number;
  beam: number;
}

export const HOLD_MOVES = HOLDS.map(({ turns }) => turns.map(sourceOf).reduce(after, HOME));
const holdKeys = new Map(HOLD_MOVES.map((moves, i) => [moves.join(), i]));
const spunHold = (hold: number, spin: number) => holdKeys.get(after(HOLD_MOVES[hold], SPINS[spin]).join())!;

const hash = (cube: Cube) => {
  let a = 7;
  let b = 11;
  for (let i = 0; i < 54; i++) {
    a = Math.imul(a, 31) + cube[i];
    b = Math.imul(b, 37) ^ cube[i];
  }
  return (a >>> 0) * 2 ** 20 + ((b >>> 0) & 0xfffff);
};

const spotOf = (place: number): Spot => {
  const at = SAME_PIECE[place].map((p) => Math.floor(p / 9));
  const layer = at.includes(U) ? 'top' : at.includes(D) ? 'bottom' : 'middle';
  const side = [at.includes(F) ? 'front' : at.includes(B) ? 'back' : '', at.includes(R) ? 'right' : at.includes(L) ? 'left' : ''];
  return { where: `${layer} ${side.filter(Boolean).join(' ')}`, hidden: isHidden(place) };
};

function searcher(search: Search) {
  const { bottom, sets, unknown, style } = search;
  const knows = (way: Way | undefined): way is Way =>
    way !== undefined && !(way.set && way.name && unknown.has(caseId(way.set as 'pbl', way.name)));
  const pairOutlook = style === 'short' ? PAIR_TURNS + LOOK_PAIR * 0.12 : PAIR_BEATS;
  const worth = (route: Route, open: number) => priceOf(style, route.beats, route.turns) + open * pairOutlook;

  const isHeld = search.hold !== undefined && HOLDS[search.hold].faces[bottom] === D;
  const firstHold = isHeld ? search.hold! : HOLDS.findIndex(({ faces }) => faces[bottom] === D);
  const start = heldAs(search.cube, HOLD_MOVES[firstHold]);

  /** Colours of a slot as faces of the cube itself. */
  const slotColours = (slot: number, spin: number) => {
    const { faces } = HOLDS[spunHold(firstHold, spin)];
    return SLOT_FACES[slot].map((face) => faces.indexOf(face));
  };

  const beginnings = (): Route[] => {
    const wantsPairs = sets.has('xcross');
    const { shortest, found } = crosses(start, wantsPairs ? 2 : 1, wantsPairs ? 8 : 9);
    const openAtStart = openSlots(start).length;
    const looked = found.map((moves) => {
      const does = movesOf(moves);
      const cube = after(start, does);
      return { moves, cube, extra: openAtStart - openSlots(cube).length };
    });
    const options = looked.flatMap(({ moves, cube, extra }) =>
      ALL.map((spin) => {
        const turned = seen(moves, spin);
        return { moves: turned, cube, extra, spin, guess: rough(turned) - extra * PAIR_BEATS };
      }),
    );
    options.sort((a, b) => a.guess - b.guess);
    // Close looks take time, and the rough one is right about most.
    const routes = options.slice(0, search.crosses * 4).map(({ moves, cube, extra, spin }): Route => {
      const whole = isHeld && spin ? [SPIN_NAMES[spin], ...moves] : moves;
      const facts: Facts = { shortest, extra };
      const beats = toil(whole) + crossLook(moves.length, extra, sets);
      const step: PlanStep = { id: 'cross', part: 0, name: extra > 0 ? 'X-cross' : 'Cross', moves: whole, facts, cost: beats };
      return {
        cube: spin ? heldAs(cube, SPINS[spin]) : cube,
        spin,
        beats,
        turns: moves.length,
        step: whole.length > 0 ? step : undefined,
      };
    });
    return routes.sort((a, b) => worth(a, openSlots(a.cube).length) - worth(b, openSlots(b.cube).length)).slice(0, search.crosses);
  };

  interface Option {
    from: Route;
    spin: number;
    way: Way;
    out?: Way;
    beats: number;
    turns: number;
    price: number;
    corner: number;
    edge: number;
  }

  /** Every way to add one pair to this position. */
  const optionsFor = (from: Route): Option[] => {
    const options: Option[] = [];
    const open = openSlots(from.cube).length;
    for (const spin of open === 1 ? ALL : [0, 1, 3]) {
      const held = spin ? heldAs(from.cube, SPINS[spin]) : from.cube;
      const at = undone(held);
      const seenAt = undone(from.cube);
      const spinBeats = spin === 0 ? 0 : spin === 2 ? SPIN_BEATS + 0.6 : SPIN_BEATS;
      const slots = openSlots(held);
      const layer = spin ? '' : from.step?.moves.at(-1)?.[0];
      for (const slot of slots) {
        const [corner, edge] = [at[SLOTS[slot].corner], at[SLOTS[slot].edge]];
        // The same pair as it lay before the cube was turned.
        const before = SLOTS[(slot + 4 - spin) % 4];
        const [cornerBefore, edgeBefore] = [seenAt[before.corner], seenAt[before.edge]];
        const look = LOOK_PAIR + SEARCH[cornerBefore] + SEARCH[edgeBefore] + spinBeats;
        const add = (way: Way, extra = look, out?: Way) => {
          const isSame = (out ?? way).moves[0][0] === layer;
          // Two quarter turns that meet become a half turn.
          const meets = out && out.moves.at(-1)![0] === way.moves[0][0] ? avoided(joined(out.moves, way.moves)) - avoided(out.moves) - avoided(way.moves) : 0;
          // The shortest way hardly looks at beats, but one turn less is no reason for these either.
          const awkward = style === 'short' ? SHORT_AVOIDS * ((way.awkward ?? 0) + (out?.awkward ?? 0) + Math.max(0, meets)) : 0;
          const beats = from.beats + extra + way.beats + (out ? out.beats + STUCK + Math.max(0, meets) : 0) + awkward + (isSame ? SAME_LAYER : 0);
          const turns = from.turns + way.turns + (out?.turns ?? 0);
          options.push({ from, spin, way, out, beats, turns, price: priceOf(style, beats, turns), corner: cornerBefore, edge: edgeBefore });
        };
        const ways = pairWays()[slot].get(pairKey(corner, edge));
        ways?.forEach((way) => add(way));
        if (sets.has('keyhole')) {
          for (const way of keyholeWays()[slot].get(pairKey(corner, edge)) ?? []) if (slots.includes(way.through!)) add(way, look + LOOK_KEYHOLE);
        }
        if (open === 1) {
          // Some of these fill a slot at the back. The case is still known in front, before the cube is turned.
          const isBehind = slot > 1 && (slot + 4 - spin) % 4 > 1;
          for (const set of LAST_PAIR_SETS) {
            if (!sets.has(set)) continue;
            const way = lastPairWays(set).get(lastPairKey(held, slot, set));
            if (knows(way)) add(way, look - LOOK_PAIR + LOOK[set]! + (isBehind ? FROM_BEHIND : 0));
          }
        }
        if (ways) continue;
        // A piece sits in another slot, so that one is opened first.
        for (const other of new Set([slotAt[corner], slotAt[edge]])) {
          if (other < 0 || other === slot || !slots.includes(other)) continue;
          for (const out of takeOuts()[other]) {
            const to = undone(out.does);
            const now = pairWays()[slot].get(pairKey(to[corner], to[edge]));
            now?.slice(0, 3).forEach((way) => add(way, look, out));
          }
        }
      }
    }
    return options;
  };

  const take = ({ from, spin, way, out, beats, turns, corner, edge }: Option, cube: Cube): Route => {
    const moves = [...(spin ? [SPIN_NAMES[spin]] : []), ...joined(from.lead ?? [], out ? joined(out.moves, way.moves) : way.moves)];
    const total = (from.spin + spin) % 4;
    const at = undone(spin ? heldAs(from.cube, SPINS[spin]) : from.cube);
    const place = SLOTS[way.slot];
    // Named as if it went to the front right, which is how the list shows them.
    const name = way.name ?? pairNames().get(pairKey(SPINS_TO_FRONT[way.slot][at[place.corner]], SPINS_TO_FRONT[way.slot][at[place.edge]]));
    return {
      cube, spin: total, beats, turns, before: from,
      step: {
        id: 'pair', part: 1, name: 'Pair', moves, set: way.set, caseName: name,
        caseId: name && !way.home ? caseId((way.set as 'wv') ?? 'f2l', name) : undefined,
        colours: slotColours(way.slot, total), cost: beats - from.beats,
        facts: {
          corner: spotOf(corner), edge: spotOf(edge), slot: SLOT_NAMES[way.slot],
          keyhole: way.home && { home: way.home, through: SLOT_NAMES[way.through!] },
          stuck: out !== undefined || from.lead !== undefined, skips: way.set && isLook(cube, 'flat') ? 'oll' : undefined,
        },
      },
    };
  };

  /** Nothing can be added while every pair is split over two slots, so one slot is opened. */
  const opened = (from: Route): Route[] =>
    openSlots(from.cube).flatMap((slot) =>
      takeOuts()[slot].map((out) => ({
        ...from, cube: after(from.cube, out.does), beats: from.beats + out.beats, turns: from.turns + out.turns, lead: joined(from.lead ?? [], out.moves),
      })),
    );

  /** The easiest way to add each pair, for somebody whose cross is done. */
  const pairs = (): PlanStep[] => {
    const best = new Map<string, Option>();
    for (const option of optionsFor({ cube: start, spin: 0, beats: 0, turns: 0 })) {
      const key = slotColours(option.way.slot, option.spin).toSorted().join();
      if (option.beats < (best.get(key)?.beats ?? Infinity)) best.set(key, option);
    }
    return [...best.values()].map((option) => {
      let cube = option.spin ? heldAs(start, SPINS[option.spin]) : start;
      if (option.out) cube = after(cube, option.out.does);
      return take(option, after(cube, option.way.does)).step!;
    });
  };

  const solve = (): Plan | null => {
    let routes = beginnings();
    for (let open = 3; open >= 0; open--) {
      for (let tries = 0; tries < 3; tries++) {
        const ready = routes.filter((route) => openSlots(route.cube).length <= open);
        const options = routes.filter((route) => !ready.includes(route)).flatMap(optionsFor);
        if (ready.length === 0 && options.length === 0) {
          routes = routes.slice(0, 12).flatMap(opened);
          continue;
        }
        options.sort((a, b) => a.price - b.price);
        const next: { route: Route; price: number }[] = ready.map((route) => ({ route, price: worth(route, openSlots(route.cube).length) }));
        const known = new Set<number>();
        // The last look at the top is quick, and what is there differs a lot, so more are kept for it.
        const most = open === 0 ? search.beam * 2 : search.beam;
        let kept = 0;
        for (const option of options) {
          const { from, spin, way, out } = option;
          let cube = spin ? heldAs(from.cube, SPINS[spin]) : from.cube;
          if (out) cube = after(cube, out.does);
          cube = after(cube, way.does);
          const key = hash(cube);
          if (known.has(key)) continue;
          known.add(key);
          const route = take(option, cube);
          next.push({ route, price: worth(route, openSlots(cube).length) });
          if (++kept === most) break;
        }
        routes = next.sort((a, b) => a.price - b.price).slice(0, most).map(({ route }) => route);
        break;
      }
    }

    /* The last layer */

    interface End {
      beats: number;
      turns: number;
      steps: PlanStep[];
      cube: Cube;
    }
    const add = (end: End, way: Way | undefined, id: PlanStep['id'], name: string, look?: number): End[] => {
      if (!knows(way)) return [];
      if (way.moves.length === 0) return [{ ...end, cube: after(end.cube, way.does), beats: end.beats + LOOK_SKIP }];
      const step: PlanStep = {
        id: way.name ? id : 'pll', part: id === 'pll' ? 3 : 2, name: way.name ? name : 'AUF', set: way.name ? way.set : undefined, caseName: way.name,
        caseId: way.name && caseId(way.set as 'coll', way.name), moves: way.moves, facts: {},
        cost: way.beats + (way.name ? (look ?? LOOK[way.set!]!) : LOOK_SKIP),
      };
      return [{ cube: after(end.cube, way.does), beats: end.beats + step.cost!, turns: end.turns + way.turns, steps: [...end.steps, step] }];
    };
    /** One of the two looks everybody has, or more of it for somebody who does not know the case. */
    const detours = new Map<string, Way[] | null>();
    const addBasic = (end: End, of: 'edges' | 'corners' | 'place' | 'cycle', id: PlanStep['id'], name: string): End[] => {
      const table = TOP[of]();
      const look = ({ edges: 'edges', corners: 'flat', place: 'corners', cycle: 'done' } as const)[of];
      const key = LOOKS[look](end.cube);
      const way = table.get(key);
      if (!way || knows(way)) return add(end, way, id, name);
      const place = `${of} ${key}`;
      if (!detours.has(place)) {
        detours.set(place, around(end.cube, table, look, [...new Set(table.values())].filter((other) => other.name && knows(other))));
      }
      const detour = detours.get(place);
      if (!detour) return [];
      const all = detour.reduce<End[]>((ends, other) => ends.flatMap((at) => add(at, other, id, name)), [end]);
      // The sides may still have to be lined up.
      return of === 'cycle' ? all.flatMap((at) => add(at, table.get(LOOKS.done(at.cube)), id, name)) : all;
    };
    const twoLooks = (end: End): End[] =>
      addBasic(end, 'place', 'pll', 'PLL corners').flatMap((next) => addBasic(next, 'cycle', 'pll', 'PLL edges'));
    const ends = (route: Route): End[] => {
      const end: End = { cube: route.cube, beats: route.beats, turns: route.turns, steps: [] };
      const all: End[] = [];
      const flat = isLook(end.cube, 'flat');
      const oriented = isLook(end.cube, 'edges');
      const flattened: End[] = flat ? [{ ...end, beats: end.beats + LOOK_SKIP }] : [];
      if (!flat) {
        if (sets.has('full-oll')) flattened.push(...add(end, TOP.oll().get(LOOKS.flat(end.cube)), 'oll', 'OLL'));
        // Whoever knows the case in one look has no use for two.
        const crossed = flattened.length > 0 ? [] : oriented ? [end] : addBasic(end, 'edges', 'oll', 'OLL edges');
        for (const next of crossed) {
          if (isLook(next.cube, 'flat')) flattened.push(next);
          else flattened.push(...addBasic(next, 'corners', 'oll', 'OLL corners'));
        }
      }
      for (const next of flattened) {
        const placed = sets.has('full-pll') ? add(next, TOP.pll().get(LOOKS.done(next.cube)), 'pll', 'PLL') : [];
        all.push(...(placed.length > 0 ? placed : twoLooks(next)));
      }
      if (oriented && !flat) {
        if (sets.has('zbll')) all.push(...add(end, TOP.zbll().get(LOOKS.done(end.cube)), 'll', 'ZBLL'));
        if (sets.has('coll')) {
          for (const next of add(end, TOP.coll().get(LOOKS.corners(end.cube)), 'oll', 'COLL')) {
            all.push(...addBasic(next, 'cycle', 'pll', 'PLL'));
          }
        }
      }
      return all;
    };

    let best: { route: Route; end: End; price: number } | undefined;
    for (const route of routes) {
      if (openSlots(route.cube).length > 0 || !hasCross(route.cube)) continue;
      for (const end of ends(route)) {
        const price = style === 'short' ? priceOf(style, end.beats, end.turns) : route.beats + LUCK * (end.beats - route.beats);
        if (!best || price < best.price) best = { route, end, price };
      }
    }
    if (!best) return null;

    let steps = [...best.end.steps];
    for (let route: Route | undefined = best.route; route; route = route.before) if (route.step) steps.unshift(route.step);
    // Whoever wants few turns also wants those saved that two steps share. It blurs where a step ends.
    if (style === 'short') steps = withoutSeams(steps);
    let first: Route = best.route;
    while (first.before) first = first.before;
    return {
      style, bottom, hold: isHeld ? firstHold : spunHold(firstHold, first.spin), steps, fresh: [], ...totals(steps), price: best.price,
    };
  };
  return { solve, pairs };
}

export const solveCfop = (search: Search): Plan | null => searcher(search).solve();
/** The easiest way to each pair that can be added next. The cross is done, and `hold` has it underneath. */
export const pairsFrom = (search: Search): PlanStep[] => searcher(search).pairs();

/** Where each place comes to lie when the cube is turned so that a slot is in front on the right. */
const SPINS_TO_FRONT = ALL.map((slot) => undone(SPINS[(4 - slot) % 4]));

/** Turns of the same layer at the end of a step and the start of the next become one. */
function withoutSeams(steps: PlanStep[]): PlanStep[] {
  const result: PlanStep[] = [];
  for (const step of steps) {
    const last = result.at(-1);
    let moves = step.moves;
    while (last && last.moves.length > 0 && moves.length > 0 && last.moves.at(-1)![0] === moves[0][0]) {
      const seam = joined([last.moves.at(-1)!], [moves[0]]);
      last.moves = last.moves.slice(0, -1);
      moves = [...seam, ...moves.slice(1)];
      if (seam.length > 0) break;
    }
    result.push({ ...step, moves });
  }
  return result.filter(({ moves }) => moves.length > 0);
}

const totals = (steps: readonly PlanStep[]) => {
  const all = steps.flatMap(({ moves }) => moves);
  const turns = countTurns(all);
  return { turns, rotations: all.length - turns, beats: steps.reduce((sum, { moves }) => sum + effort(moves), 0) };
};
