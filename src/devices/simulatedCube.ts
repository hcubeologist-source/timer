import { vi } from 'vitest';
import { connectSmartCube, type SmartCubeConnection, type SmartCubeEvent } from 'smartcube-web-bluetooth';

/** For tests: the Bluetooth side of a simulated cube, which the real drivers can talk to. */

export class Characteristic extends EventTarget {
  readonly properties = { write: true, notify: true };
  value: DataView | null = null;
  service!: { device: unknown };
  constructor(readonly uuid: string, private readonly onWrite: (bytes: number[]) => void = () => {}) {
    super();
  }
  /** For cubes that are read again and again instead of speaking up. */
  onRead: () => ArrayLike<number> = () => [];
  readValue = async () => new DataView(Uint8Array.from(this.onRead()).buffer);
  startNotifications = async () => this;
  stopNotifications = async () => this;
  writeValueWithResponse = async (bytes: BufferSource) =>
    this.onWrite([...new Uint8Array('buffer' in bytes ? bytes.buffer : bytes)]);
  send(bytes: ArrayLike<number>) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

export class Cube extends EventTarget {
  readonly gatt;
  readonly id: string;
  reachable = true;
  connections = 0;
  private services: { uuid: string; getCharacteristics: () => Promise<Characteristic[]>; getCharacteristic: (uuid: string) => Promise<Characteristic> }[] = [];
  constructor(readonly name: string, service: string, characteristics: Characteristic[]) {
    super();
    this.id = name;
    this.addService(service, characteristics);
    const gatt = {
      connected: false,
      connect: async () => {
        if (!this.reachable) throw new DOMException('Out of reach', 'NetworkError');
        if (!gatt.connected) this.connections++;
        gatt.connected = true;
        return gatt;
      },
      disconnect: () => this.drop(),
      getPrimaryService: async (uuid?: string) => this.services.find((s) => s.uuid === uuid) ?? this.services[0],
      getPrimaryServices: async () => this.services,
    };
    this.gatt = gatt;
  }
  addService(uuid: string, characteristics: Characteristic[]) {
    characteristics.forEach((c) => (c.service = { device: this }));
    this.services.push({
      uuid,
      getCharacteristics: async () => characteristics,
      getCharacteristic: async (id) => characteristics.find((c) => c.uuid === id)!,
    });
  }
  drop() {
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
}

const TIMER_STATES = { ready: 1, 'hands off': 2, running: 3, stopped: 4, idle: 5, 'hands on': 6, finished: 7 };

/** A GAN timer, which says what it is doing in messages with a checksum. */
export function ganTimer() {
  const time = new Characteristic(base('fff2'));
  time.onRead = () => Array(16).fill(0);
  const state = new Characteristic(base('fff5'));
  const device = new Cube('GAN-Timer', base('fff0'), [time, state]);
  const say = (what: keyof typeof TIMER_STATES, ms = 0) => {
    const shown = [Math.floor(ms / 60_000), Math.floor((ms % 60_000) / 1000), (ms % 1000) & 255, (ms % 1000) >> 8];
    const body = [0, TIMER_STATES[what], ...(what === 'stopped' ? shown : [])];
    let crc = 0xffff;
    for (const byte of body) {
      crc ^= byte << 8;
      for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    state.send([0xfe, body.length + 2, ...body, crc & 255, crc >> 8]);
  };
  return { device, say };
}

export const base = (id: string) => `0000${id}-0000-1000-8000-00805f9b34fb`;
export const later = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

export async function connectTo(cube: Cube, address?: string) {
  const connecting = connectSmartCube({
    device: cube as unknown as BluetoothDevice,
    macAddressProvider: async () => address ?? null,
  });
  await later(6000);
  const connection: SmartCubeConnection = await connecting;
  const events: SmartCubeEvent[] = [];
  connection.events$.subscribe((event) => events.push(event));
  return {
    connection,
    events,
    moves: () => events.flatMap((e) => (e.type === 'MOVE' ? [e.move] : [])),
    facelets: () => events.flatMap((e) => (e.type === 'FACELETS' ? [e.facelets] : [])).at(-1),
    ended: () => events.some((e) => e.type === 'DISCONNECT'),
  };
}
