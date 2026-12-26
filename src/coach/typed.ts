import { eventInfo, type EventId } from '../core/events';
import { fromWca, writtenOut } from '../core/skewb';

/* Reads moves the way people type them, for any cube, the Pyraminx and the Skewb, and names the one that is no move there. */

/** How many layers a cube has, or the other puzzle that can be read. */
export type Kind = number | 'pyraminx' | 'skewb';

/** What the moves of an event are for. Null where they cannot be read. */
export function kindOf(event: EventId): Kind | null {
  const { puzzle, kind } = eventInfo(event);
  if (kind === 'multi') return null;
  return puzzle === 'pyraminx' || puzzle === 'skewb' ? puzzle : Number(/^(\d)x\d/.exec(puzzle)?.[1]) || null;
}

const nameOf = (kind: Kind) => (kind === 'pyraminx' ? 'a Pyraminx' : kind === 'skewb' ? 'a Skewb' : `a ${kind}x${kind}`);

/** Its message can be shown as it is. */
export class WrongMove extends Error {
  constructor(readonly move: string, why: string) {
    super(`“${move}” ${why}`);
  }
}

/** How far, in quarters. 0 for what is no amount. */
const AMOUNTS: Record<string, number> = { '': 1, 1: 1, "'": 3, 3: 3, 2: 2, "2'": 2, "'2": 2 };
const MARKS = ['', '', '2', "'"];

/**
 * One move of a cube with so many layers. Small letters turn two layers, and so does a w. In a scramble that is
 * written Rw, as the WCA does, and in a solution of a 3x3 r, as algorithms are.
 */
function readTurn(text: string, layers: number, isScramble: boolean): string | null {
  const [, count, letter, w, amount] = /^(\d*)([a-z])(w?)(.*)$/i.exec(text) ?? [];
  const mark = MARKS[AMOUNTS[amount]];
  if (!letter || mark === undefined) return null;
  if (/[xyz]/i.test(letter)) return count || w ? null : letter.toLowerCase() + mark;
  if (/[mes]/i.test(letter)) return count || w || layers < 3 ? null : letter.toUpperCase() + mark;
  if (!/[urfdlb]/i.test(letter)) return null;
  const face = letter.toUpperCase();
  const isWide = w !== '' || letter !== face;
  const depth = Number(count || (isWide ? 2 : 1));
  // As many layers as there are would be turning the whole cube.
  if (depth < 1 || depth >= layers) return null;
  if (!isWide) return depth === 1 ? face + mark : layers > 3 && depth === 2 ? `2${face}${mark}` : null;
  if (depth === 1) return face + mark;
  if (layers === 3 && !isScramble) return face.toLowerCase() + mark;
  return `${depth > 2 ? depth : ''}${face}w${mark}`;
}

/** Capitals turn two layers and small letters only the tip. */
function readPyraminx(text: string): string | null {
  const [, whole, letter, amount] = /^(?:\[([ULRB])\]|([ULRBulrbyY]))(.*)$/.exec(text) ?? [];
  // Twice one way is once the other way.
  const mark = { '': '', 1: '', "'": "'", 2: "'", "2'": '', "'2": '' }[amount];
  if (mark === undefined || !(whole ?? letter)) return null;
  return (whole ? `[${whole}]` : letter.replace('Y', 'y')) + mark;
}

/**
 * A scramble has the four letters of the WCA. A solution goes by all eight corners, with S and H for the hammers,
 * or by the letters of the WCA for those who solve in them. That is what a U says, which is no corner otherwise.
 */
function readSkewb(text: string, isScramble: boolean): string | null {
  const [, letter, amount] = (isScramble ? /^([URLB])(.*)$/ : /^([FRBLfrblxyzSHU])(.*)$/).exec(text) ?? [];
  if (!letter) return null;
  if ('xyz'.includes(letter)) return AMOUNTS[amount] ? letter + MARKS[AMOUNTS[amount]] : null;
  const mark = { '': '', 1: '', "'": "'", 2: "'", "2'": '', "'2": '' }[amount];
  return mark === undefined || ('SH'.includes(letter) && !['', "'"].includes(amount)) ? null : letter + mark;
}

/** A letter with what belongs to it. A number between two moves belongs to the second one if there is more to it. */
const PIECE = /(?:\[[a-z]\]|\d*[a-z]w?)(?:2'|'2(?![a-z])|'|\d+(?![a-z\d])|2(?=[a-z])|)|./gi;

interface Options {
  /** It is a scramble and not a solution. */
  isScramble?: boolean;
}

/** What somebody typed, split into moves. Comments and brackets are left out. Throws a `WrongMove` for what is no move there. */
export function readMoves(text: string, kind: Kind = 3, { isScramble = false }: Options = {}): string[] {
  const read = (piece: string) => (kind === 'pyraminx' ? readPyraminx(piece) : kind === 'skewb' ? readSkewb(piece, isScramble) : readTurn(piece, kind, isScramble));
  const clean = text.replace(/\/\/.*$/gm, ' ').replace(/[’‘`´′]/g, "'").replace(kind === 'pyraminx' ? /[(){},.]/g : /[()[\]{},.]/g, ' ');
  const moves = clean.split(/\s+/).filter(Boolean).flatMap((word) => {
    const whole = read(word);
    if (whole) return [whole];
    // Moves can be written without gaps, as in RUR'U'.
    const pieces = word.match(PIECE)!.reduce<string[]>((all, piece) => {
      // What cannot begin a move belongs to the one before it.
      if (all.length === 0 || /[a-z\d[]/i.test(piece[0])) return [...all, piece];
      return [...all.slice(0, -1), all.at(-1)! + piece];
    }, []);
    const known = pieces.map(read);
    const wrong = known.indexOf(null);
    if (wrong < 0) return known as string[];
    throw new WrongMove(wrong === 0 ? word : pieces[wrong], `is not a valid move on ${nameOf(kind)}.`);
  });
  if (kind === 'skewb' && !isScramble) {
    if (!moves.some((move) => move[0] === 'U')) return writtenOut(moves);
    const other = moves.find((move) => !'URLBxyz'.includes(move[0]));
    if (other) throw new WrongMove(other, 'does not go with U. Write either R, F, L, B and r, f, l, b for the corners, or R, U, L, B as in a scramble.');
    return fromWca(moves);
  }
  const turned = isScramble && kind === 'pyraminx' ? moves.find((move) => /^[y[]/.test(move)) : undefined;
  if (turned) throw new WrongMove(turned, 'turns the whole Pyraminx. A scramble has only U, L, R and B, and u, l, r and b for the tips.');
  return moves;
}

/** Without the scramble, for somebody who pastes a whole reconstruction that begins with it. */
export function withoutScramble(text: string, scramble: string): string {
  const moves = scramble.split(/\s+/).filter(Boolean).map((move) => move.replace(/[^\w]/g, '\\$&'));
  return moves.length > 0 ? text.replace(new RegExp(`^\\s*${moves.join('\\s+')}(?=\\s|$)`), '') : text;
}

/** The moves there are, for somebody who is about to type some. */
export function movesFor(kind: Kind): string {
  if (kind === 'pyraminx') return 'U L R B, small letters for the tips';
  if (kind === 'skewb') return 'R U L B, with \' for the other way';
  if (kind === 2) return 'U D R L F B, with \' or 2';
  return `U D R L F B, ${kind > 5 ? 'Rw and 3Rw' : 'Rw or r'} for wide turns, with ' or 2`;
}
