const MOVES = /[A-Za-z]w?[2'3]*/g;
const MOVE = /^([URFDLBurfdlbMESmesxyzXYZ])(w?)(2'?|'2?|3'?|)$/;

function readMove(text: string): string | null {
  const [, letter, wide, amount] = MOVE.exec(text) ?? [];
  if (!letter || (wide && !'URFDLB'.includes(letter))) return null;
  const name = wide || 'XYZ'.includes(letter) ? letter.toLowerCase() : 'mes'.includes(letter) ? letter.toUpperCase() : letter;
  return name + (amount.includes('2') ? '2' : amount === "'" || amount === '3' ? "'" : '');
}

/** What somebody typed, split into moves. Comments and brackets are left out. Throws what is no move. */
export function readMoves(text: string): string[] {
  return text
    .replace(/\/\/.*$/gm, ' ').replace(/[’‘`´′]/g, "'").replace(/[()[\]{},.]/g, ' ')
    .split(/\s+/).filter(Boolean)
    .flatMap((word) => {
      // Moves can be written without gaps, as in RUR'U'.
      const parts = word.match(MOVES) ?? [];
      const moves = parts.map(readMove);
      if (parts.join('') !== word || moves.includes(null)) throw new Error(word);
      return moves as string[];
    });
}
