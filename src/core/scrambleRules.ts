import type { EventId } from './events';

/*
 * What an official scramble looks like, taken from the WCA's own scramble program, TNoodle:
 *   https://github.com/thewca/tnoodle-lib/tree/main/scrambles
 * Checked on every scramble that a solver makes, so that none a competition would not print is shown.
 */

const AXIS: Record<string, string> = { U: 'y', D: 'y', R: 'x', L: 'x', F: 'z', B: 'z' };

/** Cube moves that all fit `allowed`, where no layer is turned twice before another axis is. */
function cubeProblem(moves: string[], allowed: RegExp): string | null {
  let axis = '';
  let seen = new Set<string>();
  for (const move of moves) {
    if (!allowed.test(move)) return `has ${move}`;
    const layer = move.replace(/[2']$/, '');
    const turned = AXIS[layer.replace(/^3|w$/g, '')];
    if (turned !== axis) seen = new Set();
    if (seen.has(layer)) return `turns ${layer} twice in a row`;
    axis = turned;
    seen.add(layer);
  }
  return null;
}

const length = (moves: string[], min: number, max: number) =>
  moves.length < min || moves.length > max ? `has ${moves.length} moves` : null;

/** Blindfolded scrambles end by turning the whole puzzle: first about x or z, then about y. */
function withoutOrientation(moves: string[], first: RegExp, second: RegExp): string[] {
  const rest = [...moves];
  if (second.test(rest.at(-1) ?? '')) rest.pop();
  if (first.test(rest.at(-1) ?? '')) rest.pop();
  return rest;
}

const FACE = /^[URFDLB][2']?$/;
const FOUR = /^([URFDLB]|[URF]w)[2']?$/;
const FIVE = /^[URFDLB]w?[2']?$/;

const alternating = (moves: string[]) =>
  moves.some((move, i) => i > 0 && move.replace("'", '') === moves[i - 1].replace("'", '')) ? 'repeats a corner' : null;

const RULES: Record<EventId, (scramble: string, moves: string[]) => string | null> = {
  '333': (_, moves) => length(moves, 2, 21) ?? cubeProblem(moves, FACE),
  '333oh': (_, moves) => RULES['333']('', moves),
  '333mbf': (_, moves) => RULES['333bf']('', moves),
  '333bf': (_, moves) => RULES['333']('', withoutOrientation(moves, /^(Rw[2']?|Fw'?)$/, /^Uw[2']?$/)),
  '333fm': (scramble, moves) =>
    /^R' U' F .* R' U' F$/.test(scramble) ? (length(moves, 8, 27) ?? cubeProblem(moves, FACE)) : "lacks R' U' F at an end",
  '222': (_, moves) => length(moves, 11, 11) ?? cubeProblem(moves, /^[URF][2']?$/),
  '444': (_, moves) => length(moves, 25, 60) ?? cubeProblem(moves, FOUR),
  '444bf': (_, moves) => RULES['444']('', withoutOrientation(moves, /^(x[2']?|z'?)$/, /^y[2']?$/)),
  '555': (_, moves) => length(moves, 60, 60) ?? cubeProblem(moves, FIVE),
  '555bf': (_, moves) => RULES['555']('', withoutOrientation(moves, /^3(Rw[2']?|Fw'?)$/, /^3Uw[2']?$/)),
  '666': (_, moves) => length(moves, 80, 80) ?? cubeProblem(moves, /^([URFDLB]w?|3[URF]w)[2']?$/),
  '777': (_, moves) => length(moves, 100, 100) ?? cubeProblem(moves, /^3?[URFDLB]w[2']?$|^[URFDLB][2']?$/),
  pyram: (scramble, moves) => {
    const big = moves.filter((move) => /^[ULRB]/.test(move));
    if (!/^([ULRB]'? ){10}[ULRB]'?( u'?)?( l'?)?( r'?)?( b'?)?$/.test(scramble)) return 'is not 11 moves and then u l r b';
    return alternating(big);
  },
  skewb: (_, moves) => length(moves, 11, 11) ?? (moves.every((m) => /^[RULB]'?$/.test(m)) ? alternating(moves) : 'has another move'),
  minx: (scramble) => {
    const rows = scramble.split('\n');
    const good = rows.every((row) => /^((R|D)(\+\+|--) ){10}U'?$/.test(row) && /^(R\S+ D\S+ ){5}/.test(row));
    if (rows.length !== 7 || !good) return 'is not seven rows of R and D';
    return rows.every((row) => row.endsWith("U'") === / D-- U'?$/.test(row)) ? null : 'has U where the last D asks for the other way';
  },
  sq1: (scramble) => {
    const turns = [...scramble.matchAll(/\((-?\d), (-?\d)\)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    if (!/^(\/ )?\(-?\d, -?\d\)( \/ \(-?\d, -?\d\))*( \/)?$/.test(scramble)) return 'is not (x, y) / (x, y)';
    return turns.some(([x, y]) => (x === 0 && y === 0) || x < -5 || y < -5 || x > 6 || y > 6) ? 'has a turn out of range' : null;
  },
  clock: (scramble) =>
    /^UR\d[+-] DR\d[+-] DL\d[+-] UL\d[+-] U\d[+-] R\d[+-] D\d[+-] L\d[+-] ALL\d[+-] y2 U\d[+-] R\d[+-] D\d[+-] L\d[+-] ALL\d[+-]$/.test(scramble) &&
    !/[6-9]-|[7-9]\+|0-/.test(scramble)
      ? null
      : 'does not list the pins as UR DR DL UL U R D L ALL',
  fto: (_, moves) => length(moves, 15, 40) ?? (moves.every((m) => /^(BR|BL|[URFDLB])'?$/.test(m)) ? alternating(moves) : 'has another move'),
};

/** What is wrong with one scramble, or null when a competition could print it. */
export const scrambleProblem = (event: EventId, scramble: string): string | null =>
  RULES[event](scramble, scramble.split(/\s+/));
