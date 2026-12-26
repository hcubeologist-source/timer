import { pieceAt, type Stickers } from '../core/cube3';
import { applyTurn4, asCube3, parseAlg4, SOLVED4 } from '../core/cube4';
import { FACES } from '../core/cubeNet';
import { PYRAMINX_SPOTS, SIDE_COLOURS } from '../core/pyraminx';
import { after, movesOf, split, undone, uprightAfter, type Cube } from './cube';
import { upright } from './guide';
import { is4x4, isPyraminx, isSkewb, isSmall, looksOf, type ListId } from './lists';
import { pyraminxCase } from './pyraminx';
import { skewbCase } from './skewb';

/*
 * Small drawings of cases, the way algorithm sheets show them: the top seen from above with the sides
 * around it, or for the last pair the cube seen from its front right corner. Yellow is on top.
 */

const [U, R, F, , L, B] = [...FACES].map((_, i) => i);
const faceOf = (sticker: number) => Math.floor(sticker / 9);
/** The colour of each side when yellow is on top and green in front. */
const COLOUR_OF = [...'DLFURB'];
const CORNERS = new Set([0, 2, 6, 8]);
const isCorner = (place: number) => CORNERS.has(place % 9);
const PAIR = new Set([...pieceAt(3, F, R), ...pieceAt(F, R)]);

/** The cube an algorithm is for. */
export function caseOf(alg: string): Cube {
  const moves = movesOf(split(alg));
  return undone(after(moves, uprightAfter(moves).moves));
}

/** The same for a 4x4, by its colours. */
const bigCaseOf = (alg: string): Stickers =>
  upright(asCube3(parseAlg4(alg).reverse().reduce((cube, turn) => applyTurn4(cube, { ...turn, way: turn.way === 1 ? -1 : 1 }), SOLVED4))!);

type Point = [number, number];
const quad = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}z`;
const box = (x: number, y: number, w: number, h: number) => quad([[x, y], [x + w, y], [x + w, y + h], [x, y + h]]);

/** The places seen from above and what to draw for them, for a cube of 2 or 3 to a side. */
function fromAbove(size: 2 | 3): [number, string][] {
  const cell = 66 / size;
  const gap = 1.4;
  const at = (i: number) => (size === 3 ? i : i * 2);
  return Array.from({ length: size }, (_, i) => i).flatMap((i) => [
    ...Array.from({ length: size }, (_, k): [number, string] =>
      [at(i) * 3 + at(k), box(17 + k * cell + gap, 17 + i * cell + gap, cell - 2 * gap, cell - 2 * gap)]),
    [B * 9 + 2 - at(i), box(17 + i * cell + gap, 6, cell - 2 * gap, 8)] as [number, string],
    [F * 9 + at(i), box(17 + i * cell + gap, 86, cell - 2 * gap, 8)] as [number, string],
    [L * 9 + at(i), box(6, 17 + i * cell + gap, 8, cell - 2 * gap)] as [number, string],
    [R * 9 + 2 - at(i), box(86, 17 + i * cell + gap, 8, cell - 2 * gap)] as [number, string],
  ]);
}

/** A point of the cube, 3 to a side, counted from the back left bottom, on paper. */
const onPaper = (x: number, y: number, z: number): Point => [50 + (x - z) * 15, 28.5 + (x + z) * 7.6 - (y - 1.5) * 15.8];

const fromCorner: [number, string][] = Array.from({ length: 9 }, (_, i) => i).flatMap((i) => {
  const [row, column, e] = [Math.floor(i / 3), i % 3, 0.06];
  const [a, b, c, d] = [column + e, column + 1 - e, row + e, row + 1 - e];
  return [
    [U * 9 + i, quad([onPaper(a, 3, c), onPaper(b, 3, c), onPaper(b, 3, d), onPaper(a, 3, d)])],
    [F * 9 + i, quad([onPaper(a, 3 - c, 3), onPaper(b, 3 - c, 3), onPaper(b, 3 - d, 3), onPaper(a, 3 - d, 3)])],
    [R * 9 + i, quad([onPaper(3, 3 - c, 3 - a), onPaper(3, 3 - c, 3 - b), onPaper(3, 3 - d, 3 - b), onPaper(3, 3 - d, 3 - a)])],
  ] as [number, string][];
});

const ABOVE = { 2: fromAbove(2), 3: fromAbove(3) };

/** How wide a drawing is. All are 100 across, and as high as they have to be. */
export const boxOf = (list: ListId) => (isPyraminx(list) ? '0 0 100 45' : '0 0 100 100');

/** The left, front and right side of a Pyraminx laid flat, side by side. They hang from the corner on top. */
const FAN: Record<number, Point[]> = (() => {
  const [top, reach] = [[50, 1.5], 49] as const;
  const rim = [180, 120, 60, 0].map((degrees): Point => [top[0] + reach * Math.cos((degrees * Math.PI) / 180), top[1] + reach * Math.sin((degrees * Math.PI) / 180)]);
  // For the side across from R, F's side and the side across from L: the places of U, L, R and B.
  const none: Point = [0, 0];
  const up: Point = [top[0], top[1]];
  return { 2: [up, rim[1], none, rim[0]], 3: [up, rim[1], rim[2], none], 1: [up, none, rim[2], rim[3]] };
})();
/** How far a sticker is drawn in from its edge. */
const INSET = 0.12;
const flatPyraminx = PYRAMINX_SPOTS.map(({ side, outline }) => {
  if (side === 0) return null; // underneath
  const points = outline.map((point): Point => [0, 1].map((i) => point.reduce((sum, n, corner) => sum + (n / 3) * FAN[side][corner][i], 0)) as Point);
  const middle = [0, 1].map((i) => points.reduce((sum, point) => sum + point[i] / 3, 0));
  return quad(points.map(([x, y]) => [x + (middle[0] - x) * INSET, y + (middle[1] - y) * INSET]));
});

/** The top of a Skewb with the upper half of the sides around it. */
const ABOVE_SKEWB: [number, string][] = (() => {
  const drawn = (points: Point[]) => {
    const middle = [0, 1].map((i) => points.reduce((sum, point) => sum + point[i] / points.length, 0));
    return quad(points.map(([x, y]) => [x + (middle[0] - x) * 0.1, y + (middle[1] - y) * 0.1]));
  };
  const [from, wide, deep] = [23, 54, 36];
  const to = from + wide;
  const top = (points: Point[]) => drawn(points.map(([x, y]) => [from + wide * x, from + wide * y]));
  // Along a side from left to right as it is seen, and outwards.
  const sides: [number, (along: number, out: number) => Point][] = [
    [F, (along, out) => [from + wide * along, to + 1.5 + deep * out]], [R, (along, out) => [to + 1.5 + deep * out, to - wide * along]],
    [B, (along, out) => [to - wide * along, from - 1.5 - deep * out]], [L, (along, out) => [from - 1.5 - deep * out, from + wide * along]],
  ];
  return [
    [0, top([[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]])],
    [1, top([[0, 0], [0.5, 0], [0, 0.5]])], [2, top([[1, 0], [1, 0.5], [0.5, 0]])], [3, top([[0, 1], [0, 0.5], [0.5, 1]])], [4, top([[1, 1], [0.5, 1], [1, 0.5]])],
    ...sides.flatMap(([side, at]): [number, string][] => [
      [side * 5, drawn([at(0.5, 0), at(1, 0.5), at(0, 0.5)])], [side * 5 + 1, drawn([at(0, 0), at(0.5, 0), at(0, 0.5)])], [side * 5 + 2, drawn([at(1, 0), at(1, 0.5), at(0.5, 0)])],
    ]),
  ];
})();

/** The top of a 4x4 with the sides around it. Its edges are whole, so both halves show the same. */
const ABOVE4 = (() => {
  const cell = 17;
  const gap = 0.35;
  const four = [0, 1, 2, 3];
  /** The place on a 3x3 for each of four in a row. */
  const at = [0, 1, 1, 2];
  const to = (i: number) => 16 + i * cell + gap;
  const size = cell - 2 * gap;
  return four.flatMap((i): [number, string][] => [
    ...four.map((k): [number, string] => [at[i] * 3 + at[k], box(to(k), to(i), size, size)]),
    [B * 9 + 2 - at[i], box(to(i), 6, size, 7.5)], [F * 9 + at[i], box(to(i), 86.5, size, 7.5)],
    [L * 9 + at[i], box(6, to(i), 7.5, size)], [R * 9 + 2 - at[i], box(86.5, to(i), 7.5, size)],
  ]);
})();
/** Round the top: the sides from the back on clockwise, and where the edges and corners between them are on paper. */
const RING = [B, R, F, L];
const EDGE_AT: Point[] = [[50, 24.5], [75.5, 50], [50, 75.5], [24.5, 50]];
const CORNER_AT: Point[] = [[75.5, 24.5], [75.5, 75.5], [24.5, 75.5], [24.5, 24.5]];

/** Arrows from every piece on top to where it goes, for whichever turn of the top moves the fewest. */
function arrowsOf(cube: Stickers): string {
  const centre = (side: number) => RING.findIndex((own) => cube[own * 9 + 4] === cube[side * 9 + 1]);
  const edges = RING.map(centre);
  // A corner is known by the colour on the side before it, going clockwise.
  const corners = RING.map((side) => RING.findIndex((own) => cube[own * 9 + 4] === cube[side * 9]));
  const ways = [0, 1, 2, 3].map((turn) => [edges, corners].map((goes) => goes.map((to) => (to + turn) % 4)));
  // Corners that stay are the easier way to see a case.
  const moved = ([edges, corners]: number[][]) => [...edges, ...corners, ...corners].filter((to, i) => to !== i % 4).length;
  const [edgesTo, cornersTo] = ways.reduce((a, b) => (moved(b) < moved(a) ? b : a));
  const lines = ([[edgesTo, EDGE_AT], [cornersTo, CORNER_AT]] as const).flatMap(([goes, at]) => goes.flatMap((to, from) => {
    if (to === from) return [];
    // Two that change places share one line with a head at each end.
    const isSwap = goes[to] === from;
    if (isSwap && to < from) return [];
    const [a, b] = [at[from], at[to]];
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [x, y] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    const head = ([px, py]: Point, way: 1 | -1) =>
      [1, -1].map((side) => `M${(px - way * x * 7 - side * y * 5.5).toFixed(1)} ${(py - way * y * 7 + side * x * 5.5).toFixed(1)}L${px.toFixed(1)} ${py.toFixed(1)}`).join('');
    return [`M${a.map((n) => n.toFixed(1)).join(' ')}L${b.map((n) => n.toFixed(1)).join(' ')}${head(b, 1)}${isSwap ? head(a, -1) : ''}`];
  }));
  return lines.join('');
}

/** Whether the top is done before an algorithm of a Skewb. */
const isForCentres = (alg: string) => skewbCase(alg).slice(0, 5).every((side) => side === U);

/** One colour of a drawing, a face letter. An empty one is for stickers that say nothing about the case. */
export type Paint = [face: string, d: string, kind?: 'home' | 'arrows'];

/** What to draw for a case. On a Pyraminx, what is home already is marked, and on a 4x4 there are arrows over it all. */
export function pictureOf(list: ListId, alg: string): Paint[] {
  const paths = new Map<string, string>();
  const fill = (colour: string, d: string) => paths.set(colour, (paths.get(colour) ?? '') + d);
  if (isPyraminx(list)) {
    const home = new Map<string, string>();
    pyraminxCase(alg).forEach((colour, place) => {
      const d = flatPyraminx[place];
      if (!d) return;
      const isHome = PYRAMINX_SPOTS[place].side === SIDE_COLOURS.indexOf(colour as (typeof SIDE_COLOURS)[number]);
      const own = isHome ? home : paths;
      own.set(FACES[colour], (own.get(FACES[colour]) ?? '') + d);
    });
    return [...[...home].map(([face, d]): Paint => [face, d, 'home']), ...paths];
  }
  if (isSkewb(list)) {
    const sides = skewbCase(alg);
    // Of an algorithm for the top, only the colour of the top matters.
    const isForTop = list === 'skewb-intermediate' && !isForCentres(alg);
    for (const [place, d] of ABOVE_SKEWB) fill(isForTop && sides[place] !== U ? '' : COLOUR_OF[sides[place]], d);
    return [...paths];
  }
  if (is4x4(list)) {
    const cube = bigCaseOf(alg);
    if (list === '4x4-oll-parity') {
      for (const [place, d] of ABOVE4) fill(cube[place] === U ? COLOUR_OF[U] : '', d);
      return [...paths];
    }
    for (const [place, d] of ABOVE4) fill(COLOUR_OF[cube[place]], d);
    return [...paths, ['', arrowsOf(cube), 'arrows']];
  }
  const cube = caseOf(alg);
  const looks = looksOf(list);
  const isTold = (place: number) => {
    const sticker = cube[place];
    if (faceOf(sticker) === U && looks !== 'layer') return true;
    if (looks === 'layer') return true;
    return looks === 'corners' ? isCorner(place) : looks === 'slot' && PAIR.has(sticker);
  };
  for (const [place, d] of looks === 'slot' ? fromCorner : ABOVE[isSmall(list) ? 2 : 3]) {
    fill(isTold(place) ? COLOUR_OF[faceOf(cube[place])] : '', d);
  }
  return [...paths];
}

/** The sides somebody sees of a puzzle, as one drawing each: top, front and right. */
export const SIDES_SEEN = {
  cube: [
    quad([onPaper(0, 3, 0), onPaper(3, 3, 0), onPaper(3, 3, 3), onPaper(0, 3, 3)]),
    quad([onPaper(0, 3, 3), onPaper(3, 3, 3), onPaper(3, 0, 3), onPaper(0, 0, 3)]),
    quad([onPaper(3, 3, 3), onPaper(3, 3, 0), onPaper(3, 0, 0), onPaper(3, 0, 3)]),
  ],
  /** Only the front and the right can be seen. */
  pyraminx: [quad([[49, 6], [5, 68], [57, 94]]), quad([[49, 6], [57, 94], [95, 64]])],
};
