import type { App } from '../app';
import { withoutCube } from '../core/modes';
import { CubeView, useCubeScreen } from './CubeScreen';
import { ConnectButton } from './Mode';
import { useAppState, useDevicePart } from './useApp';

/** Takes the place of the live cube until one is connected. */
export function ConnectCube({ app }: { app: App }) {
  const screen = useCubeScreen();
  const { settings } = useAppState(app);
  const { state, progress, error } = useDevicePart(app, (devices) => devices['smart-cube']);
  const name = useDevicePart(app, (devices) => devices.lastCube);
  const connecting = state === 'connecting';
  return (
    <section className="connect-cube fades" aria-label="Smart cube" data-connecting={connecting}>
      <CubeView screen={screen} label="Your smart cube, not connected" />
      <div>
        <ConnectButton app={app} kind="smart-cube">
          Connect cube
        </ConnectButton>
        <p className={error ? 'error' : 'muted'} role="status">
          {error ?? (connecting ? progress ?? 'Choose it in the browser window' : `Turn a face to wake ${name ?? 'it'}`)}
        </p>
        <button className="quiet" onClick={() => app.change({ mode: withoutCube(settings.mode) })}>
          Time without it
        </button>
      </div>
    </section>
  );
}
