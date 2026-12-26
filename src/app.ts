import { isCoachEvent } from './coach/sets';
import { call, watchInspection } from './core/calls';
import { count } from './core/count';
import { TimerEngine, type Finished } from './core/engine';
import { isEvent, shortName, type EventId } from './core/events';
import { readFile, writeBackup, writeCsv, type ImportedFile, type ImportedSession } from './core/files';
import { KeyInput, type KeyTest } from './core/keys';
import { LiveState } from './core/liveState';
import { inspects, modeFor, MODES, takesPresses, type Mode } from './core/modes';
import { formatSolve } from './core/score';
import { Scrambler } from './core/scrambles';
import { readSettings, recall, recallSessions, recallSettings, remember, type Settings } from './core/settings';
import { summarize, type Summary } from './core/stats';
import { SolveStore } from './core/store';
import { parseResult, type TypedResult } from './core/typed';
import type { Penalty, Session, Solve, Where } from './core/types';
import { isReplaced } from './core/version';
import { Devices } from './devices/manager';

export type View = 'timer' | 'coach' | 'solves' | 'stats' | 'settings';
const VIEWS: readonly string[] = ['timer', 'coach', 'solves', 'stats', 'settings'];
const viewInAddress = (): View => {
  const name = location.hash.slice(1);
  if (name === 'devices') return 'settings'; // where they used to be
  return VIEWS.includes(name) ? (name as View) : 'timer';
};

export type Dialog =
  | { type: 'event' }
  | { type: 'session' }
  | { type: 'shortcuts' }
  /** What somebody told the coach they know. */
  | { type: 'know' }
  /** Asks before deleting a session's solves, and the session itself unless `keep` is set. */
  | { type: 'clear'; session: Session; keep: boolean }
  /** `play` starts the replay at once, for a solve that has one. */
  | { type: 'solve'; id: string; play?: boolean }
  /** `end` is the place of the average's last solve, counting from the oldest. */
  | { type: 'average'; size: number; end: number }
  | { type: 'import'; sessions: ImportedSession[] };

export interface AppState {
  view: View;
  /** The solve that the coach is to go over, once its scramble is on screen. */
  goingOver: string | null;
  event: EventId;
  sessionId: string;
  sessions: Session[];
  /** Null while the first one of a puzzle is still being made. */
  scramble: string | null;
  scrambleFailed: boolean;
  hasPrevious: boolean;
  /** Every session, newest first. */
  solves: Solve[];
  loaded: boolean;
  /** The result of the last action, with a way back where there is one. */
  notice: { text: string; undo?: () => Promise<void>; isUpdate?: boolean } | null;
  problem: string | null;
  popOut: Window | null;
  keyTest: KeyTest | null;
  dialog: Dialog | null;
  /** A physical timer was reset, so the display goes back to zero. */
  cleared: boolean;
  settings: Settings;
}

export interface SessionView {
  /** Oldest first. */
  solves: Solve[];
  summary: Summary;
}

const newestFirst = (solves: Solve[]) => solves.sort((a, b) => b.at - a.at);

/** Every event has a first session, which exists before anything is stored in it. */
const firstSession = (event: EventId): Session => ({ id: event, name: 'Main', event, createdAt: 0 });

function download(name: string, contents: string, type: string) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const today = () => new Date().toLocaleDateString('sv'); // 2027-01-31

/** Everything the page can do. React only draws `state` and calls these methods. */
export class App {
  readonly state: LiveState<AppState>;
  readonly engine: TimerEngine;
  readonly devices: Devices;
  readonly keys: KeyInput;

  private readonly store = new SolveStore();
  private readonly scrambler = new Scrambler({
    // Not during a solve, which would then be saved with a scramble it did not use.
    onReady: () => this.state.get().scramble === null && this.engine.getSnapshot().phase !== 'running' && this.advance(),
    onFail: () => {
      if (this.state.get().scramble === null) this.state.set({ scrambleFailed: true });
      void this.checkVersion();
    },
  });
  private readonly openSessions = recallSessions();
  /** Scrambles seen for the current event, so the previous one can be brought back. */
  private trail: string[] = [];
  /** Whether the timer went back to zero since the last solve. */
  private isTimerReset = false;
  private trailAt = -1;
  /** What was being timed before the coach took over with another event. */
  private leftEvent: EventId | null = null;
  /** Scrambles somebody has seen a solution to. */
  private readonly coached = new Set<string>();
  private view: { from: Solve[]; id: string; result: SessionView } | null = null;

  constructor() {
    const savedEvent = recall('event');
    const view = viewInAddress();
    const event = isEvent(savedEvent) && (view !== 'coach' || isCoachEvent(savedEvent)) ? savedEvent : '333';
    this.state = new LiveState<AppState>({
      view,
      goingOver: null,
      event,
      sessionId: this.openSessions[event] ?? event,
      sessions: [],
      scramble: null,
      scrambleFailed: false,
      hasPrevious: false,
      solves: [],
      loaded: false,
      notice: null,
      problem: null,
      popOut: null,
      keyTest: null,
      dialog: null,
      cleared: false,
      settings: recallSettings(),
    });
    this.engine = new TimerEngine({
      holdMs: () => this.settings.holdMs,
      inspection: () => this.inspects,
      isTimedByDevice: () => MODES[this.mode].timer !== null,
      isOff: () => this.isTeaching,
      onFinish: (result) => this.record(result),
    });
    this.devices = new Devices(this.engine, {
      onScrambled: () => this.inspects && this.engine.startInspection(performance.now()),
      onReset: () => {
        this.isTimerReset = true;
        this.state.set({ cleared: true });
      },
      resetInspects: () => this.inspects,
      onNotice: (text) => this.state.set({ notice: { text } }),
    });
    this.keys = new KeyInput({
      engine: this.engine,
      fourKeys: () => this.settings.fourKeys,
      onTest: (keyTest) => this.state.set({ keyTest }),
      onFourHeld: (fourKeys) => this.change({ fourKeys }),
      canStart: () => this.canStart,
      onShortcut: (event) => this.shortcut(event),
    });
    watchInspection(this.engine, () => this.settings.calls, () => this.state.get().popOut ?? window);
    this.nextScramble();
    setTimeout(() => this.scrambler.prepareAll(), 1000);
  }

  get settings() {
    return this.state.get().settings;
  }

  /** How the event on screen is timed, which is the chosen way wherever that is possible. */
  get mode(): Mode {
    return modeFor(this.settings.mode, this.state.get().event);
  }

  /** The coach is open, so turns and presses are not a solve. */
  private get isTeaching() {
    const { view, popOut } = this.state.get();
    return view === 'coach' && !popOut?.document.hasFocus();
  }

  private get inspects() {
    return inspects(this.settings, this.mode, this.state.get().event);
  }

  /** Whether Space or a touch on the time should do anything. */
  private get canStart() {
    const { view, dialog, popOut } = this.state.get();
    const visible = view === 'timer' || popOut?.document.hasFocus() === true;
    return visible && !dialog && takesPresses(this.mode);
  }

  /** Has the devices do what the mode and the event ask for. */
  private followMode() {
    this.devices.follow(this.settings.mode, this.mode, this.state.get().event === '333bf');
    this.showOnCube();
  }

  /** The cube only looks for a scramble that is to be done on it. */
  private showOnCube() {
    this.devices.tracker.setScramble(MODES[this.mode].cube ? this.state.get().scramble : null);
  }

  /** The solves on screen and their statistics, worked out once per change. */
  get session(): SessionView {
    const { solves: from, sessionId: id } = this.state.get();
    if (this.view?.from !== from || this.view.id !== id) {
      const solves = from.filter((solve) => solve.session === id).reverse();
      this.view = { from, id, result: { solves, summary: summarize(solves) } };
    }
    return this.view.result;
  }

  async start() {
    this.followMode();
    addEventListener('hashchange', () => this.show(viewInAddress()));
    this.devices.watchOnly(this.state.get().view === 'coach');
    try {
      const { solves, sessions } = await this.store.all();
      // A solve may already have finished while the saved ones were loading.
      const ids = new Set(solves.map((solve) => solve.id));
      const early = this.state.get().solves.filter((solve) => !ids.has(solve.id));
      this.state.set({ solves: newestFirst([...early, ...solves]), sessions, loaded: true });
      const { event, sessionId } = this.state.get();
      if (!this.sessionsOf(event).some((session) => session.id === sessionId)) this.openSession(event);
    } catch (error) {
      console.error(error);
      this.state.set({
        loaded: true,
        problem: 'This browser is blocking storage, so solves will be lost when the page closes.',
      });
    }
  }

  /** Something could not be loaded. If that is because the site was updated, only opening it again helps. */
  async checkVersion() {
    if (await isReplaced()) this.state.set({ notice: { text: 'The timer was updated since you opened it.', isUpdate: true } });
  }

  // Settings and navigation

  change(change: Partial<Settings>) {
    const before = this.settings;
    const settings = { ...before, ...change };
    remember('settings', settings);
    this.state.set({ settings });
    if (settings.mode !== before.mode) {
      this.engine.cancel();
      this.followMode();
      this.state.set({ notice: null });
    }
    if (change.multiCount && this.state.get().event === '333mbf') this.newTrail();
    if (settings.calls !== before.calls) call(settings.calls, 8);
  }

  /** The user says their cube is solved, so there is nothing to inspect. */
  cubeIsSolved() {
    if (this.engine.getSnapshot().phase !== 'running') this.engine.cancel();
    this.devices.markCubeSolved();
  }

  /** Inspection goes on without a sound, or with the sound it had before. */
  toggleCalls() {
    const { calls } = this.settings;
    if (calls !== 'off') remember('calls', calls);
    this.change({ calls: calls !== 'off' ? 'off' : recall('calls') === 'beep' ? 'beep' : 'voice' });
  }

  go(view: View) {
    this.engine.cancel();
    location.hash = view === 'timer' ? '' : view;
    this.show(view);
  }

  private show(view: View) {
    if (view === 'coach') this.engine.cancel();
    this.state.set({ view });
    this.followView();
    this.devices.watchOnly(view === 'coach');
  }

  /** The coach shows a 3x3 to somebody who comes from an event it cannot teach, and gives that one back afterwards. */
  private followView() {
    const { view, event } = this.state.get();
    if (view === 'coach' && !isCoachEvent(event)) {
      this.setEvent('333');
      this.leftEvent = event;
    } else if (view !== 'coach' && this.leftEvent) this.setEvent(this.leftEvent);
  }

  open(dialog: Dialog | null) {
    this.engine.cancel();
    this.state.set({ dialog });
  }

  setPopOut(popOut: Window | null) {
    this.state.set({ popOut });
  }

  // Events and sessions

  setEvent(event: EventId) {
    this.leftEvent = null;
    if (event === this.state.get().event) return;
    remember('event', event);
    this.engine.cancel();
    this.state.set({ event, notice: null, cleared: false });
    this.followMode();
    const saved = this.openSessions[event];
    const exists = this.sessionsOf(event).some((session) => session.id === saved);
    this.openSession(exists ? saved! : event);
    this.newTrail();
  }

  sessionsOf(event: EventId): Session[] {
    const stored = this.state.get().sessions.filter((session) => session.event === event);
    const all = stored.some((session) => session.id === event) ? stored : [firstSession(event), ...stored];
    return all.sort((a, b) => a.createdAt - b.createdAt);
  }

  get currentSession(): Session {
    const { event, sessionId } = this.state.get();
    return this.sessionsOf(event).find((session) => session.id === sessionId) ?? firstSession(event);
  }

  openSession(id: string) {
    const { event } = this.state.get();
    this.openSessions[event] = id;
    remember('open-sessions', this.openSessions);
    this.state.set({ sessionId: id, cleared: false });
  }

  async addSession(name: string) {
    const { event } = this.state.get();
    const session = { id: crypto.randomUUID(), name, event, createdAt: Date.now() };
    await this.attempt(async () => {
      await this.store.putSession(session);
      this.state.set({ sessions: [...this.state.get().sessions, session] });
      this.openSession(session.id);
    });
  }

  async renameSession(session: Session, name: string) {
    const renamed = { ...session, name };
    await this.attempt(async () => {
      await this.store.putSession(renamed);
      const others = this.state.get().sessions.filter((s) => s.id !== session.id);
      this.state.set({ sessions: [...others, renamed] });
    });
  }

  /**
   * Deletes a session's solves, and the session too unless it is kept. An event's first session is always
   * kept, so there is always one.
   */
  async clearSession(session: Session, keep: boolean) {
    const solves = this.state.get().solves.filter((solve) => solve.session === session.id);
    const kept = keep || session.id === session.event;
    await this.attempt(async () => {
      await this.store.remove(...solves.map((solve) => solve.id));
      if (!kept) await this.store.removeSession(session.id);
      const { sessions, solves: all, sessionId, event } = this.state.get();
      this.state.set({
        sessions: kept ? sessions : sessions.filter((s) => s.id !== session.id),
        solves: all.filter((solve) => solve.session !== session.id),
        cleared: true,
        notice: {
          text: kept ? `Cleared ${count(solves.length, 'solve')} from ${session.name}` : `Deleted ${session.name}`,
          undo: async () => {
            if (!kept) await this.store.putSession(session);
            await this.store.put(...solves);
            const now = this.state.get();
            this.state.set({
              sessions: kept ? now.sessions : [...now.sessions, session],
              solves: newestFirst([...solves, ...now.solves]),
            });
            if (now.event === session.event) this.openSession(session.id);
          },
        },
      });
      if (!kept && sessionId === session.id) this.openSession(event);
    });
  }

  // Scrambles

  private newTrail() {
    this.trail = [];
    this.trailAt = -1;
    this.nextScramble();
  }

  /** Goes forward again after looking back, or makes a new scramble. */
  nextScramble() {
    if (this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
    this.advance();
  }

  private advance() {
    if (this.trailAt < this.trail.length - 1) {
      this.showScramble(this.trailAt + 1);
      return;
    }
    const scramble = this.scrambler.next(this.state.get().event, this.settings.multiCount);
    if (scramble === null) {
      this.state.set({ scramble, scrambleFailed: false, hasPrevious: this.trail.length > 0 });
      this.showOnCube();
      return;
    }
    this.trail = [...this.trail, scramble].slice(-100);
    this.showScramble(this.trail.length - 1);
  }

  /** Somebody's own scramble comes after the one on screen. What came next stays after it. */
  takeScramble(scramble: string) {
    if (this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
    this.insert(scramble);
  }

  private insert(scramble: string) {
    const before = this.trail.slice(0, this.trailAt + 1);
    const all = [...before, scramble, ...this.trail.slice(this.trailAt + 1)];
    this.trail = all.slice(-100);
    this.showScramble(before.length - (all.length - this.trail.length));
  }

  /** Opens the coach, on an earlier scramble if one is given. That scramble can then be solved again too. */
  coach(solve?: Solve) {
    if (solve) {
      this.setEvent(solve.event);
      if (solve.scramble !== this.state.get().scramble) this.insert(solve.scramble);
      this.state.set({ dialog: null, goingOver: solve.id });
    }
    this.go('coach');
  }

  /** The solution to the scramble on screen was shown, so a solve of it is not like the others. */
  sawSolution() {
    const { scramble } = this.state.get();
    if (scramble) this.coached.add(scramble);
  }

  previousScramble() {
    if (!this.state.get().hasPrevious) return;
    if (this.engine.getSnapshot().phase === 'inspecting') this.engine.cancel();
    this.showScramble(this.state.get().scramble === null ? this.trailAt : this.trailAt - 1);
  }

  private showScramble(index: number) {
    this.trailAt = index;
    const scramble = this.trail[index];
    this.state.set({ scramble, scrambleFailed: false, hasPrevious: index > 0 });
    this.showOnCube();
  }

  // Solves

  private record({ ms, source, penalty, inspection, turns }: Finished) {
    const { event } = this.state.get();
    const attempted = this.settings.multiCount;
    const { id } = this.add({
      ms,
      penalty: this.settings.inspectionPenalty ? penalty : 0,
      source,
      where: this.whereIsTheUser(),
      ...(inspection !== undefined && { inspection: Math.round(inspection) }),
      ...(turns !== undefined && { turns }),
      // Everything counts as solved until the user says otherwise in the bar below the time.
      ...(event === '333mbf' ? { multi: { solved: attempted, attempted } } : {}),
    });
    if (!MODES[this.mode].timer) return;
    // The time counts at once. What the cube has to say can come a moment later.
    const saved = () => this.state.get().solves.find((solve) => solve.id === id);
    let added: { penalty: Penalty; before: Penalty } | null = null;
    this.devices.finishRecording(ms, {
      onTurnedTooSoon: () => {
        const solve = saved();
        if (!solve || solve.penalty === 'dnf') return;
        const { penalty } = solve;
        this.edit(solve, { penalty: 'dnf' });
        this.state.set({
          notice: {
            text: 'You turned the cube before you started the timer, so this solve is a DNF',
            undo: async () => {
              const now = saved();
              if (now) this.edit(now, { penalty });
            },
          },
        });
      },
      onSolved: (recording) => {
        const solve = saved();
        if (!solve) return;
        if (!added) return void (recording && this.edit(solve, recording));
        // It was solved after all. A penalty the user chose since then stays.
        const penalty = solve.penalty === added.penalty ? added.before : solve.penalty;
        this.edit(solve, { turns: undefined, pickup: undefined, ...recording, end: undefined, penalty });
      },
      onUnsolved: (isOneTurnShort, recording) => {
        const solve = saved();
        if (!solve) return;
        added = { penalty: isOneTurnShort && solve.penalty !== 'dnf' ? 2000 : 'dnf', before: solve.penalty };
        this.edit(solve, { ...recording, penalty: added.penalty });
      },
    });
  }

  /** Saves a result typed by hand. Returns false when it cannot be read. */
  addTyped(text: string): boolean {
    const result = parseResult(this.state.get().event, text);
    if (result) this.add({ ...result, source: 'typed' });
    return result !== null;
  }

  private add(result: TypedResult & Pick<Solve, 'source' | 'where' | 'inspection' | 'turns'>): Solve {
    const { event, sessionId, scramble, solves } = this.state.get();
    const wasCoached = scramble !== null && this.coached.has(scramble);
    const solve: Solve = {
      id: crypto.randomUUID(),
      session: sessionId,
      event,
      scramble: scramble ?? '',
      at: Date.now(),
      ...(wasCoached && { comment: 'With coach' }),
      ...result,
    };
    this.isTimerReset = false;
    this.state.set({ solves: newestFirst([solve, ...solves]), notice: null, cleared: false });
    void this.save(solve);
    this.nextScramble();
    return solve;
  }

  /** Changes a saved solve, such as its penalty or note. */
  edit(solve: Solve, change: Partial<Omit<Solve, 'id'>>) {
    const changed = { ...solve, ...change };
    const { solves } = this.state.get();
    this.state.set({ solves: solves.map((s) => (s.id === solve.id ? changed : s)) });
    void this.save(changed);
  }

  async remove(solve: Solve) {
    await this.attempt(async () => {
      await this.store.remove(solve.id);
      const { solves, sessionId, cleared } = this.state.get();
      const { timer } = MODES[this.mode];
      // The solve before it would look like the time on the timer, which it is not.
      const isOnTimer = timer !== null && this.devices.state.get()[timer].state === 'on'
        && solves.find(({ session }) => session === sessionId)?.id === solve.id;
      this.state.set({
        solves: solves.filter((s) => s.id !== solve.id),
        cleared: cleared || isOnTimer,
        notice: {
          text: `Deleted ${formatSolve(solve)}`,
          undo: async () => {
            await this.store.put(solve);
            const now = this.state.get();
            this.state.set({
              solves: newestFirst([solve, ...now.solves]),
              cleared: isOnTimer ? cleared || this.isTimerReset : now.cleared,
            });
          },
        },
      });
    });
  }

  async undo() {
    const { notice } = this.state.get();
    if (!notice?.undo) return;
    this.state.set({ notice: null });
    await this.attempt(notice.undo);
  }

  // Files

  async importFile(file: File) {
    await this.attempt(async () => {
      const contents: ImportedFile = readFile(await file.text());
      if (contents.from === 'backup') await this.restore(contents);
      else if (contents.sessions.length === 0) throw new Error('There are no solves in this file.');
      else this.open({ type: 'import', sessions: contents.sessions });
    });
  }

  /** Brings in csTimer sessions, each to the event the user chose for it. */
  async importSessions(chosen: { from: ImportedSession; event: EventId }[]) {
    await this.attempt(async () => {
      const { sessions, sessionId, event: current } = this.state.get();
      const isNew = (session: Session) => !sessions.some((s) => s.id === session.id);
      const plan = chosen.map(({ from, event }) => {
        // A CSV file has no session name, so its solves join the session that is open for that event.
        const session: Session =
          from.name === null
            ? (this.sessionsOf(event).find((s) => s.id === (event === current ? sessionId : this.openSessions[event])) ??
              firstSession(event))
            : { id: `cstimer:${event}:${from.name}`, name: from.name, event, createdAt: Date.now() };
        return { session, solves: from.solves.map((solve): Solve => ({ ...solve, event, session: session.id })) };
      });
      const newSessions = plan.map(({ session }) => session).filter((s) => isNew(s) && s.id !== s.event);
      const solves = plan.flatMap((part) => part.solves);
      const target = plan.reduce((a, b) => (b.solves.length > a.solves.length ? b : a)).session;
      await this.bringIn(solves, newSessions, target);
    });
  }

  private async restore({ solves, sessions, settings }: Extract<ImportedFile, { from: 'backup' }>) {
    const known = new Set(this.state.get().sessions.map((session) => session.id));
    await this.bringIn(solves, sessions.filter((session) => !known.has(session.id)));
    // How solves are timed here depends on what is connected here.
    if (settings) this.change({ ...readSettings(settings), calls: this.settings.calls, mode: this.settings.mode });
  }

  private async bringIn(solves: Solve[], newSessions: Session[], open?: Session) {
    await this.store.putSession(...newSessions);
    const added = await this.store.addNew(solves);
    void navigator.storage?.persist?.().catch(() => {});
    const ids = new Set(added.map((solve) => solve.id));
    const sessionIds = new Set(newSessions.map((session) => session.id));
    const state = this.state.get();
    this.state.set({
      dialog: null,
      sessions: [...state.sessions, ...newSessions],
      solves: newestFirst([...added, ...state.solves]),
    });
    if (open) {
      this.setEvent(open.event);
      this.openSession(open.id);
    }
    this.state.set({
      notice:
        added.length === 0
          ? { text: `Nothing new: ${count(solves.length, 'solve')} already here` }
          : {
              text: `Imported ${count(added.length, 'solve')}`,
              undo: async () => {
                await this.store.remove(...ids);
                await this.store.removeSession(...sessionIds);
                const now = this.state.get();
                this.state.set({
                  solves: now.solves.filter((s) => !ids.has(s.id)),
                  sessions: now.sessions.filter((s) => !sessionIds.has(s.id)),
                });
                if (sessionIds.has(now.sessionId)) this.openSession(now.event);
              },
            },
    });
  }

  saveBackup() {
    const { solves, sessions, settings } = this.state.get();
    download(`cube-timer-backup-${today()}.json`, writeBackup(solves, sessions, settings), 'application/json');
  }

  saveCsv() {
    const { event } = this.state.get();
    const name = `${shortName(event)}-${this.currentSession.name}-${today()}`.replace(/[^\w-]+/g, '-');
    download(`${name}.csv`, writeCsv(this.session.solves), 'text/csv');
  }

  dismissNotice() {
    this.state.set({ notice: null });
  }

  dismissProblem() {
    this.state.set({ problem: null });
  }

  private shortcut(event: KeyboardEvent): boolean {
    const { view, popOut, notice } = this.state.get();
    const undo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z';
    if (undo && notice?.undo) {
      void this.undo();
      return true;
    }
    if (event.ctrlKey || event.altKey || event.metaKey) return false;
    if (event.key === '?') {
      this.open({ type: 'shortcuts' });
      return true;
    }
    if (event.key.toLowerCase() === 'c' && (view === 'timer' || view === 'coach')) {
      this.go(view === 'coach' ? 'timer' : 'coach');
      return true;
    }
    const isInPopOut = popOut?.document.hasFocus() === true;
    if (view !== 'timer' && view !== 'coach' && !isInPopOut) return false;
    const last = this.session.solves.at(-1);
    const toggle = (penalty: Penalty) => {
      if (last) this.edit(last, { penalty: last.penalty === penalty ? 0 : penalty });
    };
    const always: Record<string, () => void> = {
      n: () => this.nextScramble(),
      p: () => this.previousScramble(),
      e: () => this.open({ type: 'event' }),
    };
    const actions: Record<string, () => void> = view === 'coach' && !isInPopOut ? always : {
      ...always,
      s: () => this.open({ type: 'session' }),
      2: () => toggle(2000),
      d: () => toggle('dnf'),
      delete: () => last && void this.remove(last),
      backspace: () => last && void this.remove(last),
    };
    const action = Object.hasOwn(actions, event.key.toLowerCase()) ? actions[event.key.toLowerCase()] : null;
    action?.();
    return action !== null;
  }

  private save(solve: Solve) {
    return this.attempt(() => this.store.put(solve), 'The last change could not be saved on this device.');
  }

  private async attempt(action: () => Promise<void>, message?: string) {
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
