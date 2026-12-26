import { onceEach } from './cube';

/*
 * Which hands turn the cube. What is easy depends on it, and so do all the tables made from that, but the
 * search itself does not. So it is set around a whole question, and not handed on from place to place.
 */

export type Hand = 'left' | 'right';
export type Hands = 'both' | Hand;

let hands: Hands = 'both';
export const turningHands = () => hands;

export function withHands<T>(these: Hands, work: () => T): T {
  const before = hands;
  hands = these;
  try {
    return work();
  } finally {
    hands = before;
  }
}

/** Made when it is first needed, once for each way of holding a cube. */
export function oncePerHands<T>(make: () => T): () => T {
  const each = onceEach((_: Hands) => make());
  return () => each(hands);
}

/** With one hand on a 3x3, or as usual. */
export const handsFor = (event: string | undefined, hand: Hand = 'left'): Hands => (event === '333oh' ? hand : 'both');
