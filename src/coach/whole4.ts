import { opposite, pieceAt, type Stickers } from '../core/cube3';
import { SPOTS4 } from '../core/cube4';
import { fromColours } from './cube';
import { upright } from './guide';
import { isUniform } from './positions';

/* What is whole on a 4x4, and what a 3x3 never has. */

export const ALL = [0, 1, 2, 3, 4, 5];
const cell = (face: number, row: number, column: number) => face * 16 + row * 4 + column;
const CENTRE = [5, 6, 9, 10];
/** On each side, the two stickers along every edge, and the ones round the corner from them. */
const RIMS = ALL.map((face) => [[cell(face, 0, 1), cell(face, 0, 2)], [cell(face, 3, 1), cell(face, 3, 2)], [cell(face, 1, 0), cell(face, 2, 0)], [cell(face, 1, 3), cell(face, 2, 3)]].map((places) => ({
  places, beside: places.map((place) => SPOTS4.findIndex(({ at }, i) => i !== place && at.every((n, axis) => n === SPOTS4[place].at[axis]))),
})));
const centresOf = (state: Stickers) => ALL.flatMap((face) => (isUniform(state, CENTRE.map((n) => face * 16 + n)) ? [{ face, colour: state[face * 16 + 5] }] : []));
export const hasCentres = (state: Stickers, colours: readonly number[]) => colours.every((own) => centresOf(state).some(({ colour }) => colour === own));
/** Colours of the centres that are whole. */
export const wholeCentres = (state: Stickers) => centresOf(state).map(({ colour }) => colour);
/** The other colours of the whole edges that lie round the centre of a colour. */
export function crossOf(state: Stickers, colour: number): number[] {
  const face = centresOf(state).find((own) => own.colour === colour)?.face;
  if (face === undefined) return [];
  return RIMS[face].filter(({ places, beside }) => places.every((place) => state[place] === colour) && isUniform(state, beside)).map(({ beside }) => state[beside[0]]);
}
export const crossEdges = (state: Stickers, colour: number) => crossOf(state, colour).length;
/** The colours of every edge that is whole. */
export const joinedEdges = (state: Stickers) =>
  RIMS.flatMap((rims) => rims.flatMap(({ places, beside }) => (places[0] < beside[0] && isUniform(state, places) && isUniform(state, beside) ? [[state[places[0]], state[beside[0]]]] : [])));

/** The pieces of a 3x3, by the places of their stickers. */
export const EDGES = [0, 1, 2, 3, 4, 5].flatMap((a) => [0, 1, 2, 3, 4, 5].flatMap((b) => (a < b && b !== opposite(a) ? [pieceAt(a, b)] : [])));
const CORNERS = [0, 3].flatMap((a) => [1, 4].flatMap((b) => [2, 5].map((c) => pieceAt(a, b, c))));

const isOdd = (places: readonly number[]) => places.reduce((odd, place, i) => places.slice(i + 1).reduce((odd, other) => odd !== other < place, odd), false);

/** What is wrong with a 4x4 that looks like a 3x3. */
export function paritiesOf(cube: Stickers): { flipped: boolean; swapped: boolean } {
  const home = fromColours(upright(cube))!;
  const pieceOf = (pieces: number[][], sticker: number) => pieces.findIndex((places) => places.includes(sticker));
  /** Turning top, bottom, left or right never moves a sticker between these and the others. */
  const isMain = (sticker: number) => [0, 3].includes(Math.floor(sticker / 9)) || ([2, 5].includes(Math.floor(sticker / 9)) && [3, 5].includes(sticker % 9));
  const flips = EDGES.filter((places) => {
    const main = places.find(isMain)!;
    return !isMain(home[main]);
  });
  const [edges, corners] = [EDGES, CORNERS].map((pieces) => isOdd(pieces.map((places) => pieceOf(pieces, home[places[0]]))));
  return { flipped: flips.length % 2 === 1, swapped: edges !== corners };
}
