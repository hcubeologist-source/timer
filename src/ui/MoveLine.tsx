import type { CoachEvent } from '../coach/sets';
import type { Act } from '../coach/reduce';
import { describe } from '../coach/words';
import { FACES } from '../core/cubeNet';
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
  /** 4x4: the parts of pairing edges, each with a word under it. */
  acts?: readonly Act[];
}

const ACTS: Record<Act['kind'], string> = { bring: 'Set up', slice: 'Slice', line: 'Line up', swap: 'Swap', back: 'Slice back' };
export const Pieces = ({ pieces }: { pieces: readonly (readonly number[])[] }) => (
  <span className="pieces" aria-hidden="true">
    {pieces.map((colours) => (
      <span className="piece" key={colours.join()}>
        {colours.map((face) => <i key={face} data-face={FACES[face]} />)}
      </span>
    ))}
  </span>
);

/** The moves of one step, with the next one marked. */
export function Moves({ moves, start, done, onPick, isIdle, acts }: MovesProps) {
  const all = moves.map((move, i) => {
      const at = start + i;
      const state = at < done ? 'done' : at === done ? 'next' : undefined;
      const idle = isIdle?.(at) || undefined;
      return onPick ? (
        <button key={i} className="move" data-state={state} data-idle={idle} title={idle && 'Did nothing'} onClick={() => onPick(at)}>{move}</button>
      ) : (
        <span key={i} className="move" data-state={state}>{move}</span>
      );
  });
  if (!acts?.length) return <p className="moves">{all}</p>;
  return (
    <div className="moves acts">
      {acts.map(({ at, kind, colours }, i) => {
        const end = acts[i + 1]?.at ?? moves.length;
        return (
          <div className="act" key={at} data-now={done >= start + at && done < start + end}>
            <p>{all.slice(at, end)}</p>
            <small>{ACTS[kind]}{colours.length > 0 && <Pieces pieces={colours} />}</small>
          </div>
        );
      })}
    </div>
  );
}

/** The next move in words. `onGo` goes one turn on or back by hand. */
export const Described = ({ next, event, isStart, onGo }: { next?: string; event?: CoachEvent; isStart: boolean; onGo?: (by: 1 | -1) => void }) => (
  <div className="described">
    {onGo && <IconButton icon="previous" label="One turn back" disabled={isStart} onClick={() => onGo(-1)} />}
    <span role="status">{next ? describe(next, event) : 'Done'}</span>
    {onGo && <IconButton icon="next" label="One turn on" disabled={!next} onClick={() => onGo(1)} />}
  </div>
);
