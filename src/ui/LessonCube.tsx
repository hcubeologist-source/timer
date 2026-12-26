import { useEffect } from 'react';
import type { Course } from '../coach/course';
import { choices } from '../coach/choices';
import type { CoachEvent } from '../coach/sets';
import { keepDrawing } from './arrowCube';
import { CubeView, useCubeScreen, type Shape } from './CubeScreen';

/** Slower than a real cube, so that the eye can follow. */
const TEACHING_PACE = 0.38;

const SHAPES: Record<CoachEvent, Shape> = { '333': 3, '333oh': 3, '222': 2, '444': 4, pyram: 'pyraminx', skewb: 'skewb' };

interface Props {
  lesson: Course;
  /** Points at the layer to turn next. */
  hasArrow: boolean;
  /** The real cube is being followed, which turns at its own speed. */
  isLive: boolean;
}

/** The lesson on its puzzle, with an arrow round the layer that comes next. */
export function LessonCube({ lesson, hasArrow, isLive }: Props) {
  const screen = useCubeScreen();
  useEffect(() => {
    screen.setShape(SHAPES[lesson.event]);
    const { wake, stop } = keepDrawing(screen, {
      advance: (ms) => lesson.advance(ms * (isLive ? 1 : TEACHING_PACE * Math.max(0.7, choices.get().speed))),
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
  }, [lesson, screen, hasArrow, isLive]);
  return <CubeView screen={screen} label="The puzzle, with the next turn marked" className="lesson-cube" />;
}
