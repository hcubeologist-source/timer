import type { App } from '../app';
import { isSmartCubeEvent } from '../core/events';
import { CubeView, useCubeScreen } from './CubeScreen';
import { Icon } from './Icon';
import { useAppState, useDevicePart } from './useApp';

/** Whether the smart cube used last is not connected now, for instance after the page was reloaded. */
export function useMissingCube(app: App): boolean {
  const { event, settings } = useAppState(app);
  const isMissing = useDevicePart(
    app,
    ({ lastCube, 'smart-cube': { state } }) => lastCube !== null && (state === 'off' || state === 'connecting'),
  );
  return isMissing && isSmartCubeEvent(event) && settings.entry === 'timer';
}

/** Takes the place of the live cube until it is connected again. */
export function ConnectCube({ app }: { app: App }) {
  const screen = useCubeScreen();
  const { state, progress, error } = useDevicePart(app, (devices) => devices['smart-cube']);
  const name = useDevicePart(app, (devices) => devices.lastCube);
  const connecting = state === 'connecting';
  return (
    <section className="connect-cube fades" aria-label="Smart cube" data-connecting={connecting}>
      <CubeView screen={screen} label="Your smart cube, not connected" />
      <div>
        <button className="primary" disabled={connecting} onClick={() => void app.devices.connect('smart-cube')}>
          <Icon name="devices" /> {connecting ? 'Connecting…' : 'Connect cube'}
        </button>
        <p className={error ? 'error' : 'muted'} role="status">
          {error ?? (connecting ? progress ?? 'Choose it in the browser window' : `Turn a face to wake ${name}`)}
        </p>
        <button className="quiet" onClick={() => void app.devices.stopUsingCube()}>
          Time without it
        </button>
      </div>
    </section>
  );
}
