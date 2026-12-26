import { useCallback, useEffect, useState } from 'react';
import type { Course } from '../coach/course';
import { useChoices } from './Know';

/** Between two moves while it plays, in milliseconds, and how much longer before a new step. */
const PLAY_MS = 750;
const STEP_MS = 900;

/** What goes through the moves: the tutor for a lesson, and somebody's own solve by itself. */
export interface Walker {
  goTo: (done: number, step?: number) => void;
  /** On to the next step. */
  next: () => void;
  /** What happens when everything has been played. */
  end?: () => void;
  /** Uncovers the step on screen before it plays. */
  reveal?: () => void;
}

/** Going through a solution by hand, or letting all of it play. `isOff` while a smart cube does it. */
export function useWalk(lesson: Course, walker: Walker, { done, step }: { done: number; step: number }, isOff: boolean) {
  const { speed } = useChoices();
  const [playing, setPlaying] = useState(false);
  const end = lesson.starts[step + 1] ?? lesson.moves.length;
  const isLast = step >= lesson.steps.length - 1;

  useEffect(() => setPlaying(false), [lesson, isOff]);
  useEffect(() => {
    if (!playing) return;
    walker.reveal?.();
    if (done >= end && isLast && !walker.end) return setPlaying(false);
    const timer = setTimeout(() => {
      if (done < end) return walker.goTo(done + 1, step);
      if (!isLast) return walker.next();
      setPlaying(false);
      walker.end!();
    }, (done >= end ? STEP_MS : PLAY_MS) / speed);
    return () => clearTimeout(timer);
  }, [playing, done, step, end, isLast, walker, speed]);

  /** For everything that is done by hand. */
  const stop = useCallback(() => setPlaying(false), []);
  const go = useCallback((by: 1 | -1) => {
    setPlaying(false);
    walker.goTo(lesson.state.get().done + by);
  }, [walker, lesson]);
  const play = useCallback(() => {
    if (playing) return setPlaying(false);
    const { done: at, step } = lesson.state.get();
    const end = lesson.starts[step + 1] ?? lesson.moves.length;
    // From the beginning, once it is over.
    if (lesson.isOver || (at >= end && step >= lesson.steps.length - 1)) walker.goTo(0, 0);
    else {
      walker.reveal?.();
      // The first turn comes at once.
      if (at < end) walker.goTo(at + 1, step);
      else walker.next();
    }
    setPlaying(true);
  }, [walker, lesson, playing]);

  useEffect(() => {
    if (isOff) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (target.closest('input, textarea, select, summary') || ([' ', 'Enter'].includes(event.key) && target.closest('button, a'))) return;
      const onward = () => {
        setPlaying(false);
        walker.next();
      };
      const action = { ' ': play, Enter: onward, ArrowRight: () => go(1), ArrowLeft: () => go(-1) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [play, go, walker, isOff]);

  return { playing, play, go, stop };
}
