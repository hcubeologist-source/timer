import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from '../app';
import { MODES } from '../core/modes';
import type { DevicesState } from '../devices/manager';

export const useAppState = (app: App) => useSyncExternalStore(app.state.subscribe, app.state.get);
/** One thing about the devices, so that a part of the page is drawn again only when that changes. */
export function useDevicePart<T>(app: App, pick: (devices: DevicesState) => T): T {
  return useSyncExternalStore(app.devices.state.subscribe, () => pick(app.devices.state.get()));
}
export const useTimer = (app: App) =>
  useSyncExternalStore(app.engine.subscribe, app.engine.getSnapshot);

/** How the event on screen is timed, and with what. */
export function useMode(app: App) {
  useAppState(app);
  return { mode: app.mode, ...MODES[app.mode] };
}

/** Whether the smart cube is on screen, or missing although it is needed. Null when it has no part in this. */
export function useCubePresence(app: App): 'here' | 'missing' | null {
  const { cube } = useMode(app);
  const isHere = useDevicePart(app, ({ 'smart-cube': { state } }) => state === 'on' || state === 'reconnecting');
  return cube ? (isHere ? 'here' : 'missing') : null;
}

/** Where the smart cube is in the scramble on screen, if it is connected and can follow it. */
export function useCubeGuide(app: App) {
  const presence = useCubePresence(app);
  const cube = useDevicePart(app, (devices) => devices.cube);
  const reconnecting = useDevicePart(app, (devices) => devices['smart-cube'].state === 'reconnecting');
  return presence === 'here' && cube.stage !== 'free' ? { ...cube, reconnecting } : null;
}

/** The open session's solves and statistics. */
export function useSession(app: App) {
  useAppState(app);
  return app.session;
}

/** Keeps up with an element's size, for charts that draw themselves to fit. */
export function useSize<T extends HTMLElement>() {
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const observer = useRef<ResizeObserver>(undefined);
  const ref = useCallback((element: T | null) => {
    observer.current?.disconnect();
    if (!element) return;
    observer.current = new ResizeObserver(([{ contentRect }]) =>
      setSize({ width: Math.floor(contentRect.width), height: Math.floor(contentRect.height) }),
    );
    observer.current.observe(element);
  }, []);
  return [ref, width, height] as const;
}

/** Copies text and reports success for a moment, so a button can say "Copied". */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (text: string, view: Window = window) =>
    // The window the user is in has to do it: browsers refuse the clipboard to one without focus.
    void view.navigator.clipboard.writeText(text).then(() => setCopied(true), () => {});
  return [copied, copy] as const;
}
