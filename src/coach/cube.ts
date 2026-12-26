import { HOLDS, parseAlg, sourceOf, SPOTS, type Stickers } from '../core/cube3';

/**
 * A cube as the coach sees it: for each of the 54 places, which sticker is there, told by the place it
 * belongs to. Moves are written the same way, so doing one thing after another is the same sum either way.
 */
export type Cube = Uint8Array;

export const HOME: Cube = Uint8Array.from({ length: 54 }, (_, i) => i);

/** The cube once `moves` are done to it. */
export function after(cube: Cube, moves: Cube): Cube {
  const result = new Uint8Array(54);
  for (let i = 0; i < 54; i++) result[i] = cube[moves[i]];
  return result;
}

export function undone(moves: Cube): Cube {
  const result = new Uint8Array(54);
  for (let i = 0; i < 54; i++) result[moves[i]] = i;
  return result;
}

const tokens = new Map<string, Cube>();

export function moveOf(token: string): Cube {
  let move = tokens.get(token);
  if (!move) tokens.set(token, (move = parseAlg(token).map(sourceOf).reduce(after, HOME)));
  return move;
}

export const movesOf = (list: readonly string[]): Cube => list.reduce((cube, token) => after(cube, moveOf(token)), HOME);
export const split = (alg: string) => alg.split(' ').filter(Boolean);

/** Turns of the whole cube about the upright axis, 0 to 3 of them. */
export const SPINS = [HOME, moveOf('y'), moveOf('y2'), moveOf("y'")];
export const SPIN_NAMES = ['', 'y', 'y2', "y'"];

/** What moves do when they are done with the cube turned by `spin` and turned back afterwards. */
export const spun = (moves: Cube, spin: number): Cube => after(after(SPINS[spin], moves), undone(SPINS[spin]));

const AFTER_Y: Record<string, string> = { R: 'F', F: 'L', L: 'B', B: 'R', r: 'f', f: 'l', l: 'b', b: 'r' };

/** The names of outer and wide turns as they are once the cube has been turned by `spin`. */
export function seen(moves: readonly string[], spin: number): string[] {
  let names = moves.slice();
  for (let i = 0; i < ((spin % 4) + 4) % 4; i++) names = names.map((name) => (AFTER_Y[name[0]] ?? name[0]) + name.slice(1));
  return names;
}

const SIDES: Record<string, string> = { R: 'L', L: 'R', r: 'l', l: 'r' };
const flip = (rest: string) => (rest === '2' ? '2' : rest === "'" ? '' : "'");

/** The same moves in a mirror that swaps left and right. */
export const mirrored = (moves: readonly string[]) =>
  moves.map((name) => ('Mx'.includes(name[0]) ? name : (SIDES[name[0]] ?? name[0]) + flip(name.slice(1))));

/** Turns of the whole cube about y taken out, with the moves after them named to match. */
export function withoutSpins(moves: readonly string[]): string[] {
  let spin = 0;
  return moves.flatMap((name) => {
    if (name[0] !== 'y') return seen([name], -spin);
    spin += name[1] === '2' ? 2 : name[1] === "'" ? 3 : 1;
    return [];
  });
}

const amountOf = (name: string) => (name[1] === '2' ? 2 : name[1] === "'" ? 3 : 1);

/** Two lists of moves in a row, with turns of the same layer where they meet made one. */
export function joined(first: readonly string[], second: readonly string[]): string[] {
  const last = first.at(-1);
  if (!last || second.length === 0 || last[0] !== second[0][0]) return [...first, ...second];
  const amount = (amountOf(last) + amountOf(second[0])) % 4;
  const rest = second.slice(1);
  if (amount === 0) return joined(first.slice(0, -1), rest);
  return [...first.slice(0, -1), last[0] + ['', '', '2', "'"][amount], ...rest];
}

/** Turns everything. On a Pyraminx that can be about any corner, written in brackets. */
export const isRotation = (name: string) => 'xyz['.includes(name[0]);
/** A slice or a half turn counts as one. */
export const countTurns = (moves: readonly string[]) => moves.filter((name) => !isRotation(name)).length;

const ROTATIONS = HOLDS.map(({ name }) => ({ names: split(name), moves: movesOf(split(name)) }));

/** The turn of the whole cube that brings every centre home after `moves`. */
export const uprightAfter = (moves: Cube) =>
  ROTATIONS.find(({ moves: turn }) => [4, 13, 22, 31].every((place) => moves[turn[place]] === place))!;

/** The place at a point of the cube, facing a way. */
export const placeAt = (at: readonly number[], normal: readonly number[]) =>
  SPOTS.findIndex((spot) => spot.at.every((n, i) => n === at[i]) && spot.normal.every((n, i) => n === normal[i]));

const PIECES = (() => {
  const all = new Map<string, number[]>();
  SPOTS.forEach(({ at }, place) => all.set(at.join(), [...(all.get(at.join()) ?? []), place]));
  return [...all.values()];
})();
const byColours = new Map(PIECES.map((places) => [places.map((place) => Math.floor(place / 9)).sort().join(), places]));

/** Tells the stickers apart that share a colour. Null when the colours cannot belong to a cube. */
export function fromColours(colours: Stickers): Cube | null {
  const cube = new Uint8Array(54);
  for (const places of PIECES) {
    const own = byColours.get(places.map((place) => colours[place]).sort().join());
    if (!own) return null;
    for (const place of places) cube[place] = own.find((home) => Math.floor(home / 9) === colours[place])!;
  }
  return cube;
}

/** The cube held another way: `turn` is the whole cube turned, and everything is named by where it is then. */
export const heldAs = (cube: Cube, turn: Cube): Cube => after(after(undone(turn), cube), turn);

export const once = <T>(make: () => T) => {
  let made: T | undefined;
  return () => (made ??= make());
};
export function onceEach<K, T>(make: (key: K) => T) {
  const made = new Map<K, T>();
  return (key: K): T => {
    let value = made.get(key);
    if (value === undefined) made.set(key, (value = make(key)));
    return value;
  };
}
