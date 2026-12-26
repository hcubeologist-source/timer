import type { CoachEvent } from '../coach/sets';
import { describe } from '../coach/words';
import { IconButton } from './Controls';

interface MovesProps {
  moves: readonly string[];
  /** How many moves come before the first of these. */
  start: number;
  done: number;
  /** Goes to where this many moves are done. Without it a smart cube decides. */
  onPick?: (done: number) => void;
  /** Whether a move did nothing. */
  isIdle?: (at: number) => boolean;
}

/** The moves of one step, with the next one marked. */
export const Moves = ({ moves, start, done, onPick, isIdle }: MovesProps) => (
  <p className="moves">
    {moves.map((move, i) => {
      const at = start + i;
      const state = at < done ? 'done' : at === done ? 'next' : undefined;
      const idle = isIdle?.(at) || undefined;
      return onPick ? (
        <button key={i} className="move" data-state={state} data-idle={idle} title={idle && 'Did nothing'} onClick={() => onPick(at)}>{move}</button>
      ) : (
        <span key={i} className="move" data-state={state}>{move}</span>
      );
    })}
  </p>
);

/** The next move in words. `onGo` goes one turn on or back by hand. */
export const Described = ({ next, event, isStart, onGo }: { next?: string; event?: CoachEvent; isStart: boolean; onGo?: (by: 1 | -1) => void }) => (
  <div className="described">
    {onGo && <IconButton icon="previous" label="One turn back" disabled={isStart} onClick={() => onGo(-1)} />}
    <span role="status">{next ? describe(next, event) : 'Done'}</span>
    {onGo && <IconButton icon="next" label="One turn on" disabled={!next} onClick={() => onGo(1)} />}
  </div>
);
