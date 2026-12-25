import type { TimerEngine } from '../core/engine';
import type { Source } from '../core/types';
import { Heartbeat } from './heartbeat';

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
  /** The message as it arrived, for the log on the Devices page. */
  raw?: string;
}

interface Options {
  now?: () => number;
  /** The display was cleared after a solve. */
  onReset?: () => void;
  /** Whether the reset button may start inspection. Read each time, since it is a setting. */
  resetInspects?: () => boolean;
  /**
   * How the device uses "idle". A GAN timer sends it when reset is pressed and at no other time. A QiYi
   * timer or adapter may also send it unasked: see `Heartbeat`.
   */
  idleMeans?: 'reset' | 'unsure';
}

/** After hands lift too early, a timer goes back to idle by itself. That is not the reset button. */
const SETTLE_MS = 1500;
/** Idle reports closer together than this are the same press, sent again. */
const SAME_PRESS_MS = 600;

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
  private readonly heartbeat: Heartbeat | null;
  private readonly now: () => number;

  constructor(
    private readonly engine: TimerEngine,
    private readonly source: Source,
    private readonly options: Options = {},
  ) {
    this.now = options.now ?? (() => performance.now());
    this.heartbeat = options.idleMeans === 'unsure' ? new Heartbeat() : null;
  }

  /** For timers that can say, on connecting, what their display shows. */
  setDisplay(ms: number) {
    this.atZero = ms === 0;
  }

  handle({ state, ms }: TimerEvent) {
    const time = this.now();
    const previous = this.previous;
    this.previous = { state, time };
    if (state !== 'idle') this.heartbeat?.interrupt();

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
    const isPress = this.heartbeat
      ? this.heartbeat.isPress(time)
      : previous?.state !== 'idle' || time - previous.time >= SAME_PRESS_MS;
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
}
