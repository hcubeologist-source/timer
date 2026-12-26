import { SPOTS } from '../core/cube3';
import { turningHands } from './hands';
import type { Style } from './plan';
import type { SetId } from './sets';

/*
 * What makes one solution better than another for a person. Turning is judged in fingers.ts. This adds the
 * looking: the pause to find the next pieces or know the case, which is longer for pieces that are out of
 * sight and for lists with many cases that look alike. All of it is in beats, about the time of a plain turn.
 */

/** Finding a pair with both pieces in sight. */
export const LOOK_PAIR = 2.6;
/** The cross is planned before the clock starts, and every turn more is one more to hold in mind. */
export const PLAN_TURN = 0.6;
/** Planning a pair along with the cross, for those who practise it and for those who do not. */
export const PLAN_PAIR = { practised: 3.5, new: 8 };
/** A piece that is stuck in another slot is easily overlooked. */
export const STUCK = 2;
/** The lists show the last slot in front. Knowing the case with the slot at the back means seeing it turned round. */
export const FROM_BEHIND = 1.3;
/** Beginning with the layer that was turned last. It is hard to see that a turn was already half of the next step. */
export const SAME_LAYER = 5;
/** What was seen before turning the whole cube has to be found again. */
export const LOST_SIGHT = 1.3;
/** Seeing that there is nothing to do. */
export const LOOK_SKIP = 0.6;

export const LOOK: Partial<Record<SetId, number>> = {
  '2-look-oll': 1.8,
  'full-oll': 2.6,
  '2-look-pll': 2.4,
  'full-pll': 3.2,
  coll: 4.2,
  wv: 4,
  sv: 4.2,
  vls: 5.8,
  zbls: 4.4,
  zbll: 6.4,
  ortega: 2.2,
  cll: 3.6,
  'eg-1': 4.4,
  'eg-2': 4.4,
  'leg-1': 4.8,
  tcll: 5,
};

/** Someone holding the cube sees the top, the front and the right side. */
const IN_SIGHT = [0, 1, 2];

/** For each place, the places of the same small cube. */
export const SAME_PIECE = SPOTS.map(({ at }) =>
  SPOTS.flatMap((other, i) => (other.at.every((n, axis) => n === at[axis]) ? [i] : [])),
);

const seenStickers = SAME_PIECE.map((places) => places.filter((place) => IN_SIGHT.includes(Math.floor(place / 9))).length);
export const isHidden = (place: number) => seenStickers[place] === 0;
/** Beats of searching for a piece that lies at this place. */
export const SEARCH = SAME_PIECE.map((places, i) =>
  places.length === 3 ? [1.8, 0.6, 0.1, 0][seenStickers[i]] : [1.8, 0.5, 0][seenStickers[i]],
);

/**
 * Turns people avoid even when a finger reaches them: at the back they turn blind, and in front the hand
 * covers the pieces. Kept apart from fingers.ts, which only says how long a turn takes. With one hand such turns
 * take so long that they are avoided anyway.
 */
const DISLIKED: Record<string, number> = { B: 1.3, b: 1.3, F: 0.3, f: 0.5, D: 0.15, d: 0.5, u: 0.5, E: 0.8, S: 0.4 };
export const dislike = (moves: readonly string[]) =>
  turningHands() === 'both' ? moves.reduce((sum, name) => sum + (DISLIKED[name[0]] ?? 0), 0) : 0;

/**
 * What a pair costs on top of that. While adding pairs, a half turn in front or at the back is worse than
 * anything else: the worst first, people avoid F2 and B2, then B, then turning the whole cube, then F.
 */
const HALF_AVOIDED = 5;
const QUARTER_AVOIDED: Record<string, number> = { B: 0.6, b: 0.6 };
export const avoided = (moves: readonly string[]) =>
  moves.reduce((sum, name) => sum + (!/^[FBfb]/.test(name) ? 0 : name[1] === '2' ? HALF_AVOIDED : QUARTER_AVOIDED[name[0]] ?? 0), 0);

/** Seeing that a piece is home already and which open slot the other can go in through. */
export const LOOK_KEYHOLE = 0.6;

/**
 * Nobody can see from the first pairs what the last layer will be, so an easy one is luck and not a
 * reason to turn worse pairs. It counts this much against the rest.
 */
export const LUCK = 0.3;

/** What a solution is ranked by. The easiest has the fewest beats; the shortest has the fewest turns. */
export const priceOf = (style: Style, beats: number, turns: number) => (style === 'short' ? turns + beats * 0.12 : beats);
