import { useEffect } from 'react';
import type { Lesson } from '../coach/lesson';
import { keepDrawing } from './arrowCube';
import { CubeView, useCubeScreen } from './CubeScreen';
import type { CubeSize } from './cubeCanvas';

/** Slower than a real cube, so that the eye can follow. */
const TEACHING_PACE = 0.38;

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
    const { wake, stop } = keepDrawing(screen, {
      advance: (ms) => lesson.advance(ms * (isLive ? 1 : TEACHING_PACE)),
      isStill: () => lesson.isStill,
      next: () => {
        const { undo, done } = lesson.state.get();
        if (undo.length > 0) return { id: String(done), pointed: [undo[0], true] };
        return hasArrow && lesson.moves[done] ? { id: String(done), pointed: [lesson.moves[done], false] } : null;
      },
    });
    wake();
    const unsubscribe = lesson.state.subscribe(wake);
    return () => {
      unsubscribe();
      stop();
    };
  }, [lesson, screen, size, hasArrow, isLive]);
  return <CubeView screen={screen} label="The cube, with the next turn marked" className="lesson-cube" />;
}
