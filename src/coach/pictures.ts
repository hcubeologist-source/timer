import { pieceAt, type Stickers } from '../core/cube3';
import { applyTurn4, asCube3, parseAlg4, SOLVED4 } from '../core/cube4';
import { FACES } from '../core/cubeNet';
import { PYRAMINX_SPOTS } from '../core/pyraminx';
import { after, movesOf, split, undone, uprightAfter, type Cube } from './cube';
import { upright } from './guide';
import { is4x4, isPyraminx, isSmall, looksOf, type ListId } from './lists';
import { pyraminxCase } from './pyraminx';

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

/** U in the middle, L, R and B around it, as a Pyraminx looks from above. They lie outside, as the tips are left out. */
const PYRAMINX_CORNERS: Point[] = [[50, 60], [-16, 98], [116, 98], [50, -16]];
/** How far a sticker is drawn in from its edge. */
const INSET = 0.1;
const fromAbovePyraminx = PYRAMINX_SPOTS.map(({ side, near, outline }) => {
  if (side === 0 || Math.max(...near) > 2) return null; // underneath, or a tip
  const points = outline.map((point): Point => [0, 1].map((i) => point.reduce((sum, n, corner) => sum + (n / 3) * PYRAMINX_CORNERS[corner][i], 0)) as Point);
  const middle = [0, 1].map((i) => points.reduce((sum, point) => sum + point[i] / 3, 0));
  return quad(points.map(([x, y]) => [x + (middle[0] - x) * INSET, y + (middle[1] - y) * INSET]));
});

/** What to fill in which colour, a face letter. An empty one is for stickers that say nothing about the case. */
export function pictureOf(list: ListId, alg: string): [string, string][] {
  const paths = new Map<string, string>();
  const fill = (colour: string, d: string) => paths.set(colour, (paths.get(colour) ?? '') + d);
  if (isPyraminx(list)) {
    pyraminxCase(alg).forEach((colour, place) => fromAbovePyraminx[place] && fill(FACES[colour], fromAbovePyraminx[place]));
    return [...paths];
  }
  if (is4x4(list)) {
    const cube = bigCaseOf(alg);
    for (const [place, d] of ABOVE[3]) fill(COLOUR_OF[cube[place]], d);
    return [...paths];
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
  pyraminx: [quad([[48, 8], [6, 70], [54, 92]]), quad([[48, 8], [54, 92], [94, 66]])],
};
