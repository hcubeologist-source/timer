import type { TwistyPlayer } from 'cubing/twisty';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { App } from '../app';
import { cubeNet, FACES } from '../core/cubeNet';
import { eventInfo, isSmartCubeEvent, type EventId } from '../core/events';
import { IconButton } from './Controls';
import { useAppState, useCopy, useDevices } from './useApp';

/** Where the smart cube is in the scramble on screen, if one is connected. */
export function useCubeGuide(app: App) {
  const { event } = useAppState(app);
  const devices = useDevices(app);
  const { state } = devices['smart-cube'];
  const following = (state === 'on' || state === 'reconnecting') && isSmartCubeEvent(event) && devices.cube.stage !== 'free';
  return following ? { ...devices.cube, reconnecting: state === 'reconnecting' } : null;
}

export function Scramble({ app }: { app: App }) {
  const { event, scramble, scrambleFailed, hasPrevious, settings } = useAppState(app);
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
          ) : guide && guide.stage !== 'solving' ? (
            <GuidedMoves scramble={scramble} done={guide.done} undo={guide.undo} />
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
      </div>
    </section>
  );
}

/** Moves stay whole when the line wraps. */
const Move = ({ children, state }: { children: string; state?: 'done' | 'next' | 'undo' }) => (
  <>
    <span className="move" data-state={state}>
      {children}
    </span>{' '}
  </>
);

/** The scramble with finished moves faded, the next one marked, and any wrong turns to undo first. */
function GuidedMoves({ scramble, done, undo }: { scramble: string; done: number; undo: string[] }) {
  return (
    <p>
      {scramble.split(' ').map((move, i) => (
        <span key={i}>
          {i === done && undo.map((turn, j) => <Move key={j} state="undo">{turn}</Move>)}
          <Move state={i < done ? 'done' : i === done && undo.length === 0 ? 'next' : undefined}>{move}</Move>
        </span>
      ))}
      {done === scramble.split(' ').length && undo.map((turn, j) => <Move key={j} state="undo">{turn}</Move>)}
    </p>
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

/** The drawing code for the other puzzles is large, so it loads when an event is about to be chosen. */
export const loadPictures = () => import('cubing/twisty');

function PuzzlePicture({ puzzle, scramble }: { puzzle: string; scramble: string }) {
  const box = useRef<HTMLDivElement>(null);
  const drawing = useRef<{ puzzle: string; player: TwistyPlayer } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadPictures().then(
      ({ TwistyPlayer }) => {
        if (cancelled || !box.current) return;
        if (drawing.current?.puzzle === puzzle) {
          drawing.current.player.experimentalSetupAlg = scramble;
          return;
        }
        const player = new TwistyPlayer({
          puzzle: puzzle as 'fto',
          experimentalSetupAlg: scramble,
          visualization: '2D',
          background: 'none',
          controlPanel: 'none',
        });
        drawing.current = { puzzle, player };
        box.current.replaceChildren(player);
      },
      () => setFailed(true),
    );
    return () => void (cancelled = true);
  }, [puzzle, scramble]);

  if (failed) return <p className="muted">The picture could not be loaded.</p>;
  return <div className="puzzle-picture" ref={box} />;
}
