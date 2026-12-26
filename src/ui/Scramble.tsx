import { useEffect, useMemo, useRef, useState } from 'react';
import type { App } from '../app';
import { isCoachEvent } from '../coach/sets';
import { cubeNet, FACES } from '../core/cubeNet';
import { eventInfo, type EventId } from '../core/events';
import type { Step } from '../devices/cubeState';
import type { CubeStage } from '../devices/cubeTracker';
import { IconButton } from './Controls';
import { drawPuzzle } from './puzzlePicture';
import { useAppState, useCopy, useCubeGuide } from './useApp';

/** `plain` leaves out where a smart cube is in it. */
export function Scramble({ app, plain = false }: { app: App; plain?: boolean }) {
  const { event, scramble, scrambleFailed, hasPrevious, settings, view } = useAppState(app);
  const guide = useCubeGuide(app);
  const [copied, copy] = useCopy();
  const box = useRef<HTMLElement>(null);
  const { kind } = eventInfo(event);
  const moves = scramble?.split(/\s+/).length ?? 0;
  const length = moves > 90 ? 'huge' : moves > 45 ? 'long' : moves > 25 ? 'medium' : 'short';

  return (
    <section className="scramble" data-size={settings.scrambleSize} data-length={length} data-event={event} aria-label="Scramble" ref={box}>
      {scrambleFailed ? (
        <p>
          No scramble could be made.{' '}
          <button className="link" onClick={() => app.nextScramble()}>
            Try again
          </button>
        </p>
      ) : (
        <div className="moves" aria-busy={scramble === null} tabIndex={-1}>
          {scramble === null ? (
            <p className="muted">Making the first scramble…</p>
          ) : guide && !plain && guide.stage !== 'solving' ? (
            <GuidedMoves {...guide} moves={(guide.way ?? scramble).split(' ')} isOwnWay={guide.way !== null} />
          ) : (
            scramble.split('\n').map((line, i) => (
              <p key={i}>
                {kind === 'multi' && <b className="cube-number">{i + 1}</b>}
                {line.split(' ').map((move, j) => (
                  <Move key={j}>{move}</Move>
                ))}
              </p>
            ))
          )}
        </div>
      )}
      <div className="scramble-tools">
        {kind === 'multi' && (
          <label className="multi-count">
            Cubes
            <input
              type="number"
              min={2}
              max={60}
              value={settings.multiCount}
              onChange={(e) => {
                const multiCount = Number(e.target.value);
                if (multiCount >= 2 && multiCount <= 60) app.change({ multiCount });
              }}
            />
          </label>
        )}
        <IconButton icon="previous" label="Previous scramble" disabled={!hasPrevious} onClick={() => app.previousScramble()} />
        <IconButton
          icon={copied ? 'check' : 'copy'}
          label={copied ? 'Copied' : 'Copy scramble'}
          disabled={!scramble}
          onClick={() => scramble && copy(scramble, box.current?.ownerDocument.defaultView ?? window)}
        />
        <IconButton icon="next" label="Next scramble" onClick={() => app.nextScramble()} />
        {view === 'timer' && isCoachEvent(event) && <IconButton icon="coach" label="Coach" text className="ask-coach" onClick={() => app.coach()} />}
      </div>
    </section>
  );
}

interface MoveProps {
  children: string;
  state?: 'done' | 'next' | 'undo';
  /** The first quarter of a half turn is made. */
  half?: boolean;
}

/** Moves stay whole when the line wraps. */
const Move = ({ children, state, half }: MoveProps) => (
  <>
    <span className="move" data-state={state} data-half={half || undefined}>
      {half ? <><i>{children[0]}</i>{children.slice(1)}</> : children}
    </span>{' '}
  </>
);

/** With more wrong turns than this, somebody is doing something else. */
const MOST_UNDONE = 4;

interface GuidedProps extends Step {
  moves: string[];
  undo: string[];
  stage: CubeStage;
  /** They do not begin at a solved cube, but where this one is. */
  isOwnWay: boolean;
}

/** The scramble with finished moves faded, the next one marked, and any wrong turns to undo first. */
function GuidedMoves({ moves, done, half, ahead, undo, stage, isOwnWay }: GuidedProps) {
  const stateOf = (i: number) => {
    if (i < done || (i === done + 1 && ahead === 'done')) return 'done';
    return i === done && undo.length === 0 ? 'next' : undefined;
  };
  const isLost = stage === 'unsolved' || undo.length > MOST_UNDONE;
  const back = isLost ? null : undo.map((turn, j) => <Move key={j} state="undo">{turn}</Move>);
  return (
    <>
      <p>
        {moves.map((move, i) => (
          <span key={i}>
            {i === done && back}
            <Move state={isLost ? undefined : stateOf(i)} half={(i === done && half) || (i === done + 1 && ahead === 'half')}>
              {move}
            </Move>
          </span>
        ))}
        {done === moves.length && back}
      </p>
      {(isLost || isOwnWay) && (
        <p className="way-note" role="status">
          {isLost ? 'Your cube is somewhere else. Hold it still and the moves change to start from there.' : 'These start from where your cube is now and end in the same scramble.'}
        </p>
      )}
    </>
  );
}

/** What the puzzle looks like after the scramble. */
export function ScrambleImage({ event, scramble }: { event: EventId; scramble: string | null }) {
  const { puzzle, name } = eventInfo(event);
  const size = /^(\d)x\d/.exec(puzzle)?.[1];
  return (
    <div className="scramble-image" data-puzzle={puzzle} role="img" aria-label={`${name} after the scramble`}>
      {scramble === null ? null : size ? <CubePicture size={Number(size)} scramble={scramble} /> : <PuzzlePicture puzzle={puzzle} scramble={scramble} />}
    </div>
  );
}

/** Where each face sits when the cube is unfolded, in the order URFDLB. */
const LAYOUT = [[1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [3, 1]];

function CubePicture({ size, scramble }: { size: number; scramble: string }) {
  const paths = useMemo(() => {
    try {
      const net = cubeNet(size, scramble);
      const step = 30 / size;
      const drawn = Object.fromEntries([...FACES].map((face) => [face, '']));
      [...net].forEach((colour, i) => {
        const [column, row] = LAYOUT[Math.floor(i / (size * size))];
        const x = column * 32 + (i % size) * step;
        const y = row * 32 + (Math.floor(i / size) % size) * step;
        drawn[colour] += `M${x.toFixed(2)} ${y.toFixed(2)}h${step.toFixed(2)}v${step.toFixed(2)}h-${step.toFixed(2)}z`;
      });
      return Object.entries(drawn);
    } catch {
      return null; // an imported scramble can use moves from another notation
    }
  }, [size, scramble]);
  if (!paths) return <p className="muted">There is no picture for this scramble.</p>;
  return (
    <svg viewBox="-1 -1 128 96" strokeWidth={size > 5 ? 0.5 : 0.8}>
      {paths.map(([face, d]) => (
        <path key={face} data-face={face} d={d} />
      ))}
    </svg>
  );
}

/** Loads the drawing first, and keeps the last picture up until the next one is ready. */
function PuzzlePicture({ puzzle, scramble }: { puzzle: string; scramble: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let cancelled = false;
    drawPuzzle(puzzle, scramble).then(
      (drawing) => {
        if (cancelled) return;
        box.current?.replaceChildren(drawing);
        setFailed(false);
      },
      () => {
        if (cancelled) return;
        box.current?.replaceChildren();
        setFailed(true);
      },
    );
    return () => void (cancelled = true);
  }, [puzzle, scramble]);
  return (
    <>
      <div className="puzzle-picture" ref={box} hidden={failed} />
      {failed && <p className="muted">There is no picture for this scramble.</p>}
    </>
  );
}
