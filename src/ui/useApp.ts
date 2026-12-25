import { useMemo, useSyncExternalStore } from 'react';
import type { App } from '../app';

export const useAppState = (app: App) => useSyncExternalStore(app.state.subscribe, app.state.get);
export const useDevices = (app: App) =>
  useSyncExternalStore(app.devices.state.subscribe, app.devices.state.get);
export const useTimer = (app: App) =>
  useSyncExternalStore(app.engine.subscribe, app.engine.getSnapshot);

/** Solves for the puzzle on screen, newest first. */
export function useEventSolves(app: App) {
  const { solves, event } = useAppState(app);
  return useMemo(() => solves.filter((solve) => solve.event === event), [solves, event]);
}
