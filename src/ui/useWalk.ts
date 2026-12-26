import { useCallback, useEffect, useState } from 'react';
import type { Lesson } from '../coach/lesson';

/** Between two moves while a step plays, in milliseconds. */
const PLAY_MS = 850;

/** What goes through the moves: the tutor for a lesson, and somebody's own solve by itself. */
export interface Walker {
  goTo: (done: number, step?: number) => void;
  /** On to the next step. */
  next: () => void;
}

/** Going through a step by hand, or letting it play. `isOff` while a smart cube does it. */
export function useWalk(lesson: Lesson, walker: Walker, { done, step }: { done: number; step: number }, isOff: boolean) {
  const [playing, setPlaying] = useState(false);
  const end = lesson.starts[step + 1] ?? lesson.moves.length;

  useEffect(() => setPlaying(false), [lesson, step]);
  useEffect(() => {
    if (!playing) return;
    if (done >= end) return setPlaying(false);
    const timer = setTimeout(() => walker.goTo(done + 1), PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, done, end, walker]);

  const go = useCallback((by: 1 | -1) => {
    setPlaying(false);
    walker.goTo(lesson.state.get().done + by);
  }, [walker, lesson]);
  const play = useCallback(() => {
    if (lesson.isOver) return;
    const { done: at, step } = lesson.state.get();
    if (playing) return setPlaying(false);
    // The first turn comes at once. A step that is done is played again.
    walker.goTo(at === lesson.starts[step + 1] ? lesson.starts[step] : at + 1, step);
    setPlaying(true);
  }, [walker, lesson, playing]);

  useEffect(() => {
    if (isOff) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (target.closest('input, textarea, select, summary') || ([' ', 'Enter'].includes(event.key) && target.closest('button, a'))) return;
      const action = { ' ': play, Enter: () => walker.next(), ArrowRight: () => go(1), ArrowLeft: () => go(-1) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [play, go, walker, isOff]);

  return { playing, play, go };
}
