import { choose, SPEEDS } from '../coach/choices';
import type { Course } from '../coach/course';
import { IconButton } from './Controls';
import { Icon } from './Icon';
import { useChoices } from './Know';

interface Props {
  lesson: Course;
  label: string;
  done: number;
  isLast: boolean;
  /** There is nothing before this. */
  isStart: boolean;
  playing: boolean;
  onPlay: () => void;
  onBack: () => void;
  onNext: () => void;
  /** Whether steps are read out. Left out where there is nothing to read. */
  isSpoken?: boolean;
}

/** Plays a solution from here to its end, and goes through it step by step. */
export function Player({ lesson, label, done, isLast, isStart, playing, onPlay, onBack, onNext, isSpoken }: Props) {
  const { speed } = useChoices();
  return (
    <div className="lesson-player" role="group" aria-label={label}>
      <span className="played" aria-hidden="true"><i style={{ scale: `${done / Math.max(1, lesson.moves.length)} 1` }} /></span>
      <span className="player-options">
      {isSpoken !== undefined && <IconButton icon={isSpoken ? 'sound' : 'silent'} label={isSpoken ? 'Stop reading the steps out' : 'Read the steps out'} onClick={() => choose({ spoken: !isSpoken })} />}
      <button className="quiet speed" title="Playing speed" aria-label={`Playing speed, ${speed} times`} onClick={() => choose({ speed: SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length] })}>
        {String(speed).replace('0.5', '½')}×
      </button>
      </span>
      <button className="quiet" disabled={isStart} onClick={onBack} aria-label="Back"><Icon name="previous" /> <span>Back</span></button>
      <button className="primary" onClick={onPlay}><Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : 'Play'}</button>
      <button className="quiet" onClick={onNext}>{isLast ? 'Finish' : 'Next step'} <Icon name="next" /></button>
    </div>
  );
}
