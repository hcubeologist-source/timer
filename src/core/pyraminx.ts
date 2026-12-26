import type { Stickers } from './cube3';

/*
 * A Pyraminx as 36 stickers. Its corners are U, L, R and B, numbered 0 to 3, with B at the back. A side is
 * numbered by the corner it does not touch. Colours are numbered as on a cube, so the same words and
 * drawings work for both.
 */

export const CORNERS = 'ULRB';
/** The colour of each side: yellow underneath, blue on the right, red on the left and green in front. */
export const SIDE_COLOURS = [3, 5, 1, 2] as const;
/** For each corner, the others in the order they follow one another clockwise, seen from outside it. */
export const AROUND = [[1, 3, 2], [0, 2, 3], [3, 1, 0], [2, 0, 1]] as const;

/** A turn about a corner by a third: only its tip, two layers, or everything. `way` 1 is clockwise from outside. */
export interface PyraminxTurn {
  axis: 0 | 1 | 2 | 3;
  layer: 'tip' | 'two' | null;
  way: 1 | -1;
}

export interface PyraminxSpot {
  side: number;
  /** How near the middle of the sticker is to each corner, from 0 to 3. The tip of a corner begins at 2. */
  near: readonly number[];
  /** The three corners of the sticker, measured the same way. */
  outline: readonly (readonly number[])[];
}

/** Every sticker, nine to a side: first the tips, then the edges, then the ones between them. */
export const PYRAMINX_SPOTS: readonly PyraminxSpot[] = [0, 1, 2, 3].flatMap((side) => {
  const [a, b, c] = [0, 1, 2, 3].filter((corner) => corner !== side);
  const at = (i: number, j: number, k: number) => {
    const near = [0, 0, 0, 0];
    [near[a], near[b], near[c]] = [i, j, k];
    return near;
  };
  const upright = [[2, 0, 0], [0, 2, 0], [0, 0, 2], [0, 1, 1], [1, 0, 1], [1, 1, 0]].map(([i, j, k]) => [at(i + 1, j, k), at(i, j + 1, k), at(i, j, k + 1)]);
  const hanging = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(([i, j, k]) => [at(i, j + 1, k + 1), at(i + 1, j, k + 1), at(i + 1, j + 1, k)]);
  return [...upright, ...hanging].map((outline) => ({ side, outline, near: [0, 1, 2, 3].map((corner) => outline.reduce((sum, point) => sum + point[corner], 0) / 3) }));
});

export const PYRAMINX: Stickers = Uint8Array.from(PYRAMINX_SPOTS, ({ side }) => SIDE_COLOURS[side]);

/** Whether a layer moves along: 0 is the far side, 1 the middle and 2 the tip. */
export const takesLayer = (layer: PyraminxTurn['layer'], place: number) => layer === null || place === 2 || (layer === 'two' && place === 1);
export const layerOf = (spot: PyraminxSpot, corner: number) => Math.min(2, Math.floor(spot.near[corner]));

/** Where each corner goes when everything is turned. */
export function goesTo({ axis, way }: Pick<PyraminxTurn, 'axis' | 'way'>, corner: number): number {
  const ring = AROUND[axis] as readonly number[];
  const place = ring.indexOf(corner);
  return place < 0 ? corner : ring[(place + way + 3) % 3];
}

const idOf = (near: readonly number[]) => near.map((n) => n.toFixed(2)).join();
const indexOf = new Map(PYRAMINX_SPOTS.map(({ near }, i) => [idOf(near), i]));
const sources = new Map<string, Uint8Array>();

/** For each place, the place its sticker comes from. */
export function pyraminxSource(turn: PyraminxTurn): Uint8Array {
  const key = `${turn.axis} ${turn.layer} ${turn.way}`;
  let from = sources.get(key);
  if (!from) {
    from = Uint8Array.from(PYRAMINX_SPOTS, (_, i) => i);
    PYRAMINX_SPOTS.forEach((spot, i) => {
      if (!takesLayer(turn.layer, layerOf(spot, turn.axis))) return;
      const near = [0, 0, 0, 0];
      spot.near.forEach((n, corner) => (near[goesTo(turn, corner)] = n));
      from![indexOf.get(idOf(near))!] = i;
    });
    sources.set(key, from);
  }
  return from;
}

export const turnPyraminx = (stickers: Stickers, turn: PyraminxTurn): Stickers => pyraminxSource(turn).map((place) => stickers[place]);

/**
 * Reads the notation of the WCA: a capital turns two layers, a small letter only the tip. A letter in square
 * brackets turns the whole puzzle about that corner, and y is short for doing so about the top.
 */
export function parsePyraminx(alg: string): PyraminxTurn[] {
  return alg.split(/\s+/).filter(Boolean).flatMap((token) => {
    const [, whole, corner, turns] = /^(?:\[([ULRB])\]|([ULRBulrby]))(2'?|')?$/.exec(token) ?? [];
    const letter = whole ?? corner;
    if (!letter) throw new Error(`Not a Pyraminx move: ${token}`);
    const layer = whole || letter === 'y' ? null : letter === letter.toUpperCase() ? 'two' : 'tip';
    const axis = (letter === 'y' ? 0 : CORNERS.indexOf(letter.toUpperCase())) as PyraminxTurn['axis'];
    // Twice one way is once the other way.
    return [{ axis, layer, way: turns === "'" || turns === '2' ? -1 : 1 } satisfies PyraminxTurn];
  });
}

/**
 * The colour of each side, whatever was turned. A corner never leaves its place, and it has every colour but
 * the one of the side it does not touch.
 */
export const pyraminxSides = (stickers: Stickers): number[] =>
  [0, 1, 2, 3].map((corner) => {
    const own = PYRAMINX_SPOTS.flatMap(({ near }, i) => (i % 9 >= 6 && near[corner] > 1 ? [stickers[i]] : []));
    return SIDE_COLOURS.find((colour) => !own.includes(colour))!;
  });

export const applyPyraminx = (stickers: Stickers, alg: string) => parsePyraminx(alg).reduce(turnPyraminx, stickers);

/**
 * The 12 ways to hold it, each with the turns of the whole puzzle that get there from yellow underneath and
 * green in front. `goes` tells where each corner is then.
 */
export const PYRAMINX_HOLDS: { turns: string[]; goes: number[] }[] = (() => {
  const whole = ['y', "y'", ...[...'LRB'].flatMap((corner) => [`[${corner}]`, `[${corner}]'`])];
  const holds: { turns: string[]; goes: number[] }[] = [];
  for (const turns of [[], ...whole.map((one) => [one]), ...whole.flatMap((one) => whole.map((two) => [one, two]))]) {
    const goes = [0, 1, 2, 3].map((corner) => parsePyraminx(turns.join(' ')).reduce((at, turn) => goesTo(turn, at), corner));
    if (!holds.some((hold) => hold.goes.join() === goes.join())) holds.push({ turns, goes });
  }
  return holds;
})();
