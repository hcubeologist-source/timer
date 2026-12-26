import { applyTurn, axisOf, faceTurn, opposite, pieceAt, SOLVED, sourceOf, SPOTS, type LayerTurn, type Stickers } from './cube3';
import { NORMALS } from './cubeNet';
import { nameOll, namePll } from './lastLayer';
import { movesOf, positions, readNaturally, readTurns, type Move, type Turn } from './recording';
import { Timeline } from './replay';
import type { Solve } from './types';

export const METHODS = { cfop: 'CFOP', roux: 'Roux', zz: 'ZZ', lbl: 'Layer by layer' } as const;
export type Method = keyof typeof METHODS;

/** Steps of the same part are added up and share a colour, such as the four pairs of F2L. */
export interface Part {
  id: string;
  name: string;
}
export const PARTS: Record<Method, Part[]> = {
  cfop: [{ id: 'cross', name: 'Cross' }, { id: 'f2l', name: 'F2L' }, { id: 'oll', name: 'OLL' }, { id: 'pll', name: 'PLL' }],
  roux: [
    { id: 'first', name: 'First block' }, { id: 'second', name: 'Second block' },
    { id: 'cmll', name: 'CMLL' }, { id: 'lse', name: 'Last six edges' },
  ],
  zz: [{ id: 'eoline', name: 'EO and line' }, { id: 'f2l', name: 'F2L' }, { id: 'oll', name: 'OLL' }, { id: 'pll', name: 'PLL' }],
  lbl: [
    { id: 'cross', name: 'Cross' }, { id: 'corners', name: 'First layer' }, { id: 'middle', name: 'Second layer' },
    { id: 'top', name: 'Top cross' }, { id: 'last', name: 'Last layer' },
  ],
};

export interface Step {
  id: string;
  name: string;
  /** Place of its part in PARTS. */
  part: number;
  /** Which case it was, such as "T Perm", or "Skipped". */
  detail?: string;
  /** Colours of the pieces it solved, as faces. */
  colours?: number[];
  /** Milliseconds since the first turn. */
  from: number;
  to: number;
  /** The wait before its first turn: finding the pieces, or recognising the case. */
  pause: number;
  /** Reported quarter turns done before it and after it. */
  start: number;
  end: number;
  /** Moves, counting a half turn or a slice as one. */
  turns: number;
  /** Set on the step in which an unsolved cube was put down: one turn was left to do, or more. */
  left?: 'turn' | 'more';
}

/** The time around the turns, when a timer timed the solve and a smart cube recorded it. */
export interface Hands {
  /** From the start of the clock to the first turn. */
  pickup: number;
  /** From the last turn to the end. */
  drop: number;
}

export interface Splits {
  method: Method;
  /** Up to the one that was not finished, if there is one. With a single turn left the others are there too. */
  steps: Step[];
  /** From the first turn to the last. */
  ms: number;
  hands: Hands | null;
  /** Moves in the whole solve. */
  turns: number;
  /** Face underneath while solving. */
  bottom: number;
}

/** Places that must show given colours. */
interface Target {
  places: number[];
  colours: number[];
}

const meets = (cube: Stickers, { places, colours }: Target) => {
  for (let i = 0; i < places.length; i++) if (cube[places[i]] !== colours[i]) return false;
  return true;
};
const faceOf = (place: number) => Math.floor(place / 9);
const solved = (places: number[]): Target => ({ places, colours: places.map(faceOf) });
const both = (...targets: Target[]): Target => ({
  places: targets.flatMap((t) => t.places),
  colours: targets.flatMap((t) => t.colours),
});

const FACE_IDS = [0, 1, 2, 3, 4, 5];
const around = (face: number) => FACE_IDS.filter((other) => axisOf(other) !== axisOf(face));

/** What has to be in place around each face for it to count as a finished bottom. */
const LAYERS = FACE_IDS.map((down) => {
  const sides = around(down);
  const slots = sides.flatMap((a) =>
    sides.filter((b) => b > a && axisOf(a) !== axisOf(b)).map((b) => ({
      colours: [a, b],
      corner: solved(pieceAt(down, a, b)),
      pair: solved([...pieceAt(down, a, b), ...pieceAt(a, b)]),
    })),
  );
  const top = opposite(down);
  const face = Array.from({ length: 9 }, (_, i) => top * 9 + i);
  return {
    cross: solved(sides.flatMap((side) => pieceAt(down, side))),
    slots,
    top: solved(face),
    topEdges: solved(sides.flatMap((side) => pieceAt(top, side)).filter((place) => faceOf(place) === top)),
  };
});

/** The same target, met by a cube whose given turns are still to be made. */
const before = (turns: LayerTurn[], { places, colours }: Target): Target => ({
  // Where a sticker ends up after the turns is where it came from before them.
  places: turns.reduceRight((wanted, turn) => wanted.map((place) => sourceOf(turn)[place]), places),
  colours,
});

const times = (count: number, turns: LayerTurn[]) => Array.from({ length: count }, () => turns).flat();

/**
 * The two blocks of Roux, for each pair of sides and each bottom between them. Middle slice turns carry
 * the centres along, so the blocks count as solved wherever they are around the axis, as long as both
 * are in the same place.
 */
const BLOCKS = [0, 1, 2].flatMap((axis) => {
  const [right, left] = FACE_IDS.filter((face) => axisOf(face) === axis);
  return around(right).map((down) => {
    const ends = around(right).filter((face) => axisOf(face) !== axisOf(down));
    const block = (side: number) =>
      solved([...pieceAt(down, side), ...ends.flatMap((end) => [...pieceAt(down, side, end), ...pieceAt(side, end)])]);
    const top = opposite(down);
    const corners = solved(ends.flatMap((end) => [...pieceAt(top, right, end), ...pieceAt(top, left, end)]));
    const topTurn: LayerTurn = { axis: axisOf(top), layer: NORMALS[top][axisOf(top)] as 1 | -1, way: 1 };
    const outer: LayerTurn[] = [1, -1].map((layer) => ({ axis: axis as 0 | 1 | 2, layer: layer as 1 | -1, way: 1 }));
    return {
      down,
      sides: [right, left],
      places: [0, 1, 2, 3].map((offset) => {
        const blocks = [right, left].map((side) => before(times(offset, outer), block(side)));
        return {
          blocks,
          corners: [0, 1, 2, 3].map((spin) => before([...times(offset, outer), ...times(spin, [topTurn])], both(corners))),
        };
      }),
    };
  });
});

/** For each axis, how to tell whether an edge can be solved without a quarter turn of the faces on that axis. */
const EDGES = SPOTS.flatMap((spot, i) => {
  if (spot.at.filter((n) => n !== 0).length !== 2) return [];
  const other = SPOTS.findIndex((s, j) => j > i && s.at.every((n, axis) => n === spot.at[axis]));
  return other < 0 ? [] : [[i, other]];
});

export function edgesOriented(cube: Stickers, axis: number): boolean {
  const main = (axis + 1) % 3;
  return EDGES.every(([a, b]) => {
    const axes = [axisOf(faceOf(a)), axisOf(faceOf(b))];
    const telling = axes[0] === main || (axes[0] === axis && axes[1] !== main) ? a : b;
    const [colour, beside] = [cube[telling], cube[telling === a ? b : a]].map((face) => axisOf(face));
    return colour === main || (colour === axis && beside !== main);
  });
}

/** The first position from `from` on where the test holds, or Infinity when a solve ended before that. */
function first(cubes: readonly Stickers[], from: number, test: (cube: Stickers) => boolean): number {
  for (let i = from; i < cubes.length; i++) if (test(cubes[i])) return i;
  return Infinity;
}

/** The option whose numbers come first, looking at the later ones only where the earlier are the same. */
const earliest = <T>(options: readonly T[], numbers: (option: T) => number[]): T =>
  options.reduce((best, option) => {
    const [ours, theirs] = [numbers(best), numbers(option)];
    const at = ours.findIndex((n, i) => n !== theirs[i]);
    return at >= 0 && theirs[at] < ours[at] ? option : best;
  });

/** When each stage was first reached with the given face underneath. */
function layersFrom(cubes: readonly Stickers[], down: number) {
  const { cross, slots, top } = LAYERS[down];
  const crossed = first(cubes, 0, (cube) => meets(cube, cross));
  const pairs: { at: number; colours?: number[] }[] = [];
  const count = (cube: Stickers) => (meets(cube, cross) ? slots.filter(({ pair }) => meets(cube, pair)) : []);
  const known = new Set<object>();
  let at = crossed;
  for (let wanted = 1; wanted <= 4; wanted++) {
    at = first(cubes, at, (cube) => count(cube).length >= wanted);
    if (at === Infinity) {
      pairs.push({ at }); // which one it was going to be cannot be known
      continue;
    }
    const fresh = count(cubes[at]).find((slot) => !known.has(slot)) ?? slots.find((slot) => !known.has(slot))!;
    known.add(fresh);
    pairs.push({ at, colours: fresh.colours });
  }
  const f2l = at;
  const oriented = first(cubes, f2l, (cube) => meets(cube, top) && meets(cube, cross) && slots.every(({ pair }) => meets(cube, pair)));
  return { down, crossed, pairs, f2l, oriented };
}
type Layers = ReturnType<typeof layersFrom>;

function blocksFrom(cubes: readonly Stickers[], { down, sides, places }: (typeof BLOCKS)[number]) {
  const second = first(cubes, 0, (cube) => places.some(({ blocks }) => blocks.every((block) => meets(cube, block))));
  const whenDone = [0, 1].map((side) => first(cubes, 0, (cube) => places.some(({ blocks }) => meets(cube, blocks[side]))));
  const side = whenDone[0] <= whenDone[1] ? 0 : 1;
  const cmll = first(cubes, second, (cube) =>
    places.some(({ blocks, corners }) => blocks.every((block) => meets(cube, block)) && corners.some((c) => meets(cube, c))),
  );
  return { down, first: Math.min(whenDone[side], second), second, cmll, colours: [[down, sides[side]], [down, sides[1 - side]]] };
}
type Blocks = ReturnType<typeof blocksFrom>;

/** Edge orientation and the two bottom edges it leaves alone, for the better of the two axes. */
function lineFrom(cubes: readonly Stickers[], { down, f2l }: Layers) {
  const options = [0, 1, 2].filter((axis) => axis !== axisOf(down)).map((axis) => {
    const ends = FACE_IDS.filter((face) => axisOf(face) === axis);
    const line = solved(ends.flatMap((end) => pieceAt(down, end)));
    const at = first(cubes, 0, (cube) => meets(cube, line) && edgesOriented(cube, axis));
    if (at === Infinity) return { at, kept: false, ends };
    // A half turn of a front or back face passes through a position where four edges look wrong.
    const kept = cubes.slice(at, f2l + 1).every((cube, i, all) => edgesOriented(cube, axis) || i + 1 >= all.length || edgesOriented(all[i + 1], axis));
    return { at, kept, ends };
  });
  return options.reduce((best, option) => (Number(option.kept) - Number(best.kept) || best.at - option.at) > 0 ? option : best);
}

function firstLayerAt(cubes: readonly Stickers[], { down, crossed }: Layers): number {
  const { cross, slots } = LAYERS[down];
  return first(cubes, crossed, (cube) => meets(cube, cross) && slots.every(({ corner }) => meets(cube, corner)));
}

interface Mark {
  id: string;
  name: string;
  part: number;
  at: number;
  detail?: string;
  colours?: number[];
}

/**
 * Splits a solve into the steps of a method. Each step ends the first time everything up to it is in
 * place. Without a method it is recognised from the order things were solved in. Null when the solve
 * does not follow the method, or is not a recording. A cube that was not solved in the `end` has its
 * steps up to the one it was put down in.
 */
export function splitSolve(turns: readonly Turn[], wanted: Method | null = null, end: Stickers = SOLVED): Splits | null {
  if (turns.length < 8) return null;
  // With one turn left, the solve is split as if it had been made.
  const missing = turnsLeft(end);
  const cubes = [...positions(turns, end), ...(missing ?? [])];
  const last = missing ? cubes.length - 1 : Infinity;

  // Only the real bottom has a finished F2L before the end, so the earliest one tells which it was.
  // Without any, it is the one that came closest.
  const bottoms = FACE_IDS.map((down) => layersFrom(cubes, down));
  const layers = earliest(bottoms, ({ f2l, crossed, pairs }) =>
    f2l < Infinity ? [f2l, crossed] : [f2l, pairs[2].at, pairs[1].at, pairs[0].at, crossed],
  );
  // ZZ has no cross until its second block, so half a solve is told by its line instead.
  const lined = layers.f2l < Infinity ? layers : earliest(bottoms, (option) => {
    const { at, kept } = lineFrom(cubes, option);
    return [kept ? at : Infinity, at];
  });
  const blocks = earliest(BLOCKS.map((option) => blocksFrom(cubes, option)), ({ first: one, second }) => [second, one]);

  const method = wanted ?? recognise(cubes, layers, lined, blocks, last);
  if (!method) return null;
  const marks = method === 'roux' ? rouxMarks(blocks, last) : layerMarks(method, cubes, method === 'zz' ? lined : layers, last);
  if (marks[0].at >= last) return null;
  const { down } = method === 'roux' ? blocks : method === 'zz' ? lined : layers;
  return { method, bottom: down, ms: turns.at(-1)!.at, hands: null, ...measure(turns, marks, down, missing ? 'turn' : 'more') };
}

/** The cube after the one turn that would solve it, by quarter turns. Empty when it is solved, null when it takes more. */
function turnsLeft(end: Stickers): Stickers[] | null {
  const isSolved = (cube: Stickers) => cube.every((colour, place) => colour === SOLVED[place]);
  if (isSolved(end)) return [];
  for (const face of FACE_IDS) {
    for (const way of [1, -1] as const) {
      const once = applyTurn(end, faceTurn(face, way));
      if (isSolved(once)) return [once];
      const twice = applyTurn(once, faceTurn(face, way));
      if (isSolved(twice)) return [once, twice];
    }
  }
  return null;
}

/** `last` is where the cube was solved, or Infinity. */
function recognise(cubes: readonly Stickers[], layers: Layers, lined: Layers, blocks: Blocks, last: number): Method | null {
  // With Roux both blocks stand before the cross under them does. With the others the cross comes first.
  const crossUnderBlocks = first(cubes, 0, (cube) => meets(cube, LAYERS[blocks.down].cross));
  if (blocks.second < Math.min(crossUnderBlocks, layers.f2l) && (last === Infinity || blocks.cmll < last - 2)) return 'roux';
  const line = lineFrom(cubes, lined);
  // Half a solve with a block from before any cross is one of these two.
  if (layers.f2l === Infinity && blocks.first < layers.crossed) return line.kept && line.at < blocks.first ? 'zz' : 'roux';
  if (layers.crossed === Infinity) return null;
  if (last < Infinity && layers.f2l >= last - 2) return null;
  // Edges are sometimes all oriented by luck once a CFOP cross is done, so only a line without its cross counts.
  if (line.kept && line.at < layers.crossed && layers.crossed > first(cubes, line.at, (cube) => LAYERS[lined.down].slots.some(({ pair }) => meets(cube, pair)))) return 'zz';
  const firstLayer = firstLayerAt(cubes, layers);
  const pairsByThen = layers.pairs.filter(({ at }) => at <= firstLayer).length;
  return firstLayer < layers.f2l && pairsByThen <= 1 ? 'lbl' : 'cfop';
}

function rouxMarks({ first: one, second, cmll, colours }: Blocks, last: number): Mark[] {
  const names = PARTS.roux;
  return [
    { ...names[0], part: 0, at: one, colours: colours[0] },
    { ...names[1], part: 1, at: second, colours: colours[1] },
    { ...names[2], part: 2, at: cmll, ...(cmll === second && { detail: 'Skipped' }) },
    { ...names[3], part: 3, at: last },
  ];
}

function layerMarks(method: 'cfop' | 'zz' | 'lbl', cubes: readonly Stickers[], layers: Layers, last: number): Mark[] {
  const { down, crossed, pairs, f2l, oriented } = layers;
  const names = PARTS[method];
  if (method === 'lbl') {
    const topCross = first(cubes, f2l, (cube) => meets(cube, LAYERS[down].topEdges) && meets(cube, LAYERS[down].cross) && LAYERS[down].slots.every(({ pair }) => meets(cube, pair)));
    const ends = [crossed, Math.min(firstLayerAt(cubes, layers), f2l), f2l, topCross, last];
    return names.map((part, i) => ({ ...part, part: i, at: ends[i], ...(i === 0 && { colours: [down] }) }));
  }
  const lastLayer: Mark[] = [
    { ...names[2], part: 2, at: oriented, detail: (f2l < Infinity && nameOll(cubes[f2l], down)) || undefined },
    { ...names[3], part: 3, at: last, detail: (oriented < Infinity && namePll(cubes[oriented], down)) || undefined },
  ];
  if (method === 'cfop') {
    return [
      { ...names[0], part: 0, at: crossed, colours: [down] },
      ...pairs.map((pair, i): Mark => ({ id: `pair${i + 1}`, name: `Pair ${i + 1}`, part: 1, at: pair.at, colours: pair.colours })),
      ...lastLayer,
    ];
  }
  const line = lineFrom(cubes, layers);
  const at = Math.min(line.at, f2l);
  const sides = around(down).filter((face) => !line.ends.includes(face));
  const { slots, cross } = LAYERS[down];
  const done = sides.map((side) => {
    const block = both(solved(pieceAt(down, side)), ...slots.filter(({ colours }) => colours.includes(side)).map(({ pair }) => pair));
    return first(cubes, at, (cube) => meets(cube, block) && line.ends.every((end) => meets(cube, solved(pieceAt(down, end)))));
  });
  const [one, two] = done[0] <= done[1] ? sides : [sides[1], sides[0]];
  const f2lDone = first(cubes, at, (cube) => meets(cube, cross) && slots.every(({ pair }) => meets(cube, pair)));
  return [
    { ...names[0], part: 0, at, colours: [down] },
    { id: 'block1', name: 'First block', part: 1, at: Math.min(...done, f2lDone), ...(done.some((n) => n < Infinity) && { colours: [down, one] }) },
    { id: 'block2', name: 'Second block', part: 1, at: f2lDone, colours: [down, two] },
    ...lastLayer,
  ];
}

/** Times and counts between the marks. What is `left` is said of the first one the turns do not get to. */
function measure(turns: readonly Turn[], marks: readonly Mark[], down: number, left: 'turn' | 'more'): { steps: Step[]; turns: number } {
  let start = 0;
  let turnsBefore = 0;
  const unfinished = marks.findIndex(({ at }) => at > turns.length);
  const steps = marks.slice(0, unfinished >= 0 && left === 'more' ? unfinished + 1 : undefined).map(({ at, ...mark }, i): Step => {
    const end = Math.min(turns.length, Math.max(start, at));
    const from = start === 0 ? 0 : turns[start - 1].at;
    const to = end === 0 ? 0 : turns[end - 1].at;
    const count = countMoves(movesOf(turns.slice(start, end), undefined, down));
    const step = { ...mark, from, to, start, end, turns: count, pause: end > start ? turns[start].at - from : 0, ...(i === unfinished && { left }) };
    start = end;
    turnsBefore += count;
    return step;
  });
  return { steps, turns: turnsBefore };
}

/** A half turn is reported as two quarter turns, and counts as one move. */
export function countMoves(moves: readonly Move[]): number {
  let count = 0;
  let half = false;
  moves.forEach((move, i) => {
    half = i > 0 && moves[i - 1].name === move.name && !half;
    if (!half) count++;
  });
  return count;
}

export function handsOf({ turns, pickup, ms }: Pick<Solve, 'turns' | 'pickup' | 'ms'>): Hands | null {
  if (turns === undefined || pickup === undefined) return null;
  const drop = ms - pickup - Number(turns.slice(turns.lastIndexOf('@') + 1));
  // Turns are saved in whole milliseconds, so it can be one off.
  return pickup >= 0 && drop >= -1 ? { pickup, drop: Math.max(0, drop) } : null;
}

/** What to say about the step an unsolved cube was put down in. */
export function wordsForLeft({ left, turns }: Pick<Step, 'left' | 'turns'>, penalty: Solve['penalty']): string | null {
  if (!left) return null;
  if (left === 'turn') return penalty === 2000 ? 'One turn left, +2' : 'One turn left';
  return `Not ${turns === 0 ? 'started' : 'finished'}${penalty === 'dnf' ? ', DNF' : ''}`;
}

/** The time of the solve, from the start of the clock to the end. */
export const wholeOf = ({ ms, hands }: Pick<Splits, 'ms' | 'hands'>) => ms + (hands ? hands.pickup + hands.drop : 0);

const cache = new WeakMap<Solve, Map<Method | null, Splits | null>>();

/** How the cube was left, for a solve that ended unsolved. */
const endOf = ({ end }: Solve): Stickers | undefined => (end ? Uint8Array.from(end, (letter) => 'URFDLB'.indexOf(letter)) : undefined);

/** The splits of a saved solve, worked out once. Null when it has no recording, or no step was finished. */
export function splitsOf(solve: Solve, method: Method | null): Splits | null {
  if (!solve.turns) return null;
  let known = cache.get(solve);
  if (!known) cache.set(solve, (known = new Map()));
  if (!known.has(method)) {
    const turns = readTurns(solve.turns);
    const splits = turns && splitSolve(turns, method, endOf(solve));
    known.set(method, splits && { ...splits, hands: handsOf(solve) });
  }
  return known.get(method)!;
}

/** The moves as they look with the solved layer underneath, which is how most people hold the cube. */
export function replayOf(solve: Solve, splits: Splits | null) {
  const turns = solve.turns ? readTurns(solve.turns) : null;
  if (!turns) return null;
  const { hold, moves } = readNaturally(
    turns, splits?.bottom ?? null, splits?.steps.map(({ start }) => start) ?? [], splits !== null && splits.method !== 'roux',
  );
  const start = hold.turns.reduce(applyTurn, positions(turns, endOf(solve))[0]);
  return { hold: hold.name, start, moves, timeline: new Timeline(start, moves), end: moves.reduce(applyTurn, start) };
}
