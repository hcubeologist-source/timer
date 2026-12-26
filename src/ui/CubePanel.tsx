import type { App } from '../app';
import { LiveCube } from './LiveCube';
import { useDevicePart, useMode, useTimer } from './useApp';

/** The cube on screen, with what to press when it does not match the one in the hands. */
export const CubePanel = ({ app }: { app: App }) => (
  <section className="cube-side" aria-label="Smart cube">
    <LiveCube app={app} />
    <CubeButtons app={app} />
  </section>
);

/** Always in the same place, so nobody has to look for them when the cube has lost count. */
export function CubeButtons({ app }: { app: App }) {
  const { timer } = useMode(app);
  const { phase } = useTimer(app);
  const stage = useDevicePart(app, ({ cube }) => cube.stage);
  const isSolved = useDevicePart(app, ({ cube }) => cube.solved);
  const isRunning = phase === 'running';
  return (
    <div className="cube-buttons">
      {/* While a timer runs, it alone says when the solve is over. */}
      <button disabled={isRunning && timer !== null} onClick={() => app.cubeIsSolved()}>
        {stage === 'unfinished' ? 'It was solved' : 'Cube is solved'}
      </button>
      <button disabled={isRunning || isSolved || (stage !== 'scrambling' && stage !== 'unsolved')} onClick={() => app.devices.tracker.arm()}>
        Cube is scrambled
      </button>
    </div>
  );
}
