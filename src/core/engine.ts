import type { Penalty, Source } from './types';

export type Phase = 'idle' | 'inspecting' | 'holding' | 'ready' | 'running';

export interface Snapshot {
  phase: Phase;
  /** On the main window's clock; null unless running. */
  startedAt: number | null;
  /** When inspection began; stays set while holding to start. */
  inspectionAt: number | null;
  owner: Source | null;
}

export interface Finished {
  ms: number;
  source: Source;
  penalty: Penalty;
  /** How long inspection took, in milliseconds. Missing without inspection. */
  inspection?: number;
  /** Every turn of the solve, from a smart cube. */
  turns?: string;
}

interface Options {
  /** How long to hold before letting go starts the solve. Read each time, since it is a setting. */
  holdMs?: () => number;
  /** Whether the first press starts inspection instead of the solve. */
  inspection?: () => boolean;
  /** Whether a device starts and stops the clock. Then a press only starts inspection, or ends it. */
  isTimedByDevice?: () => boolean;
  /** Nothing is timed for now, whatever keys and devices say. */
  isOff?: () => boolean;
  onFinish: (result: Finished) => void;
}

const IDLE: Snapshot = { phase: 'idle', startedAt: null, inspectionAt: null, owner: null };

const isDevice = (source: Source) =>
  source === 'smart-cube' || source === 'gan-timer' || source === 'qiyi-timer';

/** WCA A4d: over 15 seconds adds two, over 17 is a DNF. From 2027, exactly 15.00 and 17.00 count as over. */
export function inspectionPenalty(elapsed: number): Penalty {
  if (elapsed >= 17_000) return 'dnf';
  return elapsed >= 15_000 ? 2000 : 0;
}

/**
 * The single set of timing rules behind every way of recording a solve.
 *
 * Callers pass in when something happened. The engine never reads the clock itself, so a browser
 * that delays a background tab can make the screen late but cannot change a recorded time.
 */
export class TimerEngine {
  private snapshot: Snapshot = IDLE;
  private contactAt = 0;
  private penalty: Penalty = 0;
  private inspection: number | undefined;
  /** Set when a press has done its job, so holding on does not also begin the next step. */
  private waitingForRelease: Source | null = null;
  private readyTimer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();

  constructor(private readonly options: Options) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = () => this.snapshot;

  /** Hands or keys went down. Starts inspection or the hold, or stops a running solve. */
  contact(time: number, source: Source) {
    if (this.options.isOff?.()) return;
    const { phase, owner, startedAt } = this.snapshot;
    if (phase === 'running') {
      if (owner !== source || startedAt === null) return;
      this.waitingForRelease = source;
      this.finish(time - startedAt, source);
      return;
    }
    if (this.waitingForRelease || phase === 'holding' || phase === 'ready') return;
    if (phase === 'idle' && this.options.inspection?.()) {
      this.waitingForRelease = source;
      this.startInspection(time);
      return;
    }
    if (this.options.isTimedByDevice?.()) {
      if (phase === 'inspecting') {
        this.waitingForRelease = source;
        this.cancel();
      }
      return;
    }
    this.contactAt = time;
    this.set({ ...this.snapshot, phase: 'holding', owner: source });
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
    else this.rest();
  }

  /** The window lost focus, so the matching release may never arrive. */
  abandonHold() {
    this.waitingForRelease = null;
    if (this.snapshot.phase === 'holding' || this.snapshot.phase === 'ready') this.rest();
  }

  startInspection(time: number) {
    if (this.snapshot.phase === 'idle' && !this.options.isOff?.()) {
      this.set({ phase: 'inspecting', startedAt: null, inspectionAt: time, owner: null });
    }
  }

  /** A physical timer reported hands on, ready, or hands off again. Inspection carries on through all of them. */
  devicePhase(phase: 'idle' | 'holding' | 'ready', source: Source) {
    if (this.options.isOff?.()) return;
    const { phase: current, owner } = this.snapshot;
    if (current === 'running' && owner !== source) return;
    if (phase === 'idle') this.rest();
    else this.set({ phase, startedAt: null, inspectionAt: this.snapshot.inspectionAt, owner: source });
  }

  /**
   * Starts at once. A device takes over from the keyboard, never the other way round, and no second
   * device can join in, so a solve is never saved twice.
   */
  start(time: number, source: Source) {
    if (this.options.isOff?.()) return;
    const { phase, owner, inspectionAt } = this.snapshot;
    if (phase === 'running' && (!isDevice(source) || (owner !== null && isDevice(owner)))) return;
    this.inspection = inspectionAt === null ? undefined : time - inspectionAt;
    this.penalty = this.inspection === undefined ? 0 : inspectionPenalty(this.inspection);
    this.set({ phase: 'running', startedAt: time, inspectionAt: null, owner: source });
  }

  /** A device finished with its own measured time. Counts even if its start was missed. */
  deviceFinish(ms: number, source: Source, turns?: string) {
    if (this.options.isOff?.()) return;
    const { phase, owner } = this.snapshot;
    if (phase === 'running' && owner !== source && owner !== null && isDevice(owner)) return;
    if (phase !== 'running') {
      this.penalty = 0;
      this.inspection = undefined;
    }
    this.finish(ms, source, turns);
  }

  /** Throws the current attempt or inspection away without recording it. */
  cancel(source?: Source) {
    if (source && this.snapshot.owner !== source) return;
    this.set(IDLE);
  }

  private get holdMs() {
    return this.options.holdMs?.() ?? 300;
  }

  /** Back to waiting: into inspection if it has begun, otherwise to idle. */
  private rest() {
    const { inspectionAt } = this.snapshot;
    this.set(inspectionAt === null ? IDLE : { phase: 'inspecting', startedAt: null, inspectionAt, owner: null });
  }

  private finish(ms: number, source: Source, turns?: string) {
    const { penalty, inspection } = this;
    clearTimeout(this.readyTimer);
    this.snapshot = IDLE;
    // The result goes out before the news that the clock stopped, so that a finished solve can be told from a cancelled one.
    if (Number.isFinite(ms) && ms > 0) {
      this.options.onFinish({
        ms, source, penalty, ...(inspection !== undefined && { inspection }), ...(turns !== undefined && { turns }),
      });
    }
    this.listeners.forEach((listener) => listener());
  }

  private set(next: Snapshot) {
    if (next.phase !== 'holding') clearTimeout(this.readyTimer);
    if (next === this.snapshot) return;
    this.snapshot = next;
    this.listeners.forEach((listener) => listener());
  }
}
