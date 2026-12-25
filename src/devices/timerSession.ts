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
}

/** After hands lift too early, a timer goes back to idle by itself. That is not the reset button. */
const SETTLE_MS = 1500;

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
  /** Times of recent idle reports in a row, to tell a person pressing reset from a device repeating itself. */
  private idleRun: number[] = [];
  private repeatsItself = false;
  private readonly now: () => number;

  constructor(
    private readonly engine: TimerEngine,
    private readonly source: Source,
    private readonly options: Options = {},
  ) {
    this.now = options.now ?? (() => performance.now());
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
    else if (state === 'inspection') this.engine.startInspection(time);
    else if (state === 'disconnected') this.engine.cancel(this.source);
    else this.onIdle(time, previous);
  }

  private onIdle(time: number, previous: { state: TimerState; time: number } | null) {
    const settling = previous?.state === 'hands off' && time - previous.time < SETTLE_MS;
    const wasTouched = previous?.state === 'hands on' || previous?.state === 'ready';
    if (settling || wasTouched) {
      this.engine.devicePhase('idle', this.source);
      return;
    }
    if (this.isRepeating(time)) return;
    if (this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
    else if (this.atZero) this.engine.startInspection(time);
    else {
      this.atZero = true;
      this.engine.devicePhase('idle', this.source);
      this.options.onReset?.();
    }
  }

  /**
   * A device that sends "idle" as a regular heartbeat would switch inspection on and off by itself.
   * Four in a row at an even pace is a machine, not a person, so the button stops meaning inspection.
   */
  private isRepeating(time: number): boolean {
    this.idleRun = [...this.idleRun, time].slice(-4);
    const gaps = this.idleRun.slice(1).map((t, i) => t - this.idleRun[i]);
    if (gaps.at(-1)! < 80) return true; // the same press, sent twice
    if (gaps.length === 3 && Math.max(...gaps) - Math.min(...gaps) < 0.08 * Math.max(...gaps)) {
      if (!this.repeatsItself && this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
      this.repeatsItself = true;
    }
    return this.repeatsItself;
  }
}
