import { useEffect } from 'react';
import type { App } from '../app';
import { FACES } from '../core/cubeNet';
import { faceTurn, type Stickers } from '../core/cube3';
import { still } from '../core/replay';
import { TurnQueue } from '../core/turnQueue';
import { CubeView, useCubeScreen } from './CubeScreen';

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);

/** A cube on screen that copies every turn of the real one. */
export function LiveCube({ app }: { app: App }) {
  const screen = useCubeScreen();
  useEffect(() => {
    const now = (): Stickers => Uint8Array.from(app.devices.tracker.facelets, (face) => FACES.indexOf(face));
    const queue = new TurnQueue(now());
    let frame = 0;
    let drawnAt = 0;
    screen.show(queue.advance(0));

    const draw = (time: number) => {
      const pose = queue.advance(Math.max(0, time - drawnAt));
      // Whatever happened on the way, it comes to rest where the real cube is.
      if (queue.isStill && !isSame(queue.end, now())) queue.set(now());
      screen.show(queue.isStill ? still(queue.end) : pose);
      drawnAt = time;
      frame = queue.isStill ? 0 : requestAnimationFrame(draw);
    };
    const stop = app.devices.watchCube((change) => {
      if (change.type === 'turn') {
        queue.add(faceTurn(FACES.indexOf(change.move[0]), change.move.endsWith("'") ? -1 : 1));
      } else if (isSame(queue.end, now())) {
        return; // the turns on their way lead there already
      } else queue.set(now());
      if (frame) return;
      drawnAt = performance.now();
      frame = requestAnimationFrame(draw);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [app, screen]);
  return <CubeView screen={screen} label="Your smart cube right now" className="live-cube" />;
}
