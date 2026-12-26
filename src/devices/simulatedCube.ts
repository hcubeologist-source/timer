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
