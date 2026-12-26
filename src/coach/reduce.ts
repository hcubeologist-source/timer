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
const BEATS: Record<string, number> = { U: 0.9, R: 1, L: 1.2, F: 1.4, D: 1.5, B: 2.7, Rw: 1.25, Lw: 1.45, Uw: 1.3, Fw: 3, Dw: 1.6, Bw: 4.5, '3Rw': 1.7, '3Dw': 1.7, '3Uw': 1.7, x: 1.5, y: 1.6, z: 1.6 };
const HALF = 1.4;
/** Two layers one way and three the other, such as 3Rw Rw', which the hands do as one quick turn of a slice. */
const SLICE_BEATS = 1.8;
const isSlice = (one: string, other = '') => /^3?Rw/.test(one) && /^3?Rw/.test(other) && nameOf(one) !== nameOf(other) && (amountOf(one) + amountOf(other)) % 4 === 0;
export function beatsOf(moves: readonly string[]): number {
  let sum = 0;
  for (let i = 0; i < moves.length; i++) {
    const half = moves[i].endsWith('2') ? HALF : 1;
    if (isSlice(moves[i], moves[i + 1])) {
      sum += SLICE_BEATS * half;
      i++;
    } else sum += (BEATS[nameOf(moves[i])] ?? 1.4) * half;
  }
  return sum;
}
export const threeWays = (names: string) => names.split(' ').flatMap((name) => [name, `${name}'`, `${name}2`]);
export const amountOf = (move: string) => (move.endsWith('2') ? 2 : move.endsWith("'") ? 3 : 1);
export const nameOf = (move: string) => move.replace(/['2]$/, '');
export const undo = (move: string) => (move.endsWith('2') ? move : move.endsWith("'") ? move.slice(0, -1) : `${move}'`);

/** One after the other, with turns of the same layers where they meet made one. */
export function joined(first: readonly string[], second: readonly string[]): string[] {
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
export const ALIKE: Marks = {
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
/** With the first one underneath, turning the whole cube is often easier than turning the front. */
const secondCentre = once(() => tableFor(ALIKE, centreOf[U], 0, cheapest([
  ...sequences([...OUTER, ...WIDE], 3, (does) => isWhole(does, D)), ...threeWays('y 3Uw 3Dw').map((move) => chunkOf([move])),
], centresBut([D]))));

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

/** Ways to turn the whole cube round. */
export const TURNS_Y = ['', 'y', 'y2', "y'"];
/** What a side is called once the whole cube is turned with y. */
const ROUND_Y: Record<string, string> = { R: 'F', F: 'L', L: 'B', B: 'R' };
/** The same turns for somebody who holds the cube `hold` times further round. */
export const heldRound = (moves: readonly string[], hold: number) =>
  moves.map((move) => move.replace(/[RFLB]/, (face) => Array.from({ length: hold }).reduce<string>((name) => ROUND_Y[name], face)));

/**
 * The last edge of the cross goes in with the cross underneath. Its two halves come together in the middle, with
 * the upper half turned, and it goes into the gap. There is a table for each way to hold the cube, as TURNS_Y has them.
 */
const lastCross = once(() => {
  // Worked out with the gap on the left, and it looks the same from all four sides.
  const sides = [F, R, B, L].map((face) => {
    const at = (a: number, b: number) => HALVES.findIndex((sticker, i) => faceOf(sticker) === a && faceOf(BACKS[i]) === b);
    return [at(D, face), at(face, D)];
  });
  const keeps = (does: Small) => sides.slice(0, 3).every((slot) => slot.every((place) => does[N + place] === N + place));
  const isKept = (does: Small) => keeps(does) && centreOf.every((_, face) => isWhole(does, face));
  const inner = [OUTER, OUTER, OUTER].reduce<string[][][]>((lists, moves) => [...lists, lists.at(-1)!.flatMap((list) => moves.filter((move) => list.at(-1)?.[0] !== move[0]).map((move) => [...list, move]))], [[[]]])
    .slice(1).flat().map((moves) => chunkOf(moves));
  const around = threeWays('Uw').flatMap((wide) => {
    const [first, last] = [moveOf(wide), moveOf(undo(wide))];
    return inner.flatMap(({ moves, does }) => {
      const all = after(after(first, does), last);
      return isKept(all) ? [chunkOf([wide, ...moves, undo(wide)], all)] : [];
    });
  });
  const chunks = [...inner.filter(({ does }) => isKept(does)), ...around];
  return [0, 1, 2, 3].map((hold) => {
    const held = chunks.map(({ moves, does }) => ({ does, ...easeOf(heldRound(moves, hold)) }));
    return tableFor(IN_ORDER, sides[3], N, cheapest(held, EDGE_PLACES));
  });
});

export interface ReduceStep {
  id: 'centre' | 'cross-edge' | 'centres' | 'edges' | 'last-edges';
  moves: string[];
  /** The colours of the centres or edges that are done in it. */
  colours: number[][];
  /** The upper half is still turned after it, so the centres are apart for now. */
  isTurned?: boolean;
  /** 5x5: the algorithm for the last two edges, where it is one. */
  caseName?: string;
  set?: '5x5-last-two-edges' | '5x5-edge-parity';
  /** How a round of pairing goes, and its parts. */
  round?: Round;
  acts?: Act[];
}
export type Round = 'line' | 'cycle' | 'flip';
/** One part of a round of pairing: bringing edges to the middle, the slice, lining up or swapping, and back. */
export interface Act {
  /** The place of its first move in the step. */
  at: number;
  kind: 'bring' | 'slice' | 'line' | 'swap' | 'back';
  /** The edges it lines up or joins, by their colours. */
  colours: number[][];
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

/** Blue, orange, green, red and blue again, or the other way round. */
const BOGR = [5, 4, 2, 1];
/** Which way round the ring the centres go: 1 or 3 on from the last one, or either. The names are for a white or yellow cross. */
export function wayRound(ring: readonly number[], order: CentreOrder): readonly number[] {
  if (order === 'any' || !ring.includes(BOGR[0]) || !ring.includes(BOGR[1])) return [1, 3];
  const isForward = ring[(ring.indexOf(BOGR[0]) + 1) % 4] === BOGR[1];
  return [isForward === (order === 'BOGR') ? 1 : 3];
}

/** What it takes more to follow a step that finishes another centre than it is about, on the way or in the end. */
const SURPRISING = 12;
function isOnItsOwn(start: Small, moves: readonly string[], others: readonly { colour: number }[]): boolean {
  let state = start;
  const isFree = () => !others.some(({ colour }) => centreOf.some((places) => places.every((place) => state[place] === colour)));
  return isFree() && moves.every((move) => {
    state = after(state, moveOf(move));
    return isFree();
  });
}

/**
 * The other four centres, where they match the cross. The open slot comes to the top first. Each goes beside the one
 * before, so that the last two are next to each other as well and come about together.
 */
function fourCentres({ line, offset, open }: { line: Line; offset: number; open: number }, ring: readonly number[], order: CentreOrder): (Line & { surprises: number })[] {
  const turn = (8 - offset - open) % 4;
  const first = [['', 'L', 'L2', "L'"][turn]].filter(Boolean);
  const start = after(line.state, doing(first));
  /** The colour that belongs on each face. */
  const wanted = ROUND.map((face, slot) => ({ face, colour: ring[(slot + open) % 4] }));
  const onward = wayRound(ring, order);
  const isNext = (one: number, done: readonly (typeof wanted)[number][]) => {
    if (done.length !== 1) return !done.includes(wanted[one]);
    return onward.includes((one - wanted.indexOf(done[0]) + 4) % 4);
  };
  let ways = [{ line: { state: start, beats: 0, steps: [] } as Line, done: [] as typeof wanted, surprises: 0 }];
  for (let n = 0; n < 3; n++) {
    ways = ways.flatMap(({ line, done, surprises }) =>
      wanted.filter((_, one) => isNext(one, done)).flatMap((one) => {
        const way = wayFrom(centreTable(`${done.map(({ face }) => face).sort().join('')}>${one.face}`), ALIKE.key(placesOf(line.state, one.colour)));
        if (!way) return [];
        const next = goOn(line, way, { id: 'centres', colours: [[one.colour]] });
        const others = done.length < 2 ? wanted.filter((other) => other !== one && !done.includes(other)) : [];
        return [{ line: next, done: [...done, one], surprises: surprises + (isOnItsOwn(line.state, way.moves, others) ? 0 : SURPRISING) }];
      }));
    ways = ways.sort((a, b) => a.line.beats + a.surprises - b.line.beats - b.surprises).slice(0, KEPT);
  }
  return ways.slice(0, 3).map(({ line: own, done, surprises }) => {
    // The last two come about together.
    const last = wanted.find((one) => !done.includes(one))!;
    const isLucky = !own.steps.some(({ colours }) => colours[0][0] === done[2].colour);
    const steps = own.steps.map((step, i) => (isLucky ? i === own.steps.length - 1 : step.colours[0][0] === done[2].colour) ? { ...step, colours: [...step.colours, ...(isLucky ? [[done[2].colour]] : []), [last.colour]] } : step);
    if (steps.length > 0) steps[0] = { ...steps[0], moves: joined(first, steps[0].moves) };
    else if (first.length > 0) steps.push({ id: 'centres', moves: first, colours: [] });
    return { state: own.state, beats: line.beats + own.beats + beatsOf(first) + surprises, steps: [...line.steps, ...steps], surprises };
  });
}

/** Ways to swap an edge between the top and a slot while the cross stays, with the slots open to the hands. */
export const exchanges = once(() => {
  const plain = ["R U R'", "R U' R'", "R U2 R'", "L' U L", "L' U' L", "L' U2 L"].map(split);
  const others = ["F R' F' R", "F' L F L'", "R U R' F R' F' R", "L' U' L F' L F L'"].map(split);
  const all = [...plain.flatMap((moves) => [0, 1, 2, 3].map((hold) => heldRound(moves, hold))), ...others]
    .flatMap((moves) => ['', 'U', "U'", 'U2'].map((lead) => chunkOf([...(lead ? [lead] : []), ...moves])));
  return cheapest(all, EDGE_PLACES);
});
/** The same with the bottom, for as long as nothing down there has to stay. */
export const lowExchanges = once(() => {
  const under: Record<string, string> = { U: 'D', "U'": 'D', U2: 'D2' };
  const lists = exchanges().map(({ moves }) => moves.map((move) => (move === 'U' ? "D'" : under[move] ?? undo(move))));
  return cheapest(lists.map((moves) => chunkOf(moves)), EDGE_PLACES);
});

/** Turns with the whole cube held in a way, and how easy they are there. */
export interface Held {
  moves: string[];
  beats: number;
}
/** What it takes more to put an edge in at the back, where nobody sees it, or with the front instead of a side. */
const AT_THE_BACK = 2.6;
const WITH_THE_FRONT = 1.6;
const isOf = (faces: string) => (move: string) => faces.includes(move[0]);
export function easeOf(moves: string[]): Held {
  const sides = moves.filter(isOf('RLFB'));
  const hasSide = sides.some(isOf('RL'));
  // On top, R U R' reaches the front and R' U R the back. Underneath it is the other way round.
  const isBack = sides.length > 1 && hasSide && !sides.some(isOf('FB')) && (sides[0] === 'R' || sides[0] === "L'") === moves.some(isOf('D'));
  return { moves, beats: beatsOf(moves) + (isBack ? AT_THE_BACK : 0) + (sides.length > 1 && !hasSide ? WITH_THE_FRONT : 0) };
}
/** Turning the cube and the top, or the upper half, is one move with the layers under it when they go opposite ways. */
const AS_ONE: Record<string, string> = { "y U'": "3Dw'", "y' U": '3Dw', 'y2 U2': '3Dw2', "y Uw'": "Dw'", "y' Uw": 'Dw', 'y2 Uw2': 'Dw2' };
function turnedFirst(by: number, own: Held): Held {
  if (by === 0) return own;
  const [first, ...rest] = own.moves;
  const one = AS_ONE[`${TURNS_Y[by]} ${first}`];
  const start = one ? [one] : [TURNS_Y[by], first];
  return { moves: [...start, ...rest], beats: own.beats - beatsOf([first]) + beatsOf(start) };
}
/** A chunk with the ways to do it, by how the cube is held before and after. */
interface Swap extends Chunk {
  ways: Held[][];
  /** The easiest for each way to hold it before. */
  by: { beats: number; hold: number }[];
}
export const HOLDS_Y = [0, 1, 2, 3];
const easiestOf = (ways: Held[][]) => ways.map((all) => all.map(({ beats }, hold) => ({ beats, hold })).reduce((a, b) => (b.beats < a.beats ? b : a)));
/** What turning the cube takes more once an open slot is in front, where the hands and the eyes are. */
const STAY_IN_FRONT = 2.5;
/** What it takes more to put an edge in with the front alone, such as F U F', when it can go in from the side or with a sledge, or behind. */
const FROM_THE_SIDE = 4;
const fromTheSide = (own: Held): Held => (own.moves.some(isOf('RL')) ? own : { ...own, beats: own.beats + FROM_THE_SIDE });
function swapOf(chunk: Chunk, turning = 0): Swap {
  const held = HOLDS_Y.map((hold) => easeOf(heldRound(chunk.moves, hold))).map((own, hold) => {
    if (turning === 0) return own;
    const isInFront = slotsOf(chunk).every((slot) => FRONT[hold].includes(slot));
    return fromTheSide(isInFront ? own : { ...own, beats: own.beats + FROM_THE_SIDE });
  });
  const ways = HOLDS_Y.map((from) => HOLDS_Y.map((to): Held => {
    const way = turnedFirst((to - from + 4) % 4, held[to]);
    return from === to ? way : { ...way, beats: way.beats + turning };
  }));
  const by = easiestOf(ways);
  return { ...chunk, ways, by };
}
const SLICES = ["Uw'", 'Uw', 'Uw2'].map((move) => swapOf(chunkOf([move])));
/** The same, but turning the whole cube stays a move of its own: whoever begins with Uw wants to see Uw. */
const PLAIN_SLICES = SLICES.map((slice): Swap => {
  const ways = HOLDS_Y.map((from) => HOLDS_Y.map((to): Held => {
    const by = (to - from + 4) % 4;
    return by === 0 ? slice.ways[from][to] : { moves: [TURNS_Y[by], ...slice.moves], beats: slice.beats + beatsOf([TURNS_Y[by]]) };
  }));
  return { ...slice, ways, by: HOLDS_Y.map((hold) => ({ beats: ways[hold][hold].beats, hold })) };
});
const isUpper = (chunk: Swap) => SLICES.some(({ does }) => does === chunk.does);
const RESTORE = [HOME, doing(["Uw'"]), doing(['Uw2']), doing(['Uw'])];
/** How far the upper half is turned by each slice, in quarters. */
const SLICED = [3, 1, 2];

/** The places of the edges between top and bottom, two halves after each other. */
const MIDDLE = HALVES.flatMap((sticker, i) => (i < TWIN[i] && ![U, D].some((face) => [faceOf(sticker), faceOf(BACKS[i])].includes(face)) ? [N + i, N + TWIN[i]] : []));

/** Which of those a chunk changes, by their number. */
const slotsOf = ({ does }: { does: Small }) => [0, 1, 2, 3].filter((slot) => [0, 1].some((half) => does[MIDDLE[slot * 2 + half]] !== MIDDLE[slot * 2 + half]));
/** The slot in front on the left and the one on the right, by how the cube is held. */
const FRONT = HOLDS_Y.map((hold) => ["L' U L", "R U R'"].map((text) => slotsOf({ does: doing(heldRound(split(text), (4 - hold) % 4)) })[0]));

/** What cannot be done with the cube held that way. */
const NEVER: Held = { moves: [], beats: Infinity };
/** What it takes more to pass by a slot: the next one is the one to look at. */
const PASSING = 2.5;
/** Whoever began with Uw goes round with y, and with y' after Uw'. */
const isOnward = (by: number, isLeft: boolean) => by !== (isLeft ? 1 : 3);
/**
 * A swap for lining up. After Uw the upper halves are seen in front on the left and their other halves go in on the
 * right, and y brings the next one. After Uw' it is the other way round. The cube is turned on its own.
 */
function linedUp(chunk: Chunk, isLeft: boolean): Swap {
  const slots = slotsOf(chunk);
  const held = HOLDS_Y.map((hold) => (slots.length === 1 && slots[0] === FRONT[hold][isLeft ? 0 : 1] ? fromTheSide(easeOf(heldRound(chunk.moves, hold))) : NEVER));
  const ways = HOLDS_Y.map((from) => HOLDS_Y.map((to): Held => {
    const by = (to - from + 4) % 4;
    if (by === 0 || held[to] === NEVER) return held[to];
    return isOnward(by, isLeft) ? { moves: [TURNS_Y[by], ...held[to].moves], beats: held[to].beats + beatsOf([TURNS_Y[by]]) + (by === 2 ? PASSING : 0) } : NEVER;
  }));
  return { ...chunk, ways, by: easiestOf(ways) };
}
/** What it takes more when the next round cannot go on in one of the two slots in front. */
const NOT_IN_FRONT = 5;
/** The slice back, with the cube held so that an edge that is still to be paired is in front, on the right or the left. */
function slicedBack(slice: Swap, state: Small): Swap {
  const end = after(state, slice.does);
  const left = [0, 1, 2, 3].filter((slot) => TWIN[end[MIDDLE[slot * 2]]] !== end[MIDDLE[slot * 2 + 1]]);
  const ways = slice.ways.map((all) => all.map((way, to) => (left.some((slot) => FRONT[to].includes(slot)) ? way : { ...way, beats: way.beats + NOT_IN_FRONT })));
  return { ...slice, ways, by: easiestOf(ways) };
}
/** The same after lining up, where the cube goes on round the way it went. */
function linedBack(isLeft: boolean, state: Small): Swap {
  const slice = slicedBack(PLAIN_SLICES[isLeft ? 1 : 0], state);
  const ways = slice.ways.map((all, from) => all.map((way, to) => (isOnward((to - from + 4) % 4, isLeft) ? way : NEVER)));
  return { ...slice, ways, by: easiestOf(ways) };
}

/** Edges that are still to be paired, and what may be done for it. */
interface Pool {
  /** The slices first, then the ways to swap edges. */
  chunks: readonly Swap[];
  /** The same for lining up, after Uw' and after Uw. */
  inSight: () => readonly (readonly Swap[])[];
  /** For 3-2-3: open slots are to be in front from round to round, and finished edges may stay in the middle. */
  isInFront: boolean;
  /** The places of the two halves of every edge, one after the other. */
  home: readonly number[];
  /** Where those halves come from once a chunk is done, and then the upper half turned back from `offset`. `middle` has only the places between top and bottom. */
  lookups: (offset: number) => { now: readonly number[]; safe: readonly number[]; middle: readonly number[] }[];
  /** The same for a chunk and then the first or second slice. */
  ahead: () => (readonly number[])[][];
}
function poolOf(swaps: readonly Chunk[], isIn: (face: number) => boolean, turning = 0): Pool {
  const chunks = [...SLICES, ...swaps.map((chunk) => swapOf(chunk, turning))];
  const home = HALVES.flatMap((sticker, i) => (i < TWIN[i] && [faceOf(sticker), faceOf(BACKS[i])].every(isIn) ? [N + i, N + TWIN[i]] : []));
  return {
    chunks, home, isInFront: turning > 0,
    inSight: once(() => [true, false].map((isLeft) => [...SLICES, ...swaps.map((chunk) => linedUp(chunk, isLeft))])),
    lookups: onceEach((offset: number) => chunks.map(({ does }) => {
      const back = after(does, RESTORE[offset]);
      return { now: home.map((place) => does[place]), safe: home.map((place) => back[place]), middle: MIDDLE.map((place) => back[place]) };
    })),
    ahead: once(() => chunks.map(({ does }) => [0, 1].map((slice) => {
      const both = after(does, SLICES[slice].does);
      return home.map((place) => both[place]);
    }))),
  };
}
/** The eight edges that are left when four are done underneath, and all twelve. */
const upperPool = once(() => poolOf(exchanges(), (face) => face !== D));
/** The same eight for 3-2-3, where the cube stays as it is after the first three. */
const frontPool = once(() => poolOf(exchanges(), (face) => face !== D, STAY_IN_FRONT));
const wholePool = once(() => poolOf([...exchanges(), ...lowExchanges()], () => true));

const countPairs = (state: Small, places: readonly number[]) => {
  let n = 0;
  for (let i = 0; i < places.length; i += 2) if (TWIN[state[places[i]]] === state[places[i + 1]]) n++;
  return n;
};
/** Which edges are paired, a bit for each. */
const pairsAt = (state: Small, places: readonly number[]) => {
  let bits = 0;
  for (let i = 0; i < places.length; i += 2) {
    const [a, b] = [state[places[i]], state[places[i + 1]]];
    if (TWIN[a] === b) bits |= 1 << Math.min(a, b);
  }
  return bits;
};
const countBits = (bits: number) => {
  let n = 0;
  for (let left = bits; left !== 0; left &= left - 1) n++;
  return n;
};
/** The colours of the edges those bits stand for. */
const coloursOf = (bits: number) => HALVES.flatMap((sticker, i) => (bits & (1 << i) ? [[faceOf(sticker), faceOf(BACKS[i])]] : []));

/** What a pair that is done is worth in beats, and one that comes apart again unless it is put away. */
const PAIR_WORTH = 5.5;
const LOOSE_WORTH = 2.5;
const WIDTH = 400;
const MOST_CHUNKS = 34;

interface Pairing {
  state: Small;
  /** How far the upper half is turned, in quarters. */
  offset: number;
  beats: number;
  /** How far the whole cube has been turned round, in quarters. `state` is as if it had not been. */
  hold: number;
  chunk: Swap | null;
  before: Pairing | null;
}
const on = (before: Pairing, chunk: Swap, offset = before.offset): Pairing => {
  const { beats, hold } = chunk.by[before.hold];
  return { state: after(before.state, chunk.does), offset, beats: before.beats + beats, hold, chunk, before };
};
const beginning = (state: Small): Pairing => ({ state, offset: 0, beats: 0, hold: 0, chunk: null, before: null });
/** From the first to the last. */
function pathTo(end: Pairing): Pairing[] {
  const path: Pairing[] = [];
  for (let at: Pairing | null = end; at; at = at.before) path.unshift(at);
  return path;
}

/** The moves for each part of a path, with the whole cube turned where that is easiest from beginning to end. */
export function written(path: readonly { chunk: { ways: Held[][] } | null }[]): { moves: string[][]; beats: number } {
  let ends = HOLDS_Y.map((hold) => ({ beats: hold === 0 ? 0 : Infinity, moves: [[]] as string[][] }));
  for (const { chunk } of path.slice(1)) {
    ends = HOLDS_Y.map((to) => {
      const from = HOLDS_Y.reduce((a, b) => (ends[b].beats + chunk!.ways[b][to].beats < ends[a].beats + chunk!.ways[a][to].beats ? b : a));
      const way = chunk!.ways[from][to];
      return { beats: ends[from].beats + way.beats, moves: [...ends[from].moves, way.moves] };
    });
  }
  return ends.reduce((a, b) => (b.beats < a.beats ? b : a));
}

/** Pairs edges in whatever order is easiest. The upper half is turned, edges are swapped, and it turns on or back. */
function pairFreely(start: Small, { chunks, home, lookups }: Pool): Pairing | null {
  const all = home.length / 2;
  let row: Pairing[] = [beginning(start)];
  const seen = new Map<string, number>();
  let done: Pairing | null = null;
  for (let level = 0; level < MOST_CHUNKS && row.length > 0; level++) {
    const next: { value: number; from: Pairing; which: number; offset: number; beats: number }[] = [];
    for (const from of row) {
      const isSliced = from.chunk !== null && SLICES.includes(from.chunk);
      // Two turns of the upper half are one, and one swap at a time is enough while it is turned.
      const [first, last] = [isSliced ? SLICES.length : 0, isSliced || from.offset === 0 ? chunks.length : SLICES.length];
      for (let which = first; which < last; which++) {
        const beats = from.beats + chunks[which].by[from.hold].beats;
        if (done && beats >= done.beats) continue;
        const offset = which < SLICES.length ? (from.offset + SLICED[which]) % 4 : from.offset;
        const places = lookups(offset)[which];
        const safe = countPairs(from.state, places.safe);
        if (safe === all && offset === 0) {
          done = on(from, chunks[which], offset);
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
      const one = on(from, chunks[which], offset);
      const key = String.fromCharCode(offset, ...one.state.subarray(N));
      if ((seen.get(key) ?? Infinity) <= beats) continue;
      seen.set(key, beats);
      row.push(one);
    }
  }
  return done;
}

/** One step for every turn of the upper half that joins edges, together with putting them away. */
function freeSteps(end: Pairing, { home }: Pool): ReduceStep[] {
  const path = pathTo(end);
  const { moves: turns } = written(path);
  const paired = path.map(({ state }) => pairsAt(state, home));
  /** An edge is done from here on. */
  const doneAt = (edge: number) => paired.findLastIndex((now) => (now & edge) === 0) + 1;
  const edges = HALVES.flatMap((_, i) => (paired.at(-1)! & (1 << i) ? [{ colours: coloursOf(1 << i)[0], at: doneAt(1 << i) }] : []));
  const steps: ReduceStep[] = [];
  let [moves, from] = [[] as string[], 1];
  for (let at = 1; at < path.length; at++) {
    moves = joined(moves, turns[at]);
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

/** How many edges to pair next, by how many are left, and what to try when that cannot be. Eight go as three, two and three. */
const ROUND_OF: Record<number, number[]> = { 12: [2, 3], 11: [3, 2], 10: [2, 3], 9: [2, 3], 8: [3, 2], 7: [3, 2], 6: [3, 2], 5: [2, 3], 4: [2], 3: [3], 2: [2] };
/** All that matters about the edges for what is still to do: a finished one is as good as another. */
const keyOf = (state: Small, home: readonly number[]) => {
  const halves = home.map((place) => state[place]);
  return String.fromCharCode(...halves.map((half, i) => (TWIN[half] === halves[i ^ 1] ? N : half)));
};
/** How many edges are swapped at most before the slice and after it. */
const MOST_BEFORE = 4;
const MOST_LINED = 6;
const MOST_SWAPS = 2;
const ROUND_WIDTH = 220;
/** There are twice as many ways to swap edges while the bottom may turn as well. */
const TWOS_WIDTH = 60;
const ROUND_KEPT = 36;
/** A finished edge left in the middle has to be put away later. */
const LEFT_BEATS = 1.2;

interface Lined {
  at: Pairing;
  /** Edges that were paired when the round began, and those the slice joined. */
  had: number;
  joined: number;
  value: number;
}
/** One that a chunk leads to, which is only made when it is among the best. */
interface Ahead {
  from: Lined;
  chunk: Swap;
  value: number;
}
const narrowed = (list: (Lined | Ahead)[], home: readonly number[], width: number) => {
  const seen = new Set<string>();
  const kept: Lined[] = [];
  for (const own of list.sort((a, b) => a.value - b.value)) {
    if (kept.length === width) break;
    const one: Lined = 'chunk' in own ? { ...own.from, at: on(own.from.at, own.chunk), value: own.value } : own;
    const key = one.at.offset + keyOf(one.at.state, home);
    if (!seen.has(key)) kept.push(one);
    seen.add(key);
  }
  return kept;
};

/**
 * One slice of the upper half and back again, which pairs `goal` edges. The first three are lined up in the middle
 * after the slice: the upper half that can be seen in front gets its other half beside it, the cube turns, and so
 * on, until all three join there when the slice goes back. After that they go in a cycle: the slice joins one, that
 * is swapped for another, and the rest join on the way back. `brings` is how many swaps come before lining up,
 * for when finished edges are in the way, and with `mayStore` an edge the slice joins by chance may go on top.
 */
function pairRound(starts: readonly Pairing[], goal: number, round: Round, pool: Pool, width: number, slices: readonly number[] = [0, 1], brings = 0, mayStore = false): Pairing[] {
  const isCycle = round === 'cycle';
  const isLine = round === 'line';
  const { home, lookups, ahead } = pool;
  const chunks = pool.chunks;
  let row: Lined[] = starts.map((at) => ({ at, had: pairsAt(at.state, home), joined: 0, value: at.beats }));
  const sliced: Lined[] = [];
  const slicedPlaces = [0, 1].map((slice) => home.map((place) => SLICES[slice].does[place]));
  for (let before = 0; ; before++) {
    const isReady = isLine && before === brings;
    if (!isLine || isReady) for (const { at, had } of row) {
      for (const slice of slices) {
        const joined = pairsAt(at.state, slicedPlaces[slice]) & ~had;
        if (isCycle && joined === 0) continue;
        sliced.push({ at: on(at, (isLine ? PLAIN_SLICES : SLICES)[slice], SLICED[slice]), had, joined, value: at.beats - (isCycle ? PAIR_WORTH * countBits(joined) : 0) });
      }
    }
    if (isReady || before === MOST_BEFORE) break;
    const next: Ahead[] = [];
    for (const from of row) {
      const { at, had } = from;
      for (let which = SLICES.length; which < chunks.length; which++) {
        if (isLine) {
          const inTheWay = countBits(pairsAt(at.state, lookups(0)[which].middle) & had);
          next.push({ from, chunk: chunks[which], value: at.beats + chunks[which].by[at.hold].beats + PAIR_WORTH * inTheWay });
          continue;
        }
        const [one, other] = ahead()[which];
        const most = Math.max(countBits(pairsAt(at.state, one) & ~had), countBits(pairsAt(at.state, other) & ~had));
        next.push({ from, chunk: chunks[which], value: at.beats + chunks[which].by[at.hold].beats - PAIR_WORTH * Math.min(most, goal - 1) });
      }
    }
    row = narrowed(next, home, width);
  }

  const ends = new Map<string, { end: Pairing; value: number }>();
  row = narrowed(sliced, home, width);
  for (let swaps = 1; swaps <= (isLine ? MOST_LINED : MOST_SWAPS); swaps++) {
    const next: Ahead[] = [];
    for (const from of row) {
      const { at, had, joined } = from;
      const own = isLine ? pool.inSight()[at.offset === 1 ? 1 : 0] : chunks;
      for (let which = SLICES.length; which < chunks.length; which++) {
        if (own[which].by[at.hold].beats === Infinity) continue;
        const places = lookups(at.offset)[which];
        const safe = pairsAt(at.state, places.safe);
        if ((safe & had) !== had) continue;
        // Lining up is about the middle. With 3-2-3, what lies there finished already is one of the three.
        const fresh = safe & ~had;
        const inMiddle = isLine ? pairsAt(at.state, places.middle) & (pool.isInFront ? ~0 : ~had) : 0;
        const n = countBits(isLine ? inMiddle : fresh);
        if (n > goal || (isLine && !mayStore && (fresh & ~inMiddle) !== 0)) continue;
        if (n === goal && fresh !== 0 && (!isCycle || (fresh & joined) !== 0)) {
          const last = on(at, own[which]);
          const back = SLICES[at.offset === 1 ? 0 : 1];
          const end = on(last, isLine ? linedBack(at.offset === 3, last.state) : pool.isInFront ? slicedBack(back, last.state) : back, 0);
          const key = keyOf(end.state, home);
          const old = ends.get(key);
          const value = end.beats + LEFT_BEATS * countPairs(end.state, MIDDLE);
          if (!old || value < old.value) ends.set(key, { end, value });
        } else if (swaps < (isLine ? MOST_LINED : MOST_SWAPS)) {
          next.push({ from, chunk: own[which], value: at.beats + own[which].by[at.hold].beats - PAIR_WORTH * n });
        }
      }
    }
    row = narrowed(next, home, width);
  }
  return [...ends.values()].sort((a, b) => a.value - b.value).slice(0, ROUND_KEPT).map(({ end }) => end);
}

/** A slice, one place turned over or swapped, and the slice back again, in one. */
const flips = once(() => {
  const over = ["R U R' F R' F' R", "L' U' L F' L F L'", "F R' F' R", "F' L F L'"].map(split);
  const ways = cheapest(over.flatMap((moves) => HOLDS_Y.flatMap((hold) => ['', 'U', "U'", 'U2'].map((lead) => chunkOf([...(lead ? [lead] : []), ...heldRound(moves, hold)])))), EDGE_PLACES).map((chunk) => swapOf(chunk));
  return [0, 1].flatMap((slice) => ways.map((way) => ({ slice, way, does: after(after(SLICES[slice].does, way.does), SLICES[1 - slice].does) })));
});
const MOST_BEFORE_FLIP = 3;
/** Joins two edges that share their halves crosswise. */
function pairCrosswise(starts: readonly Pairing[], { chunks, home }: Pool, width: number): Pairing[] {
  const places = flips().map(({ does }) => home.map((place) => does[place]));
  let row: Lined[] = starts.map((at) => ({ at, had: pairsAt(at.state, home), joined: 0, value: at.beats }));
  const ends: Pairing[] = [];
  for (let before = 0; before <= MOST_BEFORE_FLIP; before++) {
    for (const { at, had } of row) {
      flips().forEach(({ slice, way }, i) => {
        const now = pairsAt(at.state, places[i]);
        if ((now & had) !== had || countBits(now & ~had) !== 2) return;
        ends.push(on(on(on(at, SLICES[slice], SLICED[slice]), way), SLICES[1 - slice], 0));
      });
    }
    // One more swap first costs more than any other way to turn it over saves.
    if (ends.length > 0) break;
    row = narrowed(row.flatMap((from) => chunks.slice(SLICES.length).map((chunk) => ({ from, chunk, value: from.at.beats + chunk.by[from.at.hold].beats }))), home, width);
  }
  const seen = new Set<string>();
  return ends.sort((a, b) => a.beats - b.beats).filter(({ state }) => !seen.has(keyOf(state, home)) && seen.add(keyOf(state, home))).slice(0, ROUND_KEPT);
}

/**
 * How many edges each turn there and back pairs when the centres are all done first: two at a time, and three to
 * end with. With an even number to go three come first, or two are left for the end.
 */
function byTwos(left: number): number[] {
  const twos = (n: number) => Array.from({ length: Math.max(0, n / 2) }, () => 2);
  if (left % 2 === 1) return [...twos(left - 3), 3];
  return left >= 10 ? [3, ...twos(left - 6), 3] : twos(left);
}

/**
 * How to line up, from what is best on. Once the slice is turned, what lies in the slots hangs together in rings: each
 * upper half belongs to the lower half of another. Three can only be lined up where a ring is longer than four. One of
 * four closes by itself, so all four join, and shorter ones have to be broken up before the slice.
 */
const LOOKS: { brings: number; goal?: number; mayStore?: boolean }[] = [
  { brings: 0 }, { brings: 0, mayStore: true }, { brings: 0, goal: 4, mayStore: true }, { brings: 1 }, { brings: 2 },
];
/** Pairs edges in rounds: three, two and three of the last eight, or two at a time from the first to the last. */
function pairInRounds(start: Small, twos: readonly number[] | null, slice: FirstSlice = 'any'): { end: Pairing; steps: ReduceStep[] } | null {
  const { home } = wholePool();
  let ways: Pairing[] = [beginning(start)];
  /** The last of each round. */
  const marks = new Set<Pairing>(ways);
  const left = () => 12 - countBits(pairsAt(ways[0].state, home));
  const pool = twos ? wholePool() : frontPool();
  /** The first of these that can be done. */
  const pair = (goals: readonly number[], isFirst: boolean) => {
    const narrow = twos ? TWOS_WIDTH : ROUND_WIDTH;
    const widths = [narrow, narrow * (twos ? 3 : 8)];
    // Two at a time is worth a longer look before it becomes something else.
    const tries = twos ? goals.flatMap((goal) => widths.map((width) => ({ goal, width }))) : widths.flatMap((width) => goals.map((goal) => ({ goal, width })));
    for (const { goal, width } of tries) {
      const rounds: Round[] = left() === 2 ? ['flip'] : goal === 2 ? ['cycle', 'flip'] : isFirst ? ['line', 'cycle'] : ['cycle'];
      for (const round of rounds) {
        const slices = isFirst && slice !== 'any' ? [slice === 'Uw' ? 1 : 0] : undefined;
        // Beginning with the slice comes before moving anything out of the way for it.
        const looks = round === 'line' ? LOOKS.filter(({ mayStore }) => !twos || !mayStore).map((look) => ({ goal, ...look })) : [{ goal, brings: 0 }];
        for (const { goal, brings, mayStore } of looks) {
          const next = round === 'flip' ? pairCrosswise(ways, pool, width) : pairRound(ways, goal, round, pool, width, slices, brings, mayStore);
          if (next.length > 0) return next;
        }
      }
    }
    return [];
  };
  for (let round = 0; left() > 0; round++) {
    // When a round cannot be had as planned, what is left goes on from there.
    ways = pair(twos?.[round] && twos[round] <= left() ? [twos[round], ...ROUND_OF[left()]] : ROUND_OF[left()], round === 0);
    if (ways.length === 0) return null;
    ways.forEach((one) => marks.add(one));
  }
  const [end] = ways;
  return { end, steps: roundSteps(end, marks) };
}

function roundSteps(end: Pairing, marks: ReadonlySet<Pairing>): ReduceStep[] {
  const { home } = wholePool();
  const steps: ReduceStep[] = [];
  const path = pathTo(end);
  const { moves: turns } = written(path);
  let [moves, acts, had] = [[] as string[], [] as Act[], pairsAt(path[0].state, home)];
  let isCycle = false;
  /** Lining up begins with a slice of its own kind. It may add only two when one lies there already. */
  let isLine = false;
  /** Edges the slice joined, and those lined up since. */
  let [sliced, lined] = [0, 0];
  for (const [i, at] of path.entries()) {
    if (at.chunk) {
      const isTurn = isUpper(at.chunk);
      const now = pairsAt(at.offset === 0 ? at.state : after(at.state, RESTORE[at.offset]), home) & ~had;
      const place = moves.length;
      if (isTurn && at.offset !== 0) {
        sliced = pairsAt(at.state, home) & ~had;
        isLine = PLAIN_SLICES.includes(at.chunk);
        isCycle = !isLine && sliced !== 0;
        if (!isCycle) sliced = 0;
        acts.push({ at: place, kind: 'slice', colours: coloursOf(sliced) });
      } else if (isTurn) {
        acts.push({ at: place, kind: 'back', colours: coloursOf(now & ~sliced) });
      } else if (at.offset !== 0) {
        acts.push({ at: place, kind: isCycle ? 'swap' : 'line', colours: coloursOf(isCycle ? 0 : now & ~lined) });
        lined = now;
      } else if (acts.at(-1)?.kind !== 'bring') acts.push({ at: place, kind: 'bring', colours: [] });
      moves = joined(moves, turns[i]);
      // Where two turns became one, the next part begins with it.
      acts = acts.filter((act) => act.at < moves.length);
    }
    if (!marks.has(at) || moves.length === 0) continue;
    const pairs = pairsAt(at.state, home);
    steps.push({ id: 'edges', moves, colours: coloursOf(pairs & ~had), acts, round: isCycle ? 'cycle' : !isLine && countBits(pairs & ~had) === 2 ? 'flip' : 'line' });
    [moves, acts, had, isCycle, sliced, lined] = [[], [], pairs, false, 0, 0];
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
  /** The colour underneath at the end. */
  cross: number;
  steps: ReduceStep[];
  beats: number;
}
export type Method = 'yau' | 'redux';
export type FirstSlice = 'any' | 'Uw' | "Uw'";
/** Which colour comes after which when the last four centres are made. */
export type CentreOrder = 'any' | 'BOGR' | 'BRGO';
export interface Wanted {
  /** Colours the cross can have. */
  crosses: readonly number[];
  method: Method;
  /** With Yau: pairs the last eight edges as three, two and three. */
  inRounds: boolean;
  /** Which way the upper half goes first in those rounds. */
  firstSlice?: FirstSlice;
  centreOrder?: CentreOrder;
}
interface Begun {
  hold: number;
  cross: number;
  line: Line;
}

const UNEVEN_BEATS = 5;
const byBeats = (a: { line: Line }, b: { line: Line }) => a.line.beats - b.line.beats;

/** Turns the bottom where it is, instead of laying the cube on its side for it and back. */
export const standing = (moves: string[]) =>
  (moves[0] === 'z' && moves[1]?.[0] === 'L' && moves[1][1] !== 'w' && moves[2] === "z'" ? [moves[1].replace('L', 'D'), ...moves.slice(3)] : moves);

/** Three edges of the cross, the other centres and the last edge of the cross. */
function crossFirst(starts: Begun[], order: CentreOrder): Begun[] {
  return starts
    .flatMap(({ hold, cross, line }) => threeEdges(line, cross, ringOf(cross)).slice(0, KEPT).map((three) => ({ ...three, hold, cross })))
    .sort(byBeats).slice(0, KEPT)
    .flatMap(({ hold, cross, ...three }) => {
      const ring = ringOf(cross);
      return fourCentres(three, ring, order).flatMap((line) => {
        const colour = ring[three.open];
        const under = after(line.state, moveOf("z'"));
        const way = lastCross().flatMap((table, hold) => {
          const way = wayFrom(table, IN_ORDER.key([halfOf(under, cross, colour), halfOf(under, colour, cross)]));
          return way ? [chunkOf(["z'", ...split(TURNS_Y[hold]), ...way.moves])] : [];
        }).reduce<Chunk | null>((a, b) => (a && a.beats <= b.beats ? a : b), null);
        // When it lies there already, turning the cube over belongs to what comes next.
        return way ? [{ hold, cross, line: goOn(line, way, { id: 'cross-edge', colours: way.moves.length > 1 ? [[cross, colour]] : [] }) }] : [];
      });
    });
}

/** The side that is on top after turning the whole cube like this. */
const COMES_UP: Record<string, string> = { x: 'F', "x'": 'B', x2: 'D' };
/** Turns a side where it is, instead of turning the cube over for it and back. */
export const withoutTurningBack = (moves: readonly string[]) => moves.reduce<string[]>((all, move) => {
  const [before, top] = all.slice(-2);
  return before in COMES_UP && top?.[0] === 'U' && move === undo(before) ? [...all.slice(0, -2), COMES_UP[before] + top.slice(1)] : joined(all, [move]);
}, []);

/** Only the other centres. With nothing on the left to keep, the whole cube turns instead of three layers. */
function centresOnly(starts: Begun[], order: CentreOrder): Begun[] {
  return starts.flatMap(({ hold, cross, line }) =>
    [0, 1, 2, 3].flatMap((open) => fourCentres({ line, offset: (4 - open) % 4, open }, ringOf(cross), order)).map((own) => {
      const kept = own.steps.slice(0, line.steps.length);
      const steps: ReduceStep[] = [];
      let carried: string[] = [];
      for (const step of own.steps.slice(line.steps.length)) {
        const moves = step.moves.reduce<string[]>((all, move) => joined(all, [move.replace('3Rw', 'x')]), carried);
        carried = [];
        // The cube is turned for what comes next, not after what is done.
        while (moves.at(-1)?.[0] === 'x') carried.unshift(moves.pop()!);
        steps.push({ ...step, moves: withoutTurningBack(moves) });
      }
      const all = steps.flatMap(({ moves }) => moves);
      return { hold, cross, line: { state: after(line.state, doing(all)), beats: line.beats + beatsOf(all) + own.surprises, steps: [...kept, ...steps] } };
    }));
}

/** The easiest way found to centres and edges that are done, on one of these colours. */
export function reduce(stickers: Stickers, { crosses, method, inRounds, firstSlice, centreOrder = 'any' }: Wanted): Reduced | null {
  const given = fromColours(stickers);
  if (!given) return null;
  const starts = HOLDS.flatMap(({ name }, hold) => {
    const turns = split(name);
    const held = after(given, doing(turns));
    return crosses.flatMap((cross) => [cross, (cross + 3) % 6].map((first): Begun => {
      const one = wayFrom(firstCentre(), ALIKE.key(placesOf(held, first)))!;
      const line = goOn({ state: held, beats: beatsOf(turns) * 0.4, steps: [] }, one, { id: 'centre', colours: [[first]] });
      const second = (first + 3) % 6;
      const two = wayFrom(secondCentre(), ALIKE.key(placesOf(line.state, second)))!;
      const both = goOn(line, two, { id: 'centre', colours: [[second]] });
      // What goes underneath in the end is on the left until then.
      const turn = chunkOf([first === cross ? 'z' : "z'"]);
      return { hold, cross, line: { state: after(both.state, turn.does), beats: both.beats + turn.beats, steps: [...both.steps, { id: 'cross-edge', moves: turn.moves, colours: [] }] } };
    }));
  }).sort(byBeats).slice(0, KEPT / 2);
  const isRedux = method === 'redux';
  // One edge on top that is paired by chance makes it three, two and two, which is no shorter and ends less well.
  const isUneven = ({ line }: Begun) => inRounds && !isRedux && countPairs(line.state, upperPool().home) === 1 && countPairs(line.state, MIDDLE) === 0;
  const worth = (own: Begun) => own.line.beats + (isUneven(own) ? UNEVEN_BEATS : 0);
  const begun = (isRedux ? centresOnly : crossFirst)(starts, centreOrder).sort((a, b) => worth(a) - worth(b));

  let found: Reduced | null = null;
  for (const { hold, cross, line } of begun.slice(0, 2)) {
    // With Yau the cross is underneath by now.
    const over = isRedux ? ["z'"] : [];
    const start = after(line.state, doing(over));
    const pool = isRedux ? wholePool() : upperPool();
    const twos = isRedux ? byTwos(12 - countPairs(start, pool.home)) : null;
    const isFree = !isRedux && !inRounds;
    const free = isFree ? pairFreely(start, pool) : null;
    // One way of looking can come to nothing where the other does not.
    const inTwos = twos && Array.from({ length: 6 }, () => 2);
    const rounds = free ? null : pairInRounds(start, twos, isRedux ? 'any' : firstSlice) ?? (inTwos && pairInRounds(start, inTwos));
    const end = free ?? rounds?.end ?? pairFreely(start, pool);
    if (!end) continue;
    const beats = line.beats + end.beats;
    if (found && found.beats <= beats) continue;
    const edges = rounds?.steps ?? freeSteps(end, pool);
    // Turning the cube over belongs to what is done after it, and to what came before when nothing does.
    const before = [...line.steps, ...(over.length > 0 ? [{ id: 'cross-edge' as const, moves: over, colours: [] }] : [])];
    const isLoose = before.at(-1)!.colours.length === 0;
    if (isLoose && edges.length === 0) {
      const { moves } = before.pop()!;
      const last = before.pop();
      if (last) before.push({ ...last, moves: joined(last.moves, moves) });
    } else if (isLoose) {
      const { moves } = before.pop()!;
      edges[0] = { ...edges[0], moves: [...moves, ...edges[0].moves], acts: edges[0].acts?.map((act, i) => ({ ...act, at: i === 0 ? 0 : act.at + moves.length })) };
    }
    const steps = before.reduce<ReduceStep[]>((all, step) => {
      const last = all.at(-1);
      if (last && last.colours.length === 0) return [...all.slice(0, -1), { ...step, moves: joined(last.moves, step.moves) }];
      return [...all, step];
    }, []);
    found = { hold, cross, beats, steps: [...steps, ...edges].map((step) => ({ ...step, moves: standing(step.moves) })).filter(({ moves }) => moves.length > 0) };
  }
  return found;
}
