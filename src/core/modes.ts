import { eventInfo, isSmartCubeEvent, type EventId } from './events';
import type { Settings } from './settings';

/** 'qiyi-timer' is any timer connected as "Bluetooth timer". Solves are saved with this name, so it stays. */
export type TimerKind = 'gan-timer' | 'qiyi-timer';

export interface ModeInfo {
  name: string;
  help: string;
  /** The timer that starts and stops the clock, if one does. */
  timer: TimerKind | null;
  /** Whether a smart cube is used. Without a timer, it starts and stops the clock itself. */
  cube: boolean;
}

const mode = (name: string, help: string, timer: TimerKind | null = null, cube = false): ModeInfo => ({ name, help, timer, cube });
const TOGETHER = 'The timer starts and stops the clock. The cube records every turn, so you also see your pickup and drop times. Stopping before it is solved gives +2 or DNF, and turning it between the scramble and the start gives DNF.';
const ON_3X3 = 'For 3x3.';

/** The ways to time a solve. One is in use at a time, and the whole page follows it. */
export const MODES = {
  keyboard: mode('Keyboard or touch', 'Hold Space, or a finger on the time, and let go to start.'),
  typing: mode('Typing', 'Type in times from a timer that is not connected.'),
  'gan-timer': mode('GAN timer', 'Solves are saved by themselves, even while you use another app.', 'gan-timer'),
  'qiyi-timer': mode('Bluetooth timer', 'For QiYi timers and adapters, and others that work like a QiYi or GAN timer. Solves are saved by themselves.', 'qiyi-timer'),
  'smart-cube': mode('Smart cube', `${ON_3X3} Do the scramble on the cube. Your first turn starts the clock, and solving the cube stops it.`, null, true),
  'gan-timer+cube': mode('GAN timer + smart cube', `${ON_3X3} ${TOGETHER}`, 'gan-timer', true),
  'qiyi-timer+cube': mode('Bluetooth timer + smart cube', `${ON_3X3} ${TOGETHER}`, 'qiyi-timer', true),
} satisfies Record<string, ModeInfo>;

export type Mode = keyof typeof MODES;
export const MODE_IDS = Object.keys(MODES) as Mode[];

/** What is really used for an event: move counts are typed in, and a smart cube can only be a 3x3. */
export function modeFor(chosen: Mode, event: EventId): Mode {
  if (eventInfo(event).kind === 'moves') return 'typing';
  const { timer, cube } = MODES[chosen];
  if (!cube) return chosen;
  if (timer) return isSmartCubeEvent(event) ? chosen : timer;
  // Blindfolded, the clock starts before the first turn, so a cube cannot start it.
  return isSmartCubeEvent(event) && event !== '333bf' ? chosen : 'keyboard';
}

/** Whether Space or a touch does anything: it starts a solve, or only the inspection when a timer does the rest. */
export const takesPresses = (used: Mode) => used !== 'typing' && !MODES[used].cube;

/** Which setting turns inspection on. It starts another way with a cube or a timer, so each is remembered. */
export function inspectionSetting(used: Mode): 'inspection' | 'cubeInspection' | 'timerInspection' {
  if (MODES[used].cube) return 'cubeInspection';
  return MODES[used].timer ? 'timerInspection' : 'inspection';
}

/** The same solve without a cube. */
export const withoutCube = (chosen: Mode): Mode => MODES[chosen].timer ?? 'keyboard';

export const inspects = (settings: Settings, used: Mode, event: EventId) => settings[inspectionSetting(used)] && eventInfo(event).inspection;
