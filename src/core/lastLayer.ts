import { applyTurn, HOLDS, opposite, type Stickers } from './cube3';
import { OLL_CASES, PLL_CASES } from './lastLayerCases';

/** The stickers of the top layer's sides, going round it: front, left, back and right, three each. */
const RIM = [2, 4, 5, 1].flatMap((face) => [0, 1, 2].map((i) => face * 9 + i));
/** The top face in an order that also goes round, corners and edges in turn, starting at the front left. */
const TOP = [6, 7, 8, 5, 2, 1, 0, 3];

/** The cube turned so that the given face is underneath, still with its own colours. */
function withBottom(cube: Stickers, down: number): Stickers {
  return HOLDS.find((hold) => hold.faces[down] === 3)!.turns.reduce(applyTurn, cube);
}

const smallest = (options: string[]) => options.reduce((a, b) => (b < a ? b : a));

/** Which stickers show the top colour, however the top layer is turned. */
export function ollKey(cube: Stickers, down: number): string {
  const held = withBottom(cube, down);
  const top = opposite(down);
  const face = TOP.map((place) => (held[place] === top ? '1' : '0'));
  const rim = RIM.map((place) => (held[place] === top ? '1' : '0'));
  // The top face goes round front, right, back, left and the rim front, left, back, right.
  return smallest([0, 1, 2, 3].map((spin) => {
    const t = face.map((_, i) => face[(i + 2 * spin) % 8]);
    const r = rim.map((_, i) => rim[(i + 12 - 3 * spin) % 12]);
    return t.join('') + r.join('');
  }));
}

/** Where the side colours sit relative to one another, however the top layer is turned. */
export function pllKey(cube: Stickers, down: number): string {
  const held = withBottom(cube, down);
  // Each side's own colour, read from its centre, numbered the way the rim goes round.
  const colours = [2, 4, 5, 1].map((face) => held[face * 9 + 4]);
  const rim = RIM.map((place) => colours.indexOf(held[place]));
  return smallest([0, 1, 2, 3].flatMap((spin) =>
    [0, 1, 2, 3].map((shift) => rim.map((_, i) => (rim[(i + 3 * spin) % 12] + shift) % 4).join('')),
  ));
}

/** The name of the OLL case, for a cube with its first two layers solved. */
export const nameOll = (cube: Stickers, down: number): string | null => OLL_CASES[ollKey(cube, down)] ?? null;
export const namePll = (cube: Stickers, down: number): string | null => PLL_CASES[pllKey(cube, down)] ?? null;

