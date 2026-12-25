import { useEffect, useRef, useState } from 'react';
import type { App } from '../app';
import { eventInfo, isSmartCubeEvent, type EventId } from '../core/events';
import { IconButton } from './Controls';
import { useAppState, useCopy, useDevices } from './useApp';

/** Whether a connected smart cube is following the scramble on screen. */
export function useCubeGuide(app: App) {
  const { event } = useAppState(app);
  const devices = useDevices(app);
  const on = devices['smart-cube'].state === 'on' && isSmartCubeEvent(event) && devices.cube.stage !== 'free';
  return on ? devices.cube : null;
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
          <button className="link" onClick={() => void app.nextScramble()}>
            Try again
          </button>
        </p>
      ) : (
        <div className="moves" aria-busy={scramble === null} tabIndex={-1}>
          {scramble === null ? (
            <p className="muted">Making a scramble…</p>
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
        <IconButton icon="next" label="Next scramble" onClick={() => void app.nextScramble()} />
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

/** What the puzzle looks like after the scramble. The drawing code is large, so it loads when first needed. */
export function ScrambleImage({ event, scramble }: { event: EventId; scramble: string | null }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const { puzzle, name } = eventInfo(event);

  useEffect(() => {
    if (!scramble) return;
    let cancelled = false;
    import('cubing/twisty').then(
      ({ TwistyPlayer }) => {
        if (cancelled || !box.current) return;
        const player = new TwistyPlayer({
          // The built-in 3x3 drawing repeats some stickers around the top. Described by its cuts, it does not.
          ...(puzzle === '3x3x3'
            ? { experimentalPuzzleDescription: 'c f 0.333333333333333' }
            : { puzzle: puzzle as 'fto' }),
          experimentalSetupAlg: scramble,
          visualization: '2D',
          background: 'none',
          controlPanel: 'none',
        });
        box.current.replaceChildren(player);
      },
      () => setFailed(true),
    );
    return () => void (cancelled = true);
  }, [puzzle, scramble]);

  if (failed) return <p className="muted">The picture could not be loaded.</p>;
  return <div className="scramble-image" data-puzzle={puzzle} ref={box} role="img" aria-label={`${name} after the scramble`} />;
}
