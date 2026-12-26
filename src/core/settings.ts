import type { Key } from './keys';
import { MODE_IDS, type Mode } from './modes';
import type { Method } from './steps';
import type { EventId } from './types';

export interface Settings {
  /** How solves are timed. */
  mode: Mode;
  /** Space or a touch starts inspection first. */
  inspection: boolean;
  /** How 8 and 12 seconds are announced. */
  calls: 'voice' | 'beep' | 'off';
  /** Add +2 or DNF when inspection runs over. */
  inspectionPenalty: boolean;
  /** Start inspection as soon as a smart cube is scrambled. */
  cubeInspection: boolean;
  /** Start and stop inspection with the reset button of a GAN timer, or with Space for another timer. */
  timerInspection: boolean;
  /** How smart cube solves are split into steps. */
  method: 'auto' | Method;
  holdMs: number;
  /** What the clock shows during a solve. */
  running: 'full' | 'tenths' | 'seconds' | 'hidden';
  /** Hide everything except the time during inspection and a solve. */
  focus: boolean;
  theme: 'system' | 'light' | 'dark' | 'black' | 'contrast';
  scrambleSize: 'small' | 'medium' | 'large';
  showImage: boolean;
  /** Cubes in a Multi-Blind attempt. */
  multiCount: number;
  fourKeys: Key[] | null;
}

export const DEFAULTS: Settings = {
  mode: 'keyboard',
  inspection: false,
  calls: 'voice',
  inspectionPenalty: true,
  cubeInspection: true,
  timerInspection: true,
  method: 'auto',
  holdMs: 300,
  running: 'full',
  focus: true,
  theme: 'system',
  scrambleSize: 'medium',
  showImage: true,
  multiCount: 3,
  fourKeys: null,
};

const CHOICES: Partial<Record<keyof Settings, readonly unknown[]>> = {
  mode: MODE_IDS,
  calls: ['voice', 'beep', 'off'],
  method: ['auto', 'cfop', 'roux', 'zz', 'lbl'],
  holdMs: [0, 300, 550],
  running: ['full', 'tenths', 'seconds', 'hidden'],
  theme: ['system', 'light', 'dark', 'black', 'contrast'],
  scrambleSize: ['small', 'medium', 'large'],
};

export const isKeys = (value: unknown): value is Key[] =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every((k) => typeof k?.code === 'string' && typeof k?.label === 'string');

/** Keeps what is valid and falls back to the default for the rest, so an old or edited file cannot break the app. */
export function readSettings(value: unknown): Settings {
  const given = { ...(typeof value === 'object' ? value : null) } as Record<string, unknown>;
  // Before there were modes, typing was a setting of its own.
  if (given.entry === 'typing') given.mode ??= 'typing';
  given.timerInspection ??= given.resetInspection;
  const valid = Object.entries(DEFAULTS).map(([key, fallback]) => {
    const choice = given[key];
    const options = CHOICES[key as keyof Settings];
    const ok =
      key === 'fourKeys'
        ? isKeys(choice)
        : key === 'multiCount'
          ? Number.isInteger(choice) && (choice as number) >= 2 && (choice as number) <= 60
          : options
            ? options.includes(choice)
            : typeof choice === typeof fallback;
    return [key, ok ? choice : fallback];
  });
  return Object.fromEntries(valid) as Settings;
}

/** The settings of this browser. */
export function recallSettings(): Settings {
  const saved = recall('settings') ?? { fourKeys: recall('four-keys') };
  const settings = readSettings(saved);
  // Before there were modes, the smart cube used last was the one to wait for.
  const waits = !Object.hasOwn(saved, 'mode') && settings.mode === 'keyboard' && typeof recall('last-cube') === 'string';
  return waits ? { ...settings, mode: 'smart-cube' } : settings;
}

export function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(`cube-timer:${key}`, JSON.stringify(value));
  } catch {
    // Only a convenience: the choice still applies until the page is closed.
  }
}

export function forget(key: string) {
  try {
    localStorage.removeItem(`cube-timer:${key}`);
  } catch {
    // Without storage there is nothing to forget.
  }
}

export function recall(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(`cube-timer:${key}`) ?? 'null');
  } catch {
    return null;
  }
}

/** The session last used for each event. */
export function recallSessions(): Partial<Record<EventId, string>> {
  const value = recall('open-sessions');
  return typeof value === 'object' && value !== null ? (value as Partial<Record<EventId, string>>) : {};
}
