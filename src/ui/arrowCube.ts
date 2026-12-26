import type { Pose } from '../core/replay';
import type { CubeScreen } from './CubeScreen';

const GROW_MS = 260;

/** A move somebody is to make, and whether it takes back a wrong one. */
export type Pointed = [move: string, isBack: boolean];

interface Moving {
  /** Lets time pass and says what to draw. */
  advance: (ms: number) => Pose;
  isStill: () => boolean;
  /** What to point at once nothing moves. `id` tells two arrows that look the same apart. */
  next: () => { id: string; pointed: Pointed } | null;
}

/** Draws a puzzle for as long as something about it changes. `wake` says that something did. */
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
    screen.show(pose, to && { move: to.pointed[0], tone: to.pointed[1] ? 'back' : 'on', grown: 1 - (1 - grown) ** 3 });
    frame = isStill() && (!to || grown >= 1) ? 0 : requestAnimationFrame(draw);
  };
  const wake = () => {
    if (frame) return;
    last = performance.now();
    frame = requestAnimationFrame(draw);
  };
  return { wake, stop: () => cancelAnimationFrame(frame) };
}
