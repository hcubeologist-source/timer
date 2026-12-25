import { connectSmartCube, type SmartCubeConnection } from 'smartcube-web-bluetooth';
import type { TimerEngine } from '../core/engine';
import { LiveState } from '../core/liveState';
import { CubeTracker, type CubeStage } from './cubeTracker';
import { connectGanTimer } from './ganTimer';
import { connectQiyiTimer, type AskAddress } from './qiyiTimer';
import { TimerSession, type TimerEvent } from './timerSession';

export type DeviceKind = 'smart-cube' | 'gan-timer' | 'qiyi-timer';

export interface DeviceStatus {
  state: 'off' | 'connecting' | 'on';
  name?: string;
  battery?: number;
  /** The last thing a timer reported, shown so a connection can be checked before trusting it. */
  last?: string;
  progress?: string;
  error?: string;
}

export interface DevicesState extends Record<DeviceKind, DeviceStatus> {
  cubeStage: CubeStage;
  cubeSolved: boolean;
  /** Set while a device needs an address typed in. */
  askingAddress: { deviceName: string; guess: string; answer: (address: string | null) => void } | null;
}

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
    cubeStage: 'waiting for scramble',
    cubeSolved: true,
    askingAddress: null,
  });

  readonly tracker: CubeTracker;
  private closers: Partial<Record<DeviceKind, () => Promise<void>>> = {};

  constructor(private readonly engine: TimerEngine) {
    this.tracker = new CubeTracker({
      onStart: (time) => engine.start(time, 'smart-cube'),
      onSolved: (ms) => {
        // If a timer is already timing this solve, its result is the one that counts.
        if (engine.getSnapshot().owner === 'smart-cube') engine.deviceFinish(ms, 'smart-cube');
      },
      onChange: () =>
        this.state.set({ cubeStage: this.tracker.stage, cubeSolved: this.tracker.isSolved }),
    });
    // When a solve is cancelled, the cube should stop thinking it is being timed.
    engine.subscribe(() => {
      if (this.tracker.stage === 'solving' && engine.getSnapshot().phase === 'idle') this.tracker.reset();
    });
  }

  async connect(kind: DeviceKind) {
    if (this.state.get()[kind].state !== 'off') return;
    this.set(kind, { state: 'connecting' });
    try {
      if (kind === 'smart-cube') await this.connectCube();
      else await this.connectTimer(kind);
    } catch (error) {
      this.set(kind, { state: 'off', error: explain(error) });
    } finally {
      this.state.set({ askingAddress: null });
    }
  }

  async disconnect(kind: DeviceKind) {
    const close = this.closers[kind];
    this.lost(kind);
    await close?.().catch(() => {});
  }

  private async connectCube() {
    const kind = 'smart-cube';
    const connection: SmartCubeConnection = await connectSmartCube({
      // Asked twice: first for an address we already know, then as a last resort. Only the last
      // resort bothers the user.
      macAddressProvider: async (device, isLastResort) =>
        isLastResort ? this.askAddress((device.name ?? '').trim(), null) : null,
      onStatus: (progress) => this.set(kind, { state: 'connecting', progress }),
    });
    const subscription = connection.events$.subscribe((event) => {
      if (event.type === 'DISCONNECT') this.lost(kind);
      else if (event.type === 'BATTERY') this.update(kind, { battery: event.batteryLevel });
      else this.tracker.handle(event);
    });
    this.closers[kind] = async () => {
      subscription.unsubscribe();
      await connection.disconnect();
    };
    this.set(kind, { state: 'on', name: connection.deviceName.trim() || connection.protocol.name });
    if (connection.capabilities.facelets) await connection.sendCommand({ type: 'REQUEST_FACELETS' }).catch(() => {});
    if (connection.capabilities.battery) await connection.sendCommand({ type: 'REQUEST_BATTERY' }).catch(() => {});
  }

  private async connectTimer(kind: 'gan-timer' | 'qiyi-timer') {
    const session = new TimerSession(this.engine, kind);
    const onEvent = (event: TimerEvent) => {
      session.handle(event);
      if (event.state === 'disconnected') this.lost(kind);
      else this.update(kind, { last: event.state });
    };
    const connection =
      kind === 'gan-timer' ? await connectGanTimer(onEvent) : await connectQiyiTimer(onEvent, this.askAddress);
    this.closers[kind] = connection.disconnect;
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
    if (kind === 'smart-cube') this.tracker.reset();
    this.set(kind, { state: 'off' });
  }

  private set(kind: DeviceKind, status: DeviceStatus) {
    this.state.set({ [kind]: status });
  }

  private update(kind: DeviceKind, change: Partial<DeviceStatus>) {
    const current = this.state.get()[kind];
    if (current.state === 'on') this.set(kind, { ...current, ...change });
  }
}
