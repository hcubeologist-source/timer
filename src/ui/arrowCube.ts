import { parseAlg } from '../core/cube3';
import type { Pose } from '../core/replay';
import type { Arrow, CubeScreen } from './CubeScreen';

const GROW_MS = 260;

/** A move somebody is to make, and whether it takes back a wrong one. */
export type Pointed = [move: string, isBack: boolean];

function arrowFor([move, isBack]: Pointed): Omit<Arrow, 'grown'> {
  const [turn] = parseAlg(move);
  const layer = turn.layer !== null && /^[urfdlb]/.test(move) ? ((turn.layer / 2) as 0.5 | -0.5) : turn.layer;
  return { turn: { ...turn, layer }, isHalf: move[1] === '2', tone: isBack ? 'back' : 'on' };
}

interface Moving {
  /** Lets time pass and says what to draw. */
  advance: (ms: number) => Pose;
  isStill: () => boolean;
  /** What to point at once nothing moves. `id` tells two arrows that look the same apart. */
  next: () => { id: string; pointed: Pointed } | null;
}

/** Draws a cube for as long as something about it changes. `wake` says that something did. */
export function keepDrawing(screen: CubeScreen, { advance, isStill, next }: Moving) {
  let frame = 0;
  let last = performance.now();
  /** What the arrow points at, and since when. */
  let shown = '';
  let since = 0;
  const draw = () => {
    const now = performance.now();
    const pose = advance(now - last);
    last = now;
    const to = isStill() ? next() : null;
    const id = to ? `${to.pointed.join()} ${to.id}` : '';
    if (id !== shown) [shown, since] = [id, now];
    const grown = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, (now - since) / GROW_MS);
    screen.show(pose, to && { ...arrowFor(to.pointed), grown: 1 - (1 - grown) ** 3 });
    frame = isStill() && (!to || grown >= 1) ? 0 : requestAnimationFrame(draw);
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };
  return { wake, stop: () => cancelAnimationFrame(frame) };
}
