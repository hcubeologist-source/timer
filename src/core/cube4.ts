import { bigCube } from './bigCube';

/** A 4x4 as 96 stickers. */
export const CUBE4 = bigCube(4);
export type { BigTurn } from './bigCube';
export { takes as takes4 } from './bigCube';
/** A layer is at -3, -1, 1 or 3. */
export const SPOTS4 = CUBE4.spots;
export const { solved: SOLVED4, sourceOf: sourceOf4, applyTurn: applyTurn4, parse: parseAlg4, apply: applyAlg4, asCube3, onBig: onCube4 } = CUBE4;
