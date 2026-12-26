import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { App } from '../app';
import { isSmartCubeEvent } from '../core/events';
import type { DevicesState } from '../devices/manager';

export const useAppState = (app: App) => useSyncExternalStore(app.state.subscribe, app.state.get);
export const useDevices = (app: App) =>
  useSyncExternalStore(app.devices.state.subscribe, app.devices.state.get);
/** One thing about the devices, so that a part of the page is drawn again only when that changes. */
export function useDevicePart<T>(app: App, pick: (devices: DevicesState) => T): T {
  return useSyncExternalStore(app.devices.state.subscribe, () => pick(app.devices.state.get()));
}
export const useTimer = (app: App) =>
  useSyncExternalStore(app.engine.subscribe, app.engine.getSnapshot);

const isFollowed = ({ 'smart-cube': { state }, cube }: DevicesState) =>
  (state === 'on' || state === 'reconnecting') && cube.stage !== 'free';

/** Whether a smart cube is connected and can be followed in this event. */
export function useCubeInUse(app: App): boolean {
  const { event } = useAppState(app);
  return useDevicePart(app, isFollowed) && isSmartCubeEvent(event);
}

/** Where the smart cube is in the scramble on screen, if one is connected. */
export function useCubeGuide(app: App) {
  const isInUse = useCubeInUse(app);
  const cube = useDevicePart(app, (devices) => devices.cube);
  const reconnecting = useDevicePart(app, (devices) => devices['smart-cube'].state === 'reconnecting');
  return isInUse ? { ...cube, reconnecting } : null;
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
