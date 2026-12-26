import { HOLDS, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { applyAlg4, parseAlg4, SOLVED4, sourceOf4, SPOTS4 } from '../core/cube4';
import { once, onceEach, split } from './cube';

/*
 * Makes a 3x3 of a 4x4 the way most speedcubers do, which is called Yau: two opposite centres, three edges of
 * the cross, the other centres, the last edge of the cross, and then the other eight edges. Every step but the
 * last looks at so few pieces that the easiest way for each place they can be in fits in a table.
 */

/** The 24 stickers in the centres by colour, then the 24 edge halves by the place they belong to. */
type Small = Uint8Array;
const N = 24;

const faceOf = (sticker: number) => Math.floor(sticker / 16);
const isInner = (n: number) => Math.abs(n) === 1;
const CENTRES = SPOTS4.flatMap(({ at }, i) => (at.filter(isInner).length === 2 ? [i] : []));
/**
 * One sticker of each edge half. A half never lies the other way round in the same place, so following one
 * sticker round the cube meets each half once.
 */
const HALVES = (() => {
  const found = [SPOTS4.findIndex(({ at }) => at.filter(isInner).length === 1)];
  const sources = [...'URF'].flatMap((face) => [`${face}`, `2${face}`, `${face === 'U' ? 'D' : face === 'R' ? 'L' : 'B'}`]).map((move) => sourceOf4(parseAlg4(move)[0]));
  for (const place of found) for (const from of sources) if (!found.includes(from[place])) found.push(from[place]);
  return found.sort((a, b) => a - b);
})();
/** The other sticker of each. */
const BACKS = HALVES.map((sticker) => SPOTS4.findIndex(({ at }, i) => i !== sticker && at.every((n, axis) => n === SPOTS4[sticker].at[axis])));
/** The other half of the same edge. */
const TWIN = HALVES.map((sticker, i) => BACKS.findIndex((back, k) => k !== i && faceOf(back) === faceOf(sticker) && faceOf(HALVES[k]) === faceOf(BACKS[i])));
const byColours = new Map(HALVES.map((sticker, i) => [faceOf(sticker) * 6 + faceOf(BACKS[i]), i]));

const HOME: Small = Uint8Array.from({ length: 2 * N }, (_, i) => i);
function after(state: Small, moves: Small): Small {
  const result = new Uint8Array(2 * N);
  for (let i = 0; i < 2 * N; i++) result[i] = state[moves[i]];
  return result;
}
const moveOf = onceEach((token: string): Small => {
  const from = parseAlg4(token).map(sourceOf4).reduce((all, one) => one.map((place) => all[place]), Uint8Array.from({ length: 96 }, (_, i) => i));
  return Uint8Array.from([...CENTRES.map((place) => CENTRES.indexOf(from[place])), ...HALVES.map((place) => N + HALVES.indexOf(from[place]))]);
});
const doing = (moves: readonly string[]) => moves.reduce((state, move) => after(state, moveOf(move)), HOME);

/** Null when the colours cannot belong to a 4x4. */
function fromColours(stickers: Stickers): Small | null {
  const halves = HALVES.map((place, i) => byColours.get(stickers[place] * 6 + stickers[BACKS[i]]) ?? -1);
  if (new Set(halves).size !== N || halves.includes(-1)) return null;
  return Uint8Array.from([...CENTRES.map((place) => stickers[place]), ...halves]);
}

/** Beats of a quarter turn, and what a half turn takes more. */
const BEATS: Record<string, number> = { U: 0.9, R: 1, L: 1.2, F: 1.4, D: 1.5, B: 2.7, Rw: 1.25, Lw: 1.45, Uw: 1.3, Fw: 1.8, Dw: 1.7, Bw: 3, '3Rw': 1.7, x: 1.5, y: 1.6, z: 1.6 };
const HALF = 1.4;
export const beatsOf = (moves: readonly string[]) =>
  moves.reduce((sum, move) => sum + (BEATS[move.replace(/[2']/, (mark, at) => (at === 0 ? mark : ''))] ?? 1.4) * (move.endsWith('2') ? HALF : 1), 0);
const threeWays = (names: string) => names.split(' ').flatMap((name) => [name, `${name}'`, `${name}2`]);
const amountOf = (move: string) => (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1);
const nameOf = (move: string) => move.replace(/['2]$/, '');
const undo = (move: string) => (move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : `${move}'`);

/** One after the other, with turns of the same layers where they meet made one. */
function joined(first: readonly string[], second: readonly string[]): string[] {
  const last = first.at(-1);
  if (!last || second.length === 0 || nameOf(last) !== nameOf(second[0])) return [...first, ...second];
  const amount = (amountOf(last) + amountOf(second[0])) % 4;
  if (amount === 0) return joined(first.slice(0, -1), second.slice(1));
  return [...first.slice(0, -1), nameOf(last) + ['', '', '2', "'"][amount], ...second.slice(1)];
}

/** A few moves that are worth doing together. */
interface Chunk {
  moves: string[];
  does: Small;
  beats: number;
}
const chunkOf = (moves: string[], does = doing(moves)): Chunk => ({ moves, does, beats: beatsOf(moves) });

/** Keeps the easiest of all that do the same to the places that matter. */
function cheapest(chunks: Iterable<Chunk>, places: readonly number[]): Chunk[] {
  const best = new Map<string, Chunk>();
  for (const chunk of chunks) {
    let key = '';
    for (const place of places) key += String.fromCharCode(chunk.does[place]);
    const old = best.get(key);
    if (!old || chunk.beats < old.beats) best.set(key, chunk);
  }
  return [...best.values()];
}

/**
 * Every list of up to `longest` moves that `keeps` says leaves alone what is done already. One that goes on after
 * it did is two lists in a row, so it is not wanted here.
 */
function sequences(moves: readonly string[], longest: number, keeps: (does: Small) => boolean): Chunk[] {
  const found: Chunk[] = [];
  const path: string[] = [];
  const go = (state: Small) => {
    const isKept = path.length > 0 && keeps(state);
    if (isKept) found.push(chunkOf(path.slice(), state));
    if (isKept || path.length === longest) return;
    const last = path.at(-1);
    for (const move of moves) {
      // Two turns about the same axis next to each other can always be written another way.
      if (last && (nameOf(move) === nameOf(last) || (nameOf(move).at(-1) === 'w' && nameOf(last).at(-1) === 'w' && nameOf(move).replace(/[3w]/g, '') === nameOf(last).replace(/[3w]/g, '')))) continue;
      path.push(move);
      go(after(state, moveOf(move)));
      path.pop();
    }
  };
  go(HOME);
  return found;
}

/** Numbers every way some pieces can lie: as a set when they are alike, or one after the other. */
interface Marks {
  count: number;
  key: (places: ArrayLike<number>) => number;
}
const IN_ORDER: Marks = { count: N * N, key: (places) => places[0] * N + places[1] };
const choose = (n: number, k: number): number => (k === 0 ? 1 : n < k ? 0 : (choose(n - 1, k - 1) * n) / k);
const RANKS = [1, 2, 3, 4].map((k) => Int32Array.from({ length: N }, (_, n) => choose(n, k)));
/** Four of a kind. */
const ALIKE: Marks = {
  count: choose(N, 4),
  key: (places) => {
    let [a, b, c, d] = [places[0], places[1], places[2], places[3]];
    if (a > b) [a, b] = [b, a];
    if (c > d) [c, d] = [d, c];
    if (a > c) [a, c] = [c, a];
    if (b > d) [b, d] = [d, b];
    if (b > c) [b, c] = [c, b];
    return RANKS[0][a] + RANKS[1][b] + RANKS[2][c] + RANKS[3][d];
  },
};

/** The easiest way to bring some pieces home, for every place they can be in. */
interface Table {
  chunks: readonly Chunk[];
  beats: Float32Array;
  /** The chunk to begin with, and what is left then. */
  first: Int16Array;
  next: Int32Array;
}

/** `of` is where pieces of this kind begin in the state. */
function tableFor(marks: Marks, goal: readonly number[], of: number, chunks: readonly Chunk[]): Table {
  const table: Table = { chunks, beats: new Float32Array(marks.count).fill(Infinity), first: new Int16Array(marks.count).fill(-1), next: new Int32Array(marks.count) };
  const done = new Uint8Array(marks.count);
  const size = goal.length;
  const sources = chunks.map(({ does }) => does.slice(of, of + N).map((place) => place - of));
  const places = new Uint8Array(marks.count * size);
  const from = new Uint8Array(size);
  const home = marks.key(goal);
  table.beats[home] = 0;
  places.set(goal, home * size);
  // In order of effort, in steps of a tenth of a beat.
  const waiting: number[][] = [[home]];
  for (let at = 0; at < waiting.length; at++) {
    for (const key of waiting[at] ?? []) {
      if (done[key]) continue;
      done[key] = 1;
      for (let c = 0; c < chunks.length; c++) {
        for (let i = 0; i < size; i++) from[i] = sources[c][places[key * size + i]];
        const before = marks.key(from);
        const sum = table.beats[key] + chunks[c].beats;
        if (sum >= table.beats[before]) continue;
        table.beats[before] = sum;
        table.first[before] = c;
        table.next[before] = key;
        places.set(from, before * size);
        (waiting[Math.max(at + 1, Math.round(sum * 10))] ??= []).push(before);
      }
    }
  }
  return table;
}

/** Follows a table home. */
function wayFrom({ chunks, beats, first, next }: Table, start: number): Chunk | null {
  if (beats[start] === Infinity) return null;
  let moves: string[] = [];
  for (let key = start; first[key] >= 0; key = next[key]) moves = joined(moves, chunks[first[key]].moves);
  return chunkOf(moves);
}

const [U, R, F, D, L, B] = [...FACES].map((_, i) => i);
const centreOf = [...FACES].map((_, face) => CENTRES.flatMap((place, i) => (faceOf(place) === face ? [i] : [])));
const isWhole = (state: Small, face: number, does: readonly number[] = centreOf[face]) => does.every((place) => centreOf[face].includes(state[place]));
/** The places in all centres but these. */
const centresBut = (faces: readonly number[]) => centreOf.flatMap((places, face) => (faces.includes(face) ? [] : places));
const EDGE_PLACES = Array.from({ length: N }, (_, i) => N + i);
const placesOf = (state: Small, colour: number) => Array.from({ length: N }, (_, i) => i).filter((i) => state[i] === colour);

const OUTER = threeWays('U R F L D B');
const WIDE = threeWays('Uw Rw Fw Lw Dw Bw');

const firstCentre = once(() => tableFor(ALIKE, centreOf[D], 0, cheapest(sequences([...OUTER, ...WIDE], 1, () => true), centresBut([]))));
const secondCentre = once(() => tableFor(ALIKE, centreOf[U], 0, cheapest(sequences([...OUTER, ...WIDE], 3, (does) => isWhole(does, D)), centresBut([D]))));

/** The faces round the left one, in the order in which it turns. */
const ROUND = [U, F, D, B];
/** The places of the two halves in each slot of the left side: the one whose own sticker is on the left, and the other. */
const SLOTS = ROUND.map((face) => {
  const at = (a: readonly number[], b: readonly number[]) => HALVES.findIndex((sticker, i) => a.includes(faceOf(sticker)) && b.includes(faceOf(BACKS[i])));
  return [at([L], [face]), at([face], [L])];
});
const keepsSlots = (slots: readonly number[]) => (does: Small) => slots.every((slot) => SLOTS[slot].every((place) => does[N + place] === N + place));

/** Puts one edge of the cross in a slot on the left, with others in already. */
const crossTable = onceEach((key: string) => {
  const [kept, slot] = key.split('>');
  const slots = [...kept].map(Number);
  const moves = [...OUTER, ...threeWays('Rw')];
  return tableFor(IN_ORDER, SLOTS[Number(slot)], N, cheapest(sequences(moves, slots.length === 0 ? 1 : 3, keepsSlots(slots)), EDGE_PLACES));
});

/** Three edges of the cross are on the left with the open slot on top, and these turns leave them there. */
const FREE = threeWays('U Rw 3Rw');
const centreTable = onceEach((key: string) => {
  const [done, face] = key.split('>');
  const faces = [...done].map(Number);
  const longest = faces.length === 0 ? 1 : 5;
  return tableFor(ALIKE, centreOf[Number(face)], 0, cheapest(sequences(FREE, longest, (does) => faces.every((face) => isWhole(does, face))), centresBut([L, R, ...faces])));
});

const lastCrossTable = once(() => {
  const keeps = keepsSlots([1, 2, 3]);
  const isKept = (does: Small) => keeps(does) && centreOf.every((_, face) => isWhole(does, face));
  const inner = [OUTER, OUTER, OUTER].reduce<string[][][]>((lists, moves) => [...lists, lists.at(-1)!.flatMap((list) => moves.filter((move) => list.at(-1)?.[0] !== move[0]).map((move) => [...list, move]))], [[[]]])
    .slice(1).flat().map((moves) => chunkOf(moves));
  const around = threeWays('Uw Rw Fw Dw').flatMap((wide) => {
    const [first, last] = [moveOf(wide), moveOf(undo(wide))];
    return inner.flatMap(({ moves, does }) => {
      const all = after(after(first, does), last);
      return isKept(all) ? [chunkOf([wide, ...moves, undo(wide)], all)] : [];
    });
  });
  return tableFor(IN_ORDER, SLOTS[0], N, cheapest([...inner.filter(({ does }) => isKept(does)), ...around], EDGE_PLACES));
});

export interface ReduceStep {
  id: 'centre' | 'cross-edge' | 'centres' | 'edges';
  moves: string[];
  /** The colours of the centres or edges that are done in it. */
  colours: number[][];
  /** The upper half is still turned after it, so the centres are apart for now. */
  isTurned?: boolean;
}
interface Line {
  state: Small;
  beats: number;
  steps: ReduceStep[];
}
const goOn = ({ state, beats, steps }: Line, chunk: Chunk, step: Omit<ReduceStep, 'moves'>): Line => ({
  state: after(state, chunk.does), beats: beats + chunk.beats, steps: chunk.moves.length > 0 ? [...steps, { ...step, moves: chunk.moves }] : steps,
});

/** How many ways to go on with after each step. */
const KEPT = 14;
const halfOf = (state: Small, own: number, other: number) => state.indexOf(byColours.get(own * 6 + other)!, N) - N;

/** Three edges of the cross, on the left, in the right order round it. `ring` is what belongs on the faces round it. */
function threeEdges(line: Line, cross: number, ring: readonly number[]): { line: Line; offset: number; open: number }[] {
  let ways: { line: Line; offset: number | null; done: number[] }[] = [{ line, offset: null, done: [] }];
  for (let n = 0; n < 3; n++) {
    const next: typeof ways = [];
    for (const { line, offset, done } of ways) {
      for (let one = 0; one < 4; one++) {
        if (done.includes(one)) continue;
        for (let turn = 0; turn < 4; turn++) {
          const first = chunkOf(offset === null || turn === 0 ? [] : [['', 'L', 'L2', "L'"][turn]]);
          const state = after(line.state, first.does);
          const by = offset === null ? turn : (offset + turn) % 4;
          const kept = offset === null ? '' : done.map((other) => (other + by) % 4).sort().join('');
          const places = [halfOf(state, cross, ring[one]), halfOf(state, ring[one], cross)];
          const way = wayFrom(crossTable(`${kept}>${(one + by) % 4}`), IN_ORDER.key(places));
          if (!way) continue;
          const moves = joined(first.moves, way.moves);
          next.push({ line: goOn(line, chunkOf(moves), { id: 'cross-edge', colours: [[cross, ring[one]]] }), offset: by, done: [...done, one] });
        }
      }
    }
    ways = next.sort((a, b) => a.line.beats - b.line.beats).slice(0, KEPT * 2);
  }
  return ways.map(({ line, offset, done }) => ({ line, offset: offset!, open: [0, 1, 2, 3].find((one) => !done.includes(one))! }));
}

/** The other four centres, where they match the cross. The open slot comes to the top first. */
function fourCentres({ line, offset, open }: { line: Line; offset: number; open: number }, ring: readonly number[]): Line[] {
  const turn = (8 - offset - open) % 4;
  const first = [['', 'L', 'L2', "L'"][turn]].filter(Boolean);
  const start = after(line.state, doing(first));
  /** The colour that belongs on each face. */
  const wanted = ROUND.map((face, slot) => ({ face, colour: ring[(slot + open) % 4] }));
  let ways = [{ line: { state: start, beats: 0, steps: [] } as Line, done: [] as typeof wanted }];
  for (let n = 0; n < 3; n++) {
    ways = ways.flatMap(({ line, done }) =>
      wanted.filter((one) => !done.includes(one)).flatMap((one) => {
        const way = wayFrom(centreTable(`${done.map(({ face }) => face).sort().join('')}>${one.face}`), ALIKE.key(placesOf(line.state, one.colour)));
        return way ? [{ line: goOn(line, way, { id: 'centres', colours: [[one.colour]] }), done: [...done, one] }] : [];
      }));
    ways = ways.sort((a, b) => a.line.beats - b.line.beats).slice(0, KEPT);
  }
  return ways.slice(0, 3).map(({ line: own, done }) => {
    // The last two come about together.
    const last = wanted.find((one) => !done.includes(one))!;
    const steps = own.steps.map((step) => (step.colours[0][0] === done[2].colour ? { ...step, colours: [...step.colours, [last.colour]] } : step));
    if (steps.length > 0) steps[0] = { ...steps[0], moves: joined(first, steps[0].moves) };
    else if (first.length > 0) steps.push({ id: 'centres', moves: first, colours: [] });
    return { state: own.state, beats: line.beats + own.beats + beatsOf(first), steps: [...line.steps, ...steps] };
  });
}

/** Ways to swap an edge between the top and a slot while the cross stays, with the slots open to the hands. */
const exchanges = once(() => {
  const lists = [
    "R U R'", "R U' R'", "R U2 R'", "R' U R", "R' U' R", "R' U2 R", "L U L'", "L U' L'", "L U2 L'", "L' U L", "L' U' L", "L' U2 L",
    "F' U F", "F' U' F", "F' U2 F", "F U F'", "F U' F'", "F U2 F'", "F R' F' R", "F' L F L'", "R U R' F R' F' R", "L' U' L F' L F L'",
  ].map(split);
  const all = lists.flatMap((moves) => ['', 'U', "U'", 'U2'].map((lead) => chunkOf([...(lead ? [lead] : []), ...moves])));
  return cheapest(all, EDGE_PLACES);
});
const SLICES = ["Uw'", 'Uw', 'Uw2'].map((move) => chunkOf([move]));
const RESTORE = [HOME, doing(["Uw'"]), doing(['Uw2']), doing(['Uw'])];
/** The places of the two halves of each edge that is not in the cross, those on top first. */
const PAIRS = HALVES.flatMap((sticker, i) => {
  const twin = TWIN[i];
  return i < twin && ![faceOf(sticker), faceOf(BACKS[i])].includes(D) ? [[N + i, N + twin]] : [];
});
/** Where the halves of every edge come from once a chunk is done, and then the upper half turned back. */
const lookups = onceEach((offset: number) =>
  [...SLICES, ...exchanges()].map(({ does }) => {
    const back = after(does, RESTORE[offset]);
    return { now: PAIRS.flat().map((place) => does[place]), safe: PAIRS.flat().map((place) => back[place]) };
  }));
const countPairs = (state: Small, places: readonly number[]) => {
  let n = 0;
  for (let i = 0; i < places.length; i += 2) if (TWIN[state[places[i]]] === state[places[i + 1]]) n++;
  return n;
};
/** What a pair that is done is worth in beats, and one that comes apart again unless it is put away. */
const PAIR_WORTH = 5.5;
const LOOSE_WORTH = 2.5;
const WIDTH = 400;
const MOST_CHUNKS = 26;

interface Pairing {
  state: Small;
  /** How far the upper half is turned, in quarters. */
  offset: number;
  beats: number;
  chunk: Chunk | null;
  before: Pairing | null;
}

/** The other eight edges, with the cross underneath. The upper half is turned, edges are swapped, and it turns on or back. */
function eightEdges(start: Small): Pairing | null {
  const all = [...SLICES, ...exchanges()];
  let row: Pairing[] = [{ state: start, offset: 0, beats: 0, chunk: null, before: null }];
  const seen = new Map<string, number>();
  let done: Pairing | null = null;
  for (let level = 0; level < MOST_CHUNKS && row.length > 0; level++) {
    const next: { value: number; from: Pairing; which: number; offset: number; beats: number }[] = [];
    for (const from of row) {
      const isSliced = from.chunk !== null && SLICES.includes(from.chunk);
      // Two turns of the upper half are one, and one swap at a time is enough while it is turned.
      const [first, last] = [isSliced ? SLICES.length : 0, isSliced || from.offset === 0 ? all.length : SLICES.length];
      for (let which = first; which < last; which++) {
        const chunk = all[which];
        const beats = from.beats + chunk.beats;
        if (done && beats >= done.beats) continue;
        const offset = which < SLICES.length ? (from.offset + [3, 1, 2][which]) % 4 : from.offset;
        const places = lookups(offset)[which];
        const safe = countPairs(from.state, places.safe);
        if (safe === PAIRS.length && offset === 0) {
          done = { state: after(from.state, chunk.does), offset, beats, chunk, before: from };
          continue;
        }
        const now = offset === 0 ? safe : countPairs(from.state, places.now);
        next.push({ value: beats - PAIR_WORTH * safe - LOOSE_WORTH * Math.max(0, now - safe), from, which, offset, beats });
      }
    }
    next.sort((a, b) => a.value - b.value);
    row = [];
    for (const { from, which, offset, beats } of next) {
      if (row.length === WIDTH) break;
      const state = after(from.state, all[which].does);
      const key = String.fromCharCode(offset, ...state.subarray(N));
      if ((seen.get(key) ?? Infinity) <= beats) continue;
      seen.set(key, beats);
      row.push({ state, offset, beats, chunk: all[which], before: from });
    }
  }
  return done;
}

const pairedIn = (state: Small) => PAIRS.flatMap(([a, b]) => (TWIN[state[a]] === state[b] ? [Math.min(state[a], state[b])] : []));

/** One step for every turn of the upper half that joins edges, together with putting them away. */
function edgeSteps(end: Pairing): ReduceStep[] {
  const path: Pairing[] = [];
  for (let at: Pairing | null = end; at; at = at.before) path.unshift(at);
  const paired = path.map(({ state }) => pairedIn(state));
  /** An edge is done from here on. */
  const doneAt = (edge: number) => paired.findLastIndex((now) => !now.includes(edge)) + 1;
  const edges = paired.at(-1)!.map((edge) => ({ colours: [faceOf(HALVES[edge]), faceOf(BACKS[edge])], at: doneAt(edge) }));
  const steps: ReduceStep[] = [];
  let [moves, from] = [[] as string[], 1];
  for (let at = 1; at < path.length; at++) {
    moves = joined(moves, path[at].chunk!.moves);
    const [now, next] = [path[at], path[at + 1]];
    // The last turn back belongs to what came before it.
    if (next && (!SLICES.includes(next.chunk!) || (next.offset === 0 && now.offset !== 0))) continue;
    const colours = edges.filter((edge) => edge.at >= from && edge.at <= at).map(({ colours }) => colours);
    if (colours.length === 0 && next) continue;
    steps.push({ id: 'edges', moves, colours, isTurned: now.offset !== 0 });
    [moves, from] = [[], at + 1];
  }
  return steps;
}

/** What belongs on the faces round the left one with this colour on it, from the top on in the order it turns. */
const ringOf = onceEach((cross: number) => {
  const turns = ['', 'x', "x'", 'x2', 'z', "z'"].find((turn) => applyAlg4(applyAlg4(SOLVED4, turn), 'z')[L * 16 + 5] === cross)!;
  const cube = applyAlg4(applyAlg4(SOLVED4, turns), 'z');
  return ROUND.map((face) => cube[face * 16 + 5]);
});

export interface Reduced {
  /** How the whole cube is turned before the first move, as a place in HOLDS. */
  hold: number;
  cross: number;
  steps: ReduceStep[];
  beats: number;
}

/** The easiest way found to centres and edges that are done, with the cross of one of these colours. */
export function reduce(stickers: Stickers, crosses: readonly number[]): Reduced | null {
  const given = fromColours(stickers);
  if (!given) return null;
  const starts = HOLDS.flatMap(({ name }, hold) => {
    const turns = split(name);
    const held = after(given, doing(turns));
    return crosses.flatMap((cross) => [cross, (cross + 3) % 6].flatMap((first) => {
      const one = wayFrom(firstCentre(), ALIKE.key(placesOf(held, first)))!;
      const line = goOn({ state: held, beats: beatsOf(turns) * 0.4, steps: [] }, one, { id: 'centre', colours: [[first]] });
      const second = (first + 3) % 6;
      const two = wayFrom(secondCentre(), ALIKE.key(placesOf(line.state, second)))!;
      const both = goOn(line, two, { id: 'centre', colours: [[second]] });
      // The cross is built on the left.
      const turn = chunkOf([first === cross ? 'z' : "z'"]);
      return [{ hold, cross, line: { state: after(both.state, turn.does), beats: both.beats + turn.beats, steps: [...both.steps, { id: 'cross-edge' as const, moves: turn.moves, colours: [] }] } }];
    }));
  });
  const lines = starts.sort((a, b) => a.line.beats - b.line.beats).slice(0, KEPT / 2).flatMap(({ hold, cross, line }) =>
    threeEdges(line, cross, ringOf(cross)).slice(0, KEPT).map((three) => ({ hold, cross, three })));
  const crossed = lines.sort((a, b) => a.three.line.beats - b.three.line.beats).slice(0, KEPT).flatMap(({ hold, cross, three }) => {
    const ring = ringOf(cross);
    return fourCentres(three, ring).flatMap((line) => {
      const colour = ring[three.open];
      const way = wayFrom(lastCrossTable(), IN_ORDER.key([halfOf(line.state, cross, colour), halfOf(line.state, colour, cross)]));
      return way ? [{ hold, cross, line: goOn(line, way, { id: 'cross-edge', colours: [[cross, colour]] }) }] : [];
    });
  });
  crossed.sort((a, b) => a.line.beats - b.line.beats);
  let found: Reduced | null = null;
  for (const { hold, cross, line } of crossed.slice(0, 2)) {
    const end = eightEdges(after(line.state, moveOf("z'")));
    if (!end) continue;
    const beats = line.beats + end.beats;
    if (found && found.beats <= beats) continue;
    const edges = edgeSteps(end);
    if (edges.length > 0) edges[0] = { ...edges[0], moves: ["z'", ...edges[0].moves] };
    // Turning the cube over belongs to the edge that is done after it.
    const steps = line.steps.reduce<ReduceStep[]>((all, step) => {
      const last = all.at(-1);
      if (last && last.colours.length === 0) return [...all.slice(0, -1), { ...step, moves: joined(last.moves, step.moves) }];
      return [...all, step];
    }, []);
    found = { hold, cross, beats, steps: [...steps, ...edges] };
  }
  return found;
}
