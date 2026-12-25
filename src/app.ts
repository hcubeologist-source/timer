import { TimerEngine, type Finished } from './core/engine';
import { readCsTimerCsv } from './core/importCsv';
import { KeyInput, type Key, type KeyTest } from './core/keys';
import { LiveState } from './core/liveState';
import { ScrambleQueue } from './core/scrambles';
import { SolveStore } from './core/store';
import { formatSolve } from './core/time';
import type { EventId, Penalty, Solve, Where } from './core/types';
import { Devices } from './devices/manager';

export interface AppState {
  event: EventId;
  scramble: string | null;
  scrambleFailed: boolean;
  /** Every event, newest first. */
  solves: Solve[];
  loaded: boolean;
  /** The result of the last action, with a way back where there is one. */
  notice: { text: string; undo?: () => Promise<void> } | null;
  problem: string | null;
  popOut: Window | null;
  fourKeys: Key[] | null;
  keyTest: KeyTest | null;
}

function remember(key: string, value: unknown) {
  try {
    localStorage.setItem(`cube-timer:${key}`, JSON.stringify(value));
  } catch {
    // Only a convenience: the setting still applies until the page is closed.
  }
}

function recall<T>(key: string, isValid: (value: unknown) => value is T): T | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(`cube-timer:${key}`) ?? 'null');
    return isValid(value) ? value : null;
  } catch {
    return null;
  }
}

const isEvent = (value: unknown): value is EventId => value === '333' || value === 'fto';
const isKeys = (value: unknown): value is Key[] =>
  Array.isArray(value) &&
  value.length === 4 &&
  value.every((k) => typeof k?.code === 'string' && typeof k?.label === 'string');

const newestFirst = (solves: Solve[]) => solves.sort((a, b) => b.at - a.at);

/** Everything the page can do. React only draws `state` and calls these methods. */
export class App {
  readonly state = new LiveState<AppState>({
    event: recall('event', isEvent) ?? '333',
    scramble: null,
    scrambleFailed: false,
    solves: [],
    loaded: false,
    notice: null,
    problem: null,
    popOut: null,
    fourKeys: recall('four-keys', isKeys),
    keyTest: null,
  });

  readonly engine = new TimerEngine({ onFinish: (result) => this.record(result) });
  readonly devices = new Devices(this.engine);
  readonly keys = new KeyInput({
    engine: this.engine,
    fourKeys: () => this.state.get().fourKeys,
    onTest: (keyTest) => this.state.set({ keyTest }),
    onFourHeld: (keys) => this.setFourKeys(keys),
  });

  private readonly store = new SolveStore();
  private readonly queues = new Map<EventId, ScrambleQueue>();
  private scrambleRequest = 0;

  async start() {
    void this.nextScramble();
    try {
      const stored = await this.store.all();
      // A solve may already have finished while the saved ones were loading.
      const ids = new Set(stored.map((solve) => solve.id));
      const early = this.state.get().solves.filter((solve) => !ids.has(solve.id));
      this.state.set({ solves: newestFirst([...early, ...stored]), loaded: true });
    } catch {
      this.state.set({
        loaded: true,
        problem: 'This browser is blocking storage, so solves will be lost when the page closes.',
      });
    }
  }

  setEvent(event: EventId) {
    if (event === this.state.get().event) return;
    remember('event', event);
    this.engine.cancel();
    this.state.set({ event });
    void this.nextScramble();
  }

  async nextScramble() {
    const { event } = this.state.get();
    const request = ++this.scrambleRequest;
    this.state.set({ scramble: null, scrambleFailed: false });
    if (!this.queues.has(event)) this.queues.set(event, new ScrambleQueue(event));
    try {
      const scramble = await this.queues.get(event)!.next();
      if (request !== this.scrambleRequest) return;
      this.state.set({ scramble });
      this.devices.tracker.setScramble(event === '333' ? scramble : null);
    } catch {
      if (request === this.scrambleRequest) this.state.set({ scrambleFailed: true });
    }
  }

  private record({ ms, source }: Finished) {
    const { event, scramble, solves } = this.state.get();
    const solve: Solve = {
      id: crypto.randomUUID(),
      event,
      ms,
      penalty: 0,
      scramble: scramble ?? '',
      at: Date.now(),
      source,
      where: this.whereIsTheUser(),
    };
    this.state.set({ solves: newestFirst([solve, ...solves]), notice: null });
    void this.save(solve);
    void this.nextScramble();
  }

  setPenalty(solve: Solve, penalty: Penalty) {
    const changed = { ...solve, penalty };
    const { solves } = this.state.get();
    this.state.set({ solves: solves.map((s) => (s.id === solve.id ? changed : s)) });
    void this.save(changed);
  }

  async remove(solve: Solve) {
    await this.change(async () => {
      await this.store.remove(solve.id);
      const { solves } = this.state.get();
      this.state.set({
        solves: solves.filter((s) => s.id !== solve.id),
        notice: {
          text: `Deleted ${formatSolve(solve)}`,
          undo: async () => {
            await this.store.put(solve);
            this.state.set({ solves: newestFirst([solve, ...this.state.get().solves]) });
          },
        },
      });
    });
  }

  async undo() {
    const { notice } = this.state.get();
    if (!notice?.undo) return;
    this.state.set({ notice: null });
    await this.change(notice.undo);
  }

  async importFile(file: File) {
    await this.change(async () => {
      const { solves, event, skipped } = readCsTimerCsv(await file.text());
      if (!event) throw new Error('This page only knows 3x3 and FTO so far, and this file looks like another puzzle.');
      const added = await this.store.addNew(solves);
      void navigator.storage?.persist?.().catch(() => {});
      const ids = new Set(added.map((solve) => solve.id));
      this.setEvent(event);
      const lines = skipped.length > 0 ? `, ${skipped.length} unreadable lines skipped` : '';
      this.state.set({
        solves: newestFirst([...added, ...this.state.get().solves]),
        notice:
          added.length === 0
            ? { text: `Nothing new: all ${solves.length} solves are already here${lines}` }
            : {
                text: `${added.length} solves imported${lines}`,
                undo: async () => {
                  await this.store.remove(...ids);
                  this.state.set({ solves: this.state.get().solves.filter((s) => !ids.has(s.id)) });
                },
              },
      });
    });
  }

  setPopOut(popOut: Window | null) {
    this.state.set({ popOut });
  }

  setFourKeys(fourKeys: Key[] | null) {
    remember('four-keys', fourKeys);
    this.state.set({ fourKeys });
  }

  dismissNotice() {
    this.state.set({ notice: null });
  }

  dismissProblem() {
    this.state.set({ problem: null });
  }

  private save(solve: Solve) {
    return this.change(() => this.store.put(solve), 'The last change could not be saved on this device.');
  }

  private async change(action: () => Promise<void>, message?: string) {
    try {
      await action();
    } catch (error) {
      console.error(error);
      const text = message ?? (error instanceof Error ? error.message : 'Something went wrong.');
      this.state.set({ problem: text });
    }
  }

  private whereIsTheUser(): Where {
    // The page can also claim the focus while its pop-out has it, so the pop-out is asked first.
    if (this.state.get().popOut?.document.hasFocus()) return 'pop-out';
    if (document.hasFocus()) return 'main';
    return document.visibilityState === 'hidden' ? 'another app, tab hidden' : 'another app';
  }
}
