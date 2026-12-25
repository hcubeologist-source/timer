import type { TimerEngine } from '../core/engine';
import type { Source } from '../core/types';

export type TimerState =
  | 'idle'
  | 'inspection'
  | 'hands on'
  | 'hands off'
  | 'ready'
  | 'running'
  | 'stopped'
  | 'finished'
  | 'disconnected';

export interface TimerEvent {
  state: TimerState;
  /** The time on the device's own display. */
  ms?: number;
}

interface Options {
  now?: () => number;
  /** The display was cleared after a solve. */
  onReset?: () => void;
  /** Whether the reset button may start inspection. Read each time, since it is a setting. */
  resetInspects?: () => boolean;
  /**
   * How the device uses "idle". A GAN timer sends it when reset is pressed and at no other time. A QiYi
   * timer or adapter also sends it unasked, so there it has to prove itself first: see `isPress`.
   */
  idleMeans?: 'reset' | 'unsure';
}

/** After hands lift too early, a timer goes back to idle by itself. That is not the reset button. */
const SETTLE_MS = 1500;
/** Idle reports closer together than this are the same press, sent again. */
const SAME_PRESS_MS = { reset: 600, unsure: 3000 };
/** How long a device must stay silent at zero to show that it does not repeat "idle" by itself. */
const QUIET_MS = 10_000;

/**
 * Turns reports from a physical timer into engine calls, counting each solve exactly once.
 *
 * The reset button does three jobs. After a solve it clears the display. Pressed again at zero, it
 * starts inspection. Pressed during inspection, it stops it.
 */
export class TimerSession {
  private countedMs: number | null = null;
  private previous: { state: TimerState; time: number } | null = null;
  private atZero = false;
  private trusted: boolean;
  private quietNeeded = QUIET_MS;
  /** Times of the latest idle reports in a row. */
  private idleRun: number[] = [];
  private readonly now: () => number;

  constructor(
    private readonly engine: TimerEngine,
    private readonly source: Source,
    private readonly options: Options = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.trusted = options.idleMeans !== 'unsure';
  }

  /** For timers that can say, on connecting, what their display shows. */
  setDisplay(ms: number) {
    this.atZero = ms === 0;
  }

  handle({ state, ms }: TimerEvent) {
    const time = this.now();
    const previous = this.previous;
    this.previous = { state, time };
    if (state !== 'idle') this.idleRun = [];

    if (state === 'stopped') {
      // Some timers report the same finished solve twice, as a status and as a record.
      if (!ms || this.countedMs === ms) return;
      this.countedMs = ms;
      this.atZero = false;
      this.engine.deviceFinish(ms, this.source);
      return;
    }
    if (state === 'finished') return;
    if (state !== 'disconnected') this.countedMs = null;

    if (state === 'running') {
      this.atZero = false;
      this.engine.start(time - (ms ?? 0), this.source);
    } else if (state === 'hands on') this.engine.devicePhase('holding', this.source);
    else if (state === 'ready') this.engine.devicePhase('ready', this.source);
    else if (state === 'hands off') this.engine.devicePhase('idle', this.source);
    else if (state === 'inspection') this.inspect(time);
    else if (state === 'disconnected') this.engine.cancel(this.source);
    else this.onIdle(time, previous);
  }

  private inspect(time: number) {
    if (this.options.resetInspects?.() ?? true) this.engine.startInspection(time);
  }

  private onIdle(time: number, previous: { state: TimerState; time: number } | null) {
    const settling = previous?.state === 'hands off' && time - previous.time < SETTLE_MS;
    const wasTouched = previous?.state === 'hands on' || previous?.state === 'ready';
    const isPress = this.isPress(time);
    if (settling || wasTouched) {
      this.engine.devicePhase('idle', this.source);
      return;
    }
    if (!this.atZero) {
      this.atZero = true;
      if (this.engine.getSnapshot().phase !== 'inspecting') this.engine.devicePhase('idle', this.source);
      this.options.onReset?.();
      return;
    }
    if (!isPress) return;
    if (this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
    else this.inspect(time);
  }

  /**
   * Whether this "idle" is somebody pressing reset. A device that repeats it would otherwise start and
   * stop inspection by itself, so one that might do that is only believed after staying silent for a
   * while at zero, and any device that keeps an even beat stops being believed.
   */
  private isPress(time: number): boolean {
    const last = this.idleRun.at(-1);
    const gap = last === undefined ? Infinity : time - last;
    const run = [...this.idleRun, time].slice(-4);
    this.idleRun = run;
    if (gap !== Infinity && gap >= this.quietNeeded) this.trusted = true;

    const gaps = run.slice(1).map((t, i) => t - run[i]);
    const longest = Math.max(...gaps);
    if (gaps.length === 3 && longest - Math.min(...gaps) < 0.15 * longest) {
      if (this.trusted && this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
      this.trusted = false;
      this.quietNeeded = Math.max(this.quietNeeded, 2.5 * longest);
    }
    return this.trusted && gap >= SAME_PRESS_MS[this.options.idleMeans ?? 'reset'];
  }
}
