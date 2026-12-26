import { connectSmartCube, listenToWire, type SmartCubeConnection, type SmartCubeEvent } from 'smartcube-web-bluetooth';
import { count } from '../core/count';
import type { TimerEngine } from '../core/engine';
import { LiveState } from '../core/liveState';
import { forget, recall, remember } from '../core/settings';
import { connectBluetoothTimer } from './bluetoothTimer';
import { CubeTracker, type CubeChange, type CubeStatus } from './cubeTracker';
import { addToLog, type LogEntry } from './deviceLog';
import { connectGanTimer } from './ganTimer';
import type { AskAddress } from './qiyiTimer';
import { TimerSession, type TimerEvent } from './timerSession';

/** 'qiyi-timer' is any timer connected as "Bluetooth timer". Solves are saved with this name, so it stays. */
export type DeviceKind = 'smart-cube' | 'gan-timer' | 'qiyi-timer';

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
  /** Set while a device needs an address typed in. */
  askingAddress: { deviceName: string; guess: string; answer: (address: string | null) => void } | null;
}

/** How long to keep trying to get a cube back. It may have to be woken with a turn first. */
const RECONNECT_FOR_MS = 60_000;
const RETRY_AFTER_MS = 500;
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
  // Closing the browser's device picker is a choice, not a fault.
  if (error instanceof DOMException && error.name === 'NotFoundError') return undefined;
  if (error instanceof DOMException && error.name === 'NetworkError') {
    return 'Could not reach the device. Turn it on, bring it closer, and close any other app connected to it.';
  }
  return error instanceof Error ? error.message : String(error);
}

export class Devices {
  readonly state = new LiveState<DevicesState>({
    'smart-cube': { state: 'off' },
    'gan-timer': { state: 'off' },
    'qiyi-timer': { state: 'off' },
    cube: { stage: 'free', solved: true, done: 0, undo: [] },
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
      onStart: (time) => engine.start(time, 'smart-cube'),
      onSolved: (ms, turns) => {
        // If a timer is already timing this solve, its result is the one that counts.
        if (engine.getSnapshot().owner === 'smart-cube') engine.deviceFinish(ms, 'smart-cube', turns);
      },
      onSolvedUnseen: () => {
        engine.cancel('smart-cube');
        options.onNotice('The cube was solved while its connection was down, so that solve has no time.');
      },
      onStartedUnseen: () => {
        if (engine.getSnapshot().phase === 'inspecting') engine.cancel();
        options.onNotice('The connection to the cube dropped just as this solve began, so it is not timed.');
      },
      onScrambled: options.onScrambled,
      onStatus: (cube) => this.state.set({ cube }),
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
    // When a solve is cancelled, the cube should stop thinking it is being timed.
    engine.subscribe(() => {
      if (this.tracker.status.stage === 'solving' && engine.getSnapshot().phase === 'idle') this.tracker.reset();
    });
  }

  /** For the on-screen cube. */
  watchCube(watcher: (change: CubeChange) => void) {
    this.cubeWatchers.add(watcher);
    return () => void this.cubeWatchers.delete(watcher);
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
    this.set(kind, { state: 'connecting' });
    try {
      if (kind === 'smart-cube') {
        this.cubeWork = new AbortController();
        await this.connectCube(this.cubeWork.signal);
      } else await this.connectTimer(kind, showAll);
    } catch (error) {
      delete this.closers[kind];
      this.set(kind, { state: 'off', error: explain(error) });
    } finally {
      this.state.set({ askingAddress: null });
    }
  }

  async disconnect(kind: DeviceKind) {
    if (kind === 'smart-cube') this.cubeWork.abort();
    const close = this.closers[kind];
    this.lost(kind);
    await close?.().catch(() => {});
  }

  /** `again` is a cube to open once more, without asking the user to choose. */
  private async connectCube(signal: AbortSignal, again?: BluetoothDevice) {
    const kind = 'smart-cube';
    let device = again;
    const connection: SmartCubeConnection = await connectSmartCube({
      signal,
      device: again,
      onDevice: (chosen) => {
        device = chosen;
        this.closers[kind] = async () => chosen.gatt?.disconnect();
      },
      // Asked twice: first for an address we already know, then as a last resort. Only the last
      // resort bothers the user.
      macAddressProvider: async ({ name }, isLastResort) =>
        isLastResort && !again ? this.askAddress((name ?? '').trim(), null) : null,
      onStatus: (progress) => {
        if (!again && !signal.aborted) this.set(kind, { state: 'connecting', progress });
      },
    });
    if (signal.aborted) return connection.disconnect();
    const name = connection.deviceName.trim() || connection.protocol.name;
    this.note(kind, `connected to ${name} (${connection.protocol.id})`);
    if (again) this.tracker.resume();
    else {
      this.cubeKey = `cube-solved:${connection.deviceMAC || connection.deviceName.trim()}`;
      const solvedAs = recall(this.cubeKey);
      this.tracker.connect(typeof solvedAs === 'string' ? solvedAs : null);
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
          return await this.connectCube(signal, device);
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
    const isSolving = () => this.tracker.status.stage === 'solving';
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
        if (isSolving()) after(STILL_FOR_TWO_MS, () => this.tracker.repair(2));
      }
    };
    after(isSolving() ? STILL_IN_SOLVE_MS : STILL_MS, () => check(0));
  }

  private async connectTimer(kind: 'gan-timer' | 'qiyi-timer', showAll: boolean) {
    let idleIsReset = false;
    const session = new TimerSession(this.engine, kind, {
      onReset: this.options.onReset,
      resetInspects: this.options.resetInspects,
      idleIsReset: () => idleIsReset,
    });
    const onEvent = (event: TimerEvent) => {
      const time = event.ms === undefined ? '' : ` ${(event.ms / 1000).toFixed(3)}`;
      this.note(kind, event.state + time + (event.raw ? ` [${event.raw}]` : ''));
      session.handle(event);
      if (event.state === 'disconnected') this.lost(kind);
      else this.update(kind, { last: event.state });
    };
    const connection =
      kind === 'gan-timer'
        ? { ...(await connectGanTimer(onEvent)), idleIsReset: true }
        : await connectBluetoothTimer(onEvent, this.askAddress, (text) => this.note(kind, text), showAll);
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
