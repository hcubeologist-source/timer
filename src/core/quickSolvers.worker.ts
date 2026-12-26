import { movesTo, QUICK } from './quickSolvers';

/** A puzzle to scramble, or the stickers of a 3x3 to find the way to. */
export type Wanted = { source: keyof typeof QUICK } | { facelets: string };

onmessage = ({ data: { id, ...wanted } }: MessageEvent<{ id: number } & Wanted>) =>
  postMessage({ id, moves: 'source' in wanted ? QUICK[wanted.source]() : movesTo(wanted.facelets) });
