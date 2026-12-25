import type { Source } from './types';

export type Phase = 'idle' | 'holding' | 'ready' | 'running';

export interface Snapshot {
  phase: Phase;
  /** On the main window's clock; null unless running. */
  startedAt: number | null;
  owner: Source | null;
}

export interface Finished {
  ms: number;
  source: Source;
}

interface Options {
  holdMs?: number;
  onFinish: (result: Finished) => void;
}

const IDLE: Snapshot = { phase: 'idle', startedAt: null, owner: null };

const isDevice = (source: Source) =>
  source === 'smart-cube' || source === 'gan-timer' || source === 'qiyi-timer';

/**
 * The single set of timing rules behind every way of recording a solve.
 *
 * Callers pass in when something happened. The engine never reads the clock itself, so a browser
 * that delays a background tab can make the screen late but cannot change a recorded time.
 */
export class TimerEngine {
  private snapshot: Snapshot = IDLE;
  private contactAt = 0;
  /** Set when a touch or key stops the timer, so holding on does not begin the next solve. */
  private waitingForRelease: Source | null = null;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private readonly holdMs: number;

  constructor(private readonly options: Options) {
    this.holdMs = options.holdMs ?? 300;
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** Hands or keys went down. Starts the hold, or stops a running solve. */
  contact(time: number, source: Source) {
    const { phase, owner, startedAt } = this.snapshot;
    if (phase === 'running') {
      if (owner !== source || startedAt === null) return;
      this.waitingForRelease = source;
      this.finish(time - startedAt, source);
      return;
    }
    if (phase !== 'idle' || this.waitingForRelease) return;
    this.contactAt = time;
    this.set({ phase: 'holding', startedAt: null, owner: source });
    // Only for the colour change. Whether the hold was long enough is decided on release.
    this.readyTimer = setTimeout(() => {
      if (this.snapshot.phase === 'holding') this.set({ ...this.snapshot, phase: 'ready' });
    }, this.holdMs);
  }

  /** Hands or keys were lifted. Starts the solve if they were held for long enough. */
  release(time: number, source: Source) {
    if (this.waitingForRelease === source) {
      this.waitingForRelease = null;
      return;
    }
    const { phase, owner } = this.snapshot;
    if (owner !== source || (phase !== 'holding' && phase !== 'ready')) return;
    if (time - this.contactAt >= this.holdMs) this.start(time, source);
    else this.set(IDLE);
  }

  /** The window lost focus, so the matching release may never arrive. */
  abandonHold() {
    this.waitingForRelease = null;
    if (this.snapshot.phase === 'holding' || this.snapshot.phase === 'ready') this.set(IDLE);
  }

  /** A physical timer reported hands on, ready or reset. */
  devicePhase(phase: 'idle' | 'holding' | 'ready', source: Source) {
    const { phase: current, owner } = this.snapshot;
    if (current === 'running' && owner !== source) return;
    this.set(phase === 'idle' ? IDLE : { phase, startedAt: null, owner: source });
  }

  /**
   * Starts at once. A device takes over from the keyboard, never the other way round. When a smart
   * cube and a timer are used together, whichever starts first times the solve and the other is
   * ignored, so it is not saved twice.
   */
  start(time: number, source: Source) {
    const { phase, owner } = this.snapshot;
    if (phase === 'running' && (!isDevice(source) || (owner !== null && isDevice(owner)))) return;
    this.set({ phase: 'running', startedAt: time, owner: source });
  }

  /** A device finished with its own measured time. Counts even if its start was missed. */
  deviceFinish(ms: number, source: Source) {
    const { phase, owner } = this.snapshot;
    if (phase === 'running' && owner !== source && owner !== null && isDevice(owner)) return;
    this.finish(ms, source);
  }

  /** Throws the current attempt away without recording it. */
  cancel(source?: Source) {
    if (source && this.snapshot.owner !== source) return;
    this.set(IDLE);
  }

  private finish(ms: number, source: Source) {
    this.set(IDLE);
    if (Number.isFinite(ms) && ms > 0) this.options.onFinish({ ms, source });
  }

  private set(next: Snapshot) {
    if (next.phase !== 'holding') clearTimeout(this.readyTimer);
    if (next === this.snapshot) return;
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }
}
