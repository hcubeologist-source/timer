import type { EventId } from './events';
import { pick, randomBelow } from './random';

/*
 * Scrambles made of random turns, so they are ready the moment they are asked for. Lengths, moves and
 * order follow the WCA's scramble program: https://github.com/thewca/tnoodle-lib
 */

const TURNS = ['', '2', "'"];
const AXIS: Record<string, number> = { U: 0, D: 0, R: 1, L: 1, F: 2, B: 2 };

/** Random turns, never turning a layer again until another axis has moved. */
function randomTurns(layers: readonly string[], count: number): string[] {
  const moves: string[] = [];
  let axis = -1;
  const turned = new Set<string>();
  while (moves.length < count) {
    const layer = pick(layers);
    const layerAxis = AXIS[layer.replace(/[3w]/g, '')];
    if (layerAxis !== axis) turned.clear();
    else if (turned.has(layer)) continue;
    axis = layerAxis;
    turned.add(layer);
    moves.push(layer + pick(TURNS));
  }
  return moves;
}

const faces = (suffix = '', prefix = '') => [...'RUFLDB'].map((face) => prefix + face + suffix);
/** The middle of an even cube is only turned from one side. From the other it would be the same move. */
const halves = (suffix: string, prefix = '') => [...'RUF'].map((face) => prefix + face + suffix);

/**
 * The turn of the whole puzzle that ends a blindfolded scramble, with all 24 results equally likely.
 * `names` are the moves that carry it out, in the order x, y, z.
 */
export function randomOrientation([x, y, z]: readonly [string, string, string]): string[] {
  const top = pick([[], [x], [`${x}2`], [`${x}'`], [z], [`${z}'`]]);
  const front = pick([[], [y], [`${y}2`], [`${y}'`]]);
  return [...top, ...front];
}

function scrambleMegaminx(): string {
  const row = () => {
    const moves = Array.from({ length: 10 }, (_, i) => (i % 2 ? 'D' : 'R') + pick(['++', '--']));
    return [...moves, moves[9] === 'D++' ? 'U' : "U'"].join(' ');
  };
  return Array.from({ length: 7 }, row).join('\n');
}

function scrambleClock(): string {
  const turn = (pins: string) => {
    const hours = randomBelow(12) - 5;
    return `${pins}${Math.abs(hours)}${hours < 0 ? '-' : '+'}`;
  };
  const sides = ['U', 'R', 'D', 'L', 'ALL'];
  return [...['UR', 'DR', 'DL', 'UL', ...sides].map(turn), 'y2', ...sides.map(turn)].join(' ');
}

const FIVE = [...faces(), ...faces('w')];
const five = () => randomTurns(FIVE, 60);

export const INSTANT: Partial<Record<EventId, () => string>> = {
  '555': () => five().join(' '),
  '555bf': () => [...five(), ...randomOrientation(['3Rw', '3Uw', '3Fw'])].join(' '),
  '666': () => randomTurns([...faces(), ...faces('w'), ...halves('w', '3')], 80).join(' '),
  '777': () => randomTurns([...FIVE, ...faces('w', '3')], 100).join(' '),
  minx: scrambleMegaminx,
  clock: scrambleClock,
};
