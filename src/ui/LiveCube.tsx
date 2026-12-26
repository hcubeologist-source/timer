import { useEffect } from 'react';
import type { App } from '../app';
import { FACES } from '../core/cubeNet';
import { faceTurn, type Stickers } from '../core/cube3';
import { still } from '../core/replay';
import { CubeView, useCubeScreen } from './CubeScreen';

const TURN_MS = 110;

/** A cube on screen that copies every turn of the real one. */
export function LiveCube({ app }: { app: App }) {
  const screen = useCubeScreen();
  useEffect(() => {
    const now = (): Stickers => Uint8Array.from(app.devices.tracker.facelets, (face) => FACES.indexOf(face));
    let shown = now();
    let frame = 0;
    screen.show(still(shown));
    const stop = app.devices.watchCube((change) => {
      cancelAnimationFrame(frame);
      const before = shown;
      shown = now();
      if (change.type === 'sync') return screen.show(still(shown));
      const { axis, layer, way } = faceTurn(FACES.indexOf(change.move[0]), change.move.endsWith("'") ? -1 : 1);
      const began = performance.now();
      const draw = () => {
        const progress = Math.min(1, (performance.now() - began) / TURN_MS);
        if (progress === 1) return screen.show(still(shown));
        const pose = { ...still(before), axis };
        pose.angles[layer! + 1] = way * (Math.PI / 2) * (1 - (1 - progress) ** 2);
        screen.show(pose);
        frame = requestAnimationFrame(draw);
      };
      draw();
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, [app, screen]);
  return <CubeView screen={screen} label="Your smart cube right now" className="live-cube" />;
}
