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

/** Turns reports from a physical timer into engine calls, counting each solve exactly once. */
export class TimerSession {
  private countedMs: number | null = null;

  constructor(
    private readonly engine: TimerEngine,
    private readonly source: Source,
    private readonly now: () => number = () => performance.now(),
  ) {}

  handle({ state, ms }: TimerEvent) {
    if (state === 'stopped') {
      // Some timers report the same finished solve twice, as a status and as a record.
      if (!ms || this.countedMs === ms) return;
      this.countedMs = ms;
      this.engine.deviceFinish(ms, this.source);
      return;
    }
    if (state === 'finished') return;
    if (state !== 'disconnected') this.countedMs = null;

    if (state === 'running') this.engine.start(this.now() - (ms ?? 0), this.source);
    else if (state === 'hands on') this.engine.devicePhase('holding', this.source);
    else if (state === 'ready') this.engine.devicePhase('ready', this.source);
    else if (state === 'disconnected') this.engine.cancel(this.source);
    else this.engine.devicePhase('idle', this.source);
  }
}
