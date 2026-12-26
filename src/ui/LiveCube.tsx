import { useEffect } from 'react';
import type { App } from '../app';
import { holdWith } from '../coach/guide';
import { applyTurn, faceTurn, HOLDS, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { still } from '../core/replay';
import { CUBE, TurnQueue } from '../core/turnQueue';
import { keepDrawing } from './arrowCube';
import { CubeView, useCubeScreen } from './CubeScreen';

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);

/** A cube on screen that copies every turn of the real one. With a scramble, it points at the next turn of that. */
export function LiveCube({ app, scramble }: { app: App; scramble?: string }) {
  const screen = useCubeScreen();
  useEffect(() => {
    const { tracker, state } = app.devices;
    /** Held as somebody holds it for the scramble, or the arrows would point at the wrong sides. */
    const hold = () => HOLDS[scramble === undefined ? 0 : holdWith(tracker.held)];
    const now = (): Stickers => hold().turns.reduce(applyTurn, Uint8Array.from(tracker.facelets, (face) => FACES.indexOf(face)));
    const queue = new TurnQueue(now(), CUBE);
    const { wake, stop } = keepDrawing(screen, {
      advance: (ms) => {
        const pose = queue.advance(ms);
        // Whatever happened on the way, it comes to rest where the real cube is.
        if (queue.isStill && !isSame(queue.end, now())) queue.set(now());
        return queue.isStill ? still(queue.end) : pose;
      },
      isStill: () => queue.isStill,
      next: () => {
        const { stage, done, half, undo, way } = state.get().cube;
        if (scramble === undefined || stage !== 'scrambling') return null;
        if (undo.length > 0) return { id: String(done), pointed: [undo[0], true] };
        const move = (way ?? scramble).split(' ')[done];
        return move ? { id: `${done} ${half}`, pointed: [half ? move[0] : move, false] } : null;
      },
    });
    wake();
    const stops = [
      app.devices.watchCube((change) => {
        if (change.type === 'turn') {
          queue.add(faceTurn(hold().faces[FACES.indexOf(change.move[0])], change.move.endsWith("'") ? -1 : 1));
        } else if (isSame(queue.end, now())) {
          return; // the turns on their way lead there already
        } else queue.set(now());
        wake();
      }),
      ...(scramble === undefined ? [] : [state.subscribe(wake)]),
    ];
    return () => {
      stops.forEach((end) => end());
      stop();
    };
  }, [app, screen, scramble]);
  return (
    <CubeView
      screen={screen}
      label={scramble === undefined ? 'Your smart cube right now' : 'Your smart cube right now, with the next turn of the scramble marked'}
      className={scramble === undefined ? 'live-cube' : 'lesson-cube'}
    />
  );
}
