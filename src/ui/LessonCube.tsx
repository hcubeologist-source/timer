import { useEffect } from 'react';
import { parseAlg } from '../core/cube3';
import type { Lesson } from '../coach/lesson';
import { CubeView, useCubeScreen, type Arrow } from './CubeScreen';
import type { CubeSize } from './cubeCanvas';

const GROW_MS = 260;
/** Slower than a real cube, so that the eye can follow. */
const TEACHING_PACE = 0.38;

function arrowFor(move: string, isBack: boolean): Omit<Arrow, 'grown'> {
  const [turn] = parseAlg(move);
  const layer = turn.layer !== null && /^[urfdlb]/.test(move) ? ((turn.layer / 2) as 0.5 | -0.5) : turn.layer;
  return { turn: { ...turn, layer }, isHalf: move[1] === '2', tone: isBack ? 'back' : 'on' };
}

interface Props {
  lesson: Lesson;
  size: CubeSize;
  /** Points at the layer to turn next. */
  hasArrow: boolean;
  /** The real cube is being followed, which turns at its own speed. */
  isLive: boolean;
}

/** The lesson on a cube, with an arrow round the layer that comes next. */
export function LessonCube({ lesson, size, hasArrow, isLive }: Props) {
  const screen = useCubeScreen();
  useEffect(() => {
    screen.setCube(size);
    let frame = 0;
    let last = performance.now();
    /** What the arrow points at, and since when. */
    let shown = '';
    let since = 0;
    const next = (): [string, boolean] | null => {
      const { undo, done } = lesson.state.get();
      if (undo.length > 0) return [undo[0], true];
      return hasArrow && lesson.moves[done] ? [lesson.moves[done], false] : null;
    };
    const draw = () => {
      const now = performance.now();
      const pose = lesson.advance((now - last) * (isLive ? 1 : TEACHING_PACE));
      last = now;
      const move = lesson.isStill ? next() : null;
      const key = move ? `${move.join()} ${lesson.state.get().done}` : '';
      if (key !== shown) [shown, since] = [key, now];
      const grown = matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1, (now - since) / GROW_MS);
      screen.show(pose, move && { ...arrowFor(...move), grown: 1 - (1 - grown) ** 3 });
      frame = lesson.isStill && (!move || grown >= 1) ? 0 : requestAnimationFrame(draw);
    };
    const wake = () => {
      if (frame) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };
    wake();
    const stop = lesson.state.subscribe(wake);
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [lesson, screen, size, hasArrow, isLive]);
  return <CubeView screen={screen} label="The cube, with the next turn marked" className="lesson-cube" />;
}
