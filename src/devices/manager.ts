import { connectSmartCube, listenToWire, type SmartCubeConnection, type SmartCubeEvent } from 'smartcube-web-bluetooth';
import { count } from '../core/count';
import type { TimerEngine } from '../core/engine';
import { LiveState } from '../core/liveState';
import { MODES, type Mode, type TimerKind } from '../core/modes';
import { forget, recall, remember } from '../core/settings';
import { leadTo } from '../core/solver';
import { connectBluetoothTimer } from './bluetoothTimer';
import { combine, invert } from './cubeState';
import { CubeTracker, type CubeChange, type CubeStatus, type Outcome } from './cubeTracker';
import { addToLog, type LogEntry } from './deviceLog';
import { connectGanTimer } from './ganTimer';
import type { AskAddress } from './qiyiTimer';
import { TimerSession, type TimerEvent } from './timerSession';

export type DeviceKind = 'smart-cube' | TimerKind;

export interface DeviceStatus {
  /** reconnecting: it was on, the connection was lost, and it is being opened again. */
  state: 'off' | 'connecting' | 'on' | 'reconnecting';
  name?: string;
  battery?: number;
  /** The last thing a timer reported, shown so a connection can be checked before trusting it. */
  last?: string;
  progress?: string;
  error?: string;
}

export interface DevicesState extends Record<DeviceKind, DeviceStatus> {
  cube: CubeStatus;
  /** The name of the smart cube used last. */
  lastCube: string | null;
  /** Set while a device needs an address typed in. */
  askingAddress: { deviceName: string; guess: string; answer: (address: string | null) => void } | null;
}

/** Hears of a solve on the smart cube that nobody times or saves. */
export interface Practice {
  onStart: () => void;
  /** `turns` is missing if any turn of it was. */
  onSolved: (ms: number, turns?: string) => void;
}

/** How long to keep trying to get a cube back. It may have to be woken with a turn first. */
const RECONNECT_FOR_MS = 60_000;
const RETRY_AFTER_MS = 500;
/** How long to look for the cube used last after the page was opened. */
const SEARCH_FOR_MS = 120_000;
/** How long the cube must be still before it is asked where it is. Sooner in a solve, which may be over. */
const STILL_MS = 700;
const STILL_IN_SOLVE_MS = 250;
/** The question or its answer can get lost, so it is asked again. */
const ANSWER_WITHIN_MS = 350;
const ASK_TIMES = 3;
/** How long to wait before taking it that the cube missed two turns. For one turn it is sure at once. */
const STILL_FOR_TWO_MS = 2000;
/** How long the clock keeps running for a cube that is out of reach. */
const SOLVE_WAITS_MS = 15_000;

const ADDRESS = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i;
export const isAddress = (text: string) => ADDRESS.test(text.trim());

function explain(error: unknown): string | undefined {
  // Closing the browser's device picker is a choice, not a fault, and so is stopping it half-way.
  if (error instanceof DOMException && ['NotFoundError', 'AbortError'].includes(error.name)) return undefined;
  if (error instanceof DOMException && error.name === 'NetworkError') {
    return 'Could not reach the device. Turn it on, bring it closer, and close any other app connected to it.';
  }
  return error instanceof Error ? error.message : String(error);
}

/** A cube that has been still for this long is not being turned somewhere on purpose. */
const WAY_AFTER_MS = 500;

const SMART_CUBE = 'smart-cube' satisfies DeviceKind;
const KINDS: readonly DeviceKind[] = ['smart-cube', 'gan-timer', 'qiyi-timer'];
const LAST_CUBE = 'last-cube';
const addressKey = (name: string) => `cube-address:${name}`;

function rememberedCube(): string | null {
  const name = recall(LAST_CUBE);
  return typeof name === 'string' ? name : null;
}

export class Devices {
  readonly state = new LiveState<DevicesState>({
    'smart-cube': { state: 'off' },
    'gan-timer': { state: 'off' },
    'qiyi-timer': { state: 'off' },
    cube: { stage: 'free', solved: true, done: 0, half: false, undo: [], way: null, isOneTurnShort: false, isTurnedTooSoon: false },
    lastCube: rememberedCube(),
    askingAddress: null,
  });

  /** What devices reported lately, newest first, to help find out why one misbehaves. */
  readonly log = new LiveState<{ entries: LogEntry[] }>({ entries: [] });

  readonly tracker: CubeTracker;
  private closers: Partial<Record<DeviceKind, () => Promise<void>>> = {};

  private readonly cubeWatchers = new Set<(change: CubeChange) => void>();
  private cubeKey = '';
  /** When the cube last sent anything, motion included. */
  private cubeHeardAt = 0;
  private stateCheck: ReturnType<typeof setTimeout> | undefined;
  /** The cube has said where it is since it was last asked. */
  private hasAnswered = false;
  /** Null for a cube that cannot be asked. */
  private askPosition: (() => void) | null = null;
  /** Ends everything still under way for the cube once the user disconnects it. */
  private cubeWork = new AbortController();
  /** The same for a timer that is still being connected. */
  private timerWork = new AbortController();
  /** Ends the search for the cube used last. */
  private search: AbortController | null = null;
  private mode: Mode | null = null;
  private leads = true;
  private practice: Practice | null = null;
  /** The coach is open, so no solve begins unless it is for practice. */
  private isWatching = false;
  /** Who has the clock when nobody is practising. */
  private clock: { who: 'cube' | 'timer'; isBlind: boolean } = { who: 'cube', isBlind: false };
  private wayTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly engine: TimerEngine,
    private readonly options: {
      onScrambled: () => void;
      onReset: () => void;
      resetInspects: () => boolean;
      /** Something the user should hear about wherever they are. */
      onNotice: (text: string) => void;
    },
  ) {
    listenToWire((line) => this.note('smart-cube', line));
    this.tracker = new CubeTracker({
      onStart: (time) => (this.practice ? this.practice.onStart() : engine.start(time, 'smart-cube')),
      onSolved: (ms, turns) => (this.practice ? this.practice.onSolved(ms, turns) : engine.deviceFinish(ms, 'smart-cube', turns)),
      onSolvedUnseen: () => {
        if (this.practice) return this.practice.onSolved(0);
        engine.cancel('smart-cube');
        options.onNotice('The cube was solved while its connection was down, so that solve has no time.');
      },
      onStartedUnseen: () => {
        if (this.practice) return;
        if (engine.getSnapshot().phase === 'inspecting') engine.cancel();
        options.onNotice('The connection to the cube dropped just as this solve began, so it is not timed.');
      },
      onScrambled: options.onScrambled,
      onStatus: (cube) => {
        // Most turns of a solve change nothing here, and then nothing has to be drawn again.
        if (JSON.stringify(cube) !== JSON.stringify(this.state.get().cube)) this.state.set({ cube });
        this.findWaySoon();
      },
      onCube: (change) => {
        // Also for a turn that only its position told of: then more may have got lost after it.
        if (change.type === 'turn') this.checkPositionSoon();
        this.cubeWatchers.forEach((watcher) => watcher(change));
      },
      onClaim: (claim) => {
        if (!this.cubeKey) return;
        if (claim) remember(this.cubeKey, claim);
        else forget(this.cubeKey);
      },
      onRepaired: (turns) => {
        this.note('smart-cube', `missed ${count(turns, 'turn')} of the solve itself`);
        options.onNotice(`Your cube missed ${count(turns, 'turn')} in that solve. The app put ${turns === 1 ? 'it' : 'them'} back in.`);
      },
    });
    let inspectedFrom: number | null = null;
    engine.subscribe(() => {
      const { phase, owner, startedAt, inspectionAt } = engine.getSnapshot();
      if (this.practice) return;
      if (inspectionAt !== null && inspectionAt !== inspectedFrom) this.tracker.startOver();
      inspectedFrom = inspectionAt;
      if (phase === 'running' && owner !== SMART_CUBE && this.state.get()[SMART_CUBE].state === 'on') this.tracker.begin(startedAt!);
      // When a solve is cancelled, the cube should stop thinking it is being timed.
      else if (phase === 'idle' && this.tracker.isOpen && !this.tracker.isStopped) this.tracker.reset();
    });
  }

  /**
   * Follows the way of timing the user chose: lets go of every device it does not use, and looks for its cube.
   * `used` is what the event on screen can do with it.
   */
  follow(chosen: Mode, used: Mode, isBlind: boolean) {
    this.clock = { who: MODES[used].cube && MODES[used].timer ? 'timer' : 'cube', isBlind };
    this.setClock();
    if (chosen === this.mode) return;
    const hadCube = this.mode !== null && MODES[this.mode].cube;
    this.mode = chosen;
    const { timer, cube } = MODES[chosen];
    for (const kind of KINDS) {
      if (kind === timer || (kind === SMART_CUBE && cube)) continue;
      void this.disconnect(kind);
      if (this.state.get()[kind].error) this.set(kind, { state: 'off' });
    }
    if (cube && !hadCube) void this.findLastCube();
  }

  /** A timer finished a solve in `ms`. Says what the cube makes of it, once its last turns are in. */
  finishRecording(ms: number, outcome: Outcome) {
    this.tracker.stop(ms, performance.now(), outcome);
    if (this.tracker.isOpen) this.checkPositionSoon();
  }

  /** For the on-screen cube. */
  watchCube(watcher: (change: CubeChange) => void) {
    this.cubeWatchers.add(watcher);
    return () => void this.cubeWatchers.delete(watcher);
  }

  /** Follows the cube without a solve ever starting, for as long as the coach is open. */
  watchOnly(on: boolean) {
    this.isWatching = on;
    this.setClock();
  }

  /** From now on solves on the cube are for `practice`, and not for the timer. Null ends that. */
  practise(practice: Practice | null) {
    this.practice = practice;
    this.setClock();
    this.findWaySoon();
  }

  private setClock() {
    const { who, isBlind } = this.clock;
    this.tracker.timeBy(this.practice ? 'cube' : who, isBlind && !this.practice);
    this.tracker.watchOnly(this.isWatching && !this.practice);
  }

  /** Whether somebody wants to scramble the cube, rather than solve it with the coach. */
  leadToScramble(on: boolean) {
    this.leads = on;
    this.findWaySoon();
  }

  /** A cube that is neither solved nor on the way through the scramble gets a way there from where it is. */
  private findWaySoon() {
    clearTimeout(this.wayTimer);
    if (!this.leads || !this.tracker.astrayFrom) return;
    this.wayTimer = setTimeout(async () => {
      const now = this.tracker.astrayFrom;
      if (!now) return;
      const { facelets } = this.tracker;
      try {
        const moves = await leadTo(combine(invert(now.from), now.to).toFaceCube());
        if (this.leads && this.tracker.facelets === facelets) this.tracker.takeWay(moves);
      } catch (error) {
        console.error(error); // it can still be solved first
      }
    }, WAY_AFTER_MS);
  }

  /** The user says the cube in their hands is solved. Remembered, so it only has to be said once. */
  markCubeSolved() {
    this.tracker.markSolved();
    // Its last turns may not have come through, and then it is their position that belongs to a solved cube.
    this.askPosition?.();
  }

  /** `showAll` offers every device nearby, for a timer the browser does not recognise. */
  async connect(kind: DeviceKind, showAll = false) {
    if (this.state.get()[kind].state !== 'off') return;
    if (kind === SMART_CUBE) return this.openCube();
    const { signal } = (this.timerWork = new AbortController());
    this.set(kind, { state: 'connecting' });
    try {
      await this.connectTimer(kind, showAll, signal);
    } catch (error) {
      if (!signal.aborted) this.set(kind, { state: 'off', error: explain(error) });
    } finally {
      if (!signal.aborted) this.state.set({ askingAddress: null });
    }
  }

  /** Without a device, the user chooses one. A `known` one is opened quietly: the user did not ask for it now. */
  private async openCube(known?: BluetoothDevice) {
    const kind = 'smart-cube';
    this.search?.abort();
    const { signal } = (this.cubeWork = new AbortController());
    this.set(kind, { state: 'connecting' });
    try {
      await this.connectCube(signal, known);
    } catch (error) {
      if (signal.aborted) return;
      delete this.closers[kind];
      this.set(kind, { state: 'off', error: known ? undefined : explain(error) });
    } finally {
      if (!signal.aborted) this.state.set({ askingAddress: null });
    }
  }

  /**
   * Opens the cube used last as soon as it is awake, for instance after the page was reloaded. Only some
   * browsers still know a device then. With the others the user has to press Connect.
   */
  private async findLastCube() {
    const { lastCube } = this.state.get();
    const bluetooth = (globalThis.navigator as Navigator | undefined)?.bluetooth;
    if (!lastCube || !bluetooth?.getDevices || this.state.get()[SMART_CUBE].state !== 'off') return;
    const { signal } = (this.search = new AbortController());
    const known = await bluetooth.getDevices().catch(() => []);
    const device = known.find(({ name }) => name?.trim() === lastCube);
    if (!device || signal.aborted) return;
    const timer = setTimeout(() => this.search?.abort(), SEARCH_FOR_MS);
    const isAwake = await new Promise<boolean>((resolve) => {
      signal.addEventListener('abort', () => resolve(false), { once: true });
      if (!device.watchAdvertisements) return resolve(true);
      (device as EventTarget).addEventListener('advertisementreceived', () => resolve(true), { once: true, signal });
      device.watchAdvertisements({ signal }).catch(() => resolve(false));
    });
    clearTimeout(timer);
    if (isAwake && !signal.aborted && this.state.get()[SMART_CUBE].state === 'off') await this.openCube(device);
  }

  async disconnect(kind: DeviceKind) {
    if (kind === SMART_CUBE) this.search?.abort();
    if (this.state.get()[kind].state === 'off') return;
    (kind === SMART_CUBE ? this.cubeWork : this.timerWork).abort();
    this.state.get().askingAddress?.answer(null);
    const close = this.closers[kind];
    this.lost(kind);
    await close?.().catch(() => {});
  }

  /** `known` is a cube to open without asking the user to choose, `again` after its connection was lost. */
  private async connectCube(signal: AbortSignal, known?: BluetoothDevice, again = false) {
    const kind = 'smart-cube';
    let device = known;
    let addressFrom: string | null = null;
    const connection: SmartCubeConnection = await connectSmartCube({
      signal,
      device: known,
      onDevice: (chosen) => {
        device = chosen;
        this.closers[kind] = async () => chosen.gatt?.disconnect();
      },
      // Asked twice: first for an address we already know, then as a last resort. The driver remembers
      // addresses by itself, but some browsers give a device another identity after a reload. Its name stays.
      macAddressProvider: async ({ name = '' }, isLastResort) => {
        if (!isLastResort || again) return null;
        const address = recall(addressKey(name.trim()));
        if (typeof address !== 'string') return known ? null : this.askAddress(name.trim(), null);
        addressFrom = addressKey(name.trim());
        return address;
      },
      onStatus: (progress) => {
        if (!again && !signal.aborted) this.set(kind, { state: 'connecting', progress });
      },
    }).catch((error) => {
      if (addressFrom && !signal.aborted) forget(addressFrom); // it may have been the wrong one
      throw error;
    });
    if (signal.aborted) return connection.disconnect();
    const name = connection.deviceName.trim() || connection.protocol.name;
    this.note(kind, `connected to ${name} (${connection.protocol.id})`);
    if (again) this.tracker.resume();
    else {
      const id = connection.deviceMAC || connection.deviceName.trim();
      this.cubeKey = `cube-solved-as:${id}`;
      // What was remembered under this name could be wrong: some GAN cubes were misread at the time.
      forget(`cube-solved:${id}`);
      const solvedAs = recall(this.cubeKey);
      this.tracker.connect(typeof solvedAs === 'string' ? solvedAs : null);
      if (connection.deviceMAC) remember(addressKey(name), connection.deviceMAC);
      remember(LAST_CUBE, name);
      this.state.set({ lastCube: name });
    }
    this.set(kind, { state: 'on', name });
    this.closers[kind] = () => connection.disconnect();
    this.askPosition = connection.capabilities.facelets
      ? () => void connection.sendCommand({ type: 'REQUEST_FACELETS' }).catch(() => {})
      : null;
    this.cubeHeardAt = performance.now();
    // Listening comes last: what the cube has said so far is handed over at once.
    connection.events$.subscribe({
      next: (event) => {
        if (event.type !== 'DISCONNECT') this.cubeHeardAt = performance.now();
        if (!signal.aborted) this.onCubeEvent(event);
      },
      // The events end when the connection does.
      complete: () => {
        if (this.state.get()[kind].state === 'on') void this.reconnectCube(signal, device!, name);
      },
    });
  }

  private onCubeEvent(event: SmartCubeEvent) {
    const kind = 'smart-cube';
    if (event.type === 'BATTERY') {
      this.note(kind, `battery ${event.batteryLevel}%`);
      this.update(kind, { battery: event.batteryLevel });
    } else if (event.type === 'HARDWARE') {
      const { hardwareName, hardwareVersion, softwareVersion } = event;
      this.note(kind, `model ${[hardwareName, hardwareVersion, softwareVersion].filter(Boolean).join(', ')}`);
    } else if (event.type === 'MOVE') {
      this.note(kind, event.move);
      this.tracker.handle(event);
    } else {
      if (event.type === 'FACELETS') this.hasAnswered = true;
      this.tracker.handle(event);
    }
  }

  /** Opens the connection to a cube again after losing it. A solve carries on if that is quick. */
  private async reconnectCube(signal: AbortSignal, device: BluetoothDevice, name: string) {
    const kind = 'smart-cube';
    clearTimeout(this.stateCheck);
    this.closers[kind] = async () => device.gatt?.disconnect();
    // Silence before it points to the radio. None means that the cube or the computer ended it.
    const silence = (performance.now() - this.cubeHeardAt) / 1000;
    this.note(kind, `connection lost, ${silence.toFixed(1)} s after its last message`);
    this.set(kind, { state: 'reconnecting', name });
    const abandonSolve = setTimeout(() => this.engine.cancel(kind), SOLVE_WAITS_MS);
    try {
      const giveUpAt = performance.now() + RECONNECT_FOR_MS;
      while (performance.now() < giveUpAt) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_AFTER_MS));
        if (signal.aborted) return;
        try {
          return await this.connectCube(signal, device, true);
        } catch (error) {
          if (signal.aborted) return;
          this.note(kind, `could not reconnect: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } finally {
      clearTimeout(abandonSolve);
    }
    this.lost(kind);
    this.set(kind, { state: 'off', error: 'Lost the connection to the cube. Turn a face to wake it, then connect again.' });
  }

  /**
   * Once the turning pauses, asks the cube where it is until it answers, so a turn lost on the way does not
   * matter. If a solve is not over then, turns the cube missed itself are looked for.
   */
  private checkPositionSoon() {
    const isSolving = () => this.tracker.isOpen;
    const after = (ms: number, step: () => void) => {
      clearTimeout(this.stateCheck);
      this.stateCheck = setTimeout(step, ms);
    };
    const check = (asked: number) => {
      // Some drivers follow each turn with a position they worked out themselves, so only an answer counts.
      if (this.askPosition && asked < ASK_TIMES && (asked === 0 || !this.hasAnswered)) {
        this.hasAnswered = false;
        this.askPosition();
        after(ANSWER_WITHIN_MS, () => check(asked + 1));
      } else if (isSolving()) {
        this.tracker.repair(1);
        if (!this.tracker.isStopped) return void (isSolving() && after(STILL_FOR_TWO_MS, () => this.tracker.repair(2)));
        // A timer stopped the solve, so there is nothing left to wait for.
        this.tracker.repair(2);
        // A cube that does not answer may be solved for all we know.
        if (this.askPosition && !this.hasAnswered) this.tracker.reset();
        else this.tracker.giveUp();
      }
    };
    after(isSolving() ? STILL_IN_SOLVE_MS : STILL_MS, () => check(0));
  }

  private async connectTimer(kind: TimerKind, showAll: boolean, signal: AbortSignal) {
    let idleIsReset = false;
    const session = new TimerSession(this.engine, kind, {
      onReset: this.options.onReset,
      resetInspects: this.options.resetInspects,
      idleIsReset: () => idleIsReset,
    });
    const onEvent = (event: TimerEvent) => {
      if (signal.aborted) return;
      const time = event.ms === undefined ? '' : ` ${(event.ms / 1000).toFixed(3)}`;
      this.note(kind, event.state + time + (event.raw ? ` [${event.raw}]` : ''));
      const wasRunning = this.engine.getSnapshot().phase === 'running';
      session.handle(event);
      if (event.state !== 'disconnected') return this.update(kind, { last: event.state });
      this.lost(kind);
      this.set(kind, { state: 'off', error: 'Lost the connection to the timer. Turn it on, then connect it again.' });
      if (wasRunning) this.options.onNotice('The connection to the timer was lost during that solve, so it is not saved.');
    };
    const connection =
      kind === 'gan-timer'
        ? { ...(await connectGanTimer(onEvent)), idleIsReset: true }
        : await connectBluetoothTimer(onEvent, this.askAddress, (text) => this.note(kind, text), showAll);
    if (signal.aborted) return connection.disconnect(); // the user went on to something else
    idleIsReset = connection.idleIsReset;
    this.closers[kind] = connection.disconnect;
    if (connection.display !== undefined) session.setDisplay(connection.display);
    this.note(kind, `connected to ${connection.name}`);
    this.set(kind, { state: 'on', name: connection.name });
  }

  private askAddress: AskAddress = (deviceName, guess) =>
    new Promise((resolve) => {
      this.state.set({
        askingAddress: {
          deviceName,
          guess: guess ?? '',
          answer: (address) => {
            this.state.set({ askingAddress: null });
            resolve(address === null ? null : address.trim().toUpperCase());
          },
        },
      });
    });

  private lost(kind: DeviceKind) {
    delete this.closers[kind];
    this.engine.cancel(kind);
    if (kind === 'smart-cube') {
      clearTimeout(this.stateCheck);
      this.tracker.reset();
    }
    this.note(kind, 'disconnected');
    this.set(kind, { state: 'off' });
  }

  private note(device: DeviceKind, text: string) {
    const entry = { device, text, at: Date.now(), time: performance.now() };
    this.log.set({ entries: addToLog(this.log.get().entries, entry) });
  }

  private set(kind: DeviceKind, status: DeviceStatus) {
    this.state.set({ [kind]: status });
  }

  private update(kind: DeviceKind, change: Partial<DeviceStatus>) {
    const current = this.state.get()[kind];
    if (current.state === 'on') this.set(kind, { ...current, ...change });
  }
}
