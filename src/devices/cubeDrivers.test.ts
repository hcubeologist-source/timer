import { ModeOfOperation } from 'aes-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectSmartCube, type SmartCubeConnection, type SmartCubeEvent } from 'smartcube-web-bluetooth';
import { TimerEngine, type Finished } from '../core/engine';
import * as gan from '../../vendor/smartcube-web-bluetooth/src/gan-cube-definitions';
import { GanGen4CubeEncrypter } from '../../vendor/smartcube-web-bluetooth/src/gan-cube-encrypter';
import { createMoyu32SessionCrypto } from '../../vendor/smartcube-web-bluetooth/src/smartcube/attachment/moyu32-session-crypto';
import { faceletsAfter, SOLVED_FACELET } from './cubeState';
import { Devices } from './manager';
import { crc16modbus } from './qiyiTimer';

/** Simulated cubes that speak the real, encrypted protocols, so the drivers run exactly as they would. */

class Characteristic extends EventTarget {
  readonly properties = { write: true, notify: true };
  value: DataView | null = null;
  service!: { device: unknown };
  constructor(readonly uuid: string, private readonly onWrite: (bytes: number[]) => void = () => {}) {
    super();
  }
  startNotifications = async () => this;
  stopNotifications = async () => this;
  writeValueWithResponse = async (bytes: BufferSource) =>
    this.onWrite([...new Uint8Array('buffer' in bytes ? bytes.buffer : bytes)]);
  send(bytes: ArrayLike<number>) {
    this.value = new DataView(Uint8Array.from(bytes).buffer);
    this.dispatchEvent(new Event('characteristicvaluechanged'));
  }
}

class Cube extends EventTarget {
  readonly gatt;
  readonly id: string;
  reachable = true;
  connections = 0;
  constructor(readonly name: string, service: string, characteristics: Characteristic[]) {
    super();
    this.id = name;
    const found = {
      uuid: service,
      getCharacteristics: async () => characteristics,
      getCharacteristic: async (uuid: string) => characteristics.find((c) => c.uuid === uuid),
    };
    characteristics.forEach((c) => (c.service = { device: this }));
    const gatt = {
      connected: false,
      connect: async () => {
        if (!this.reachable) throw new DOMException('Out of reach', 'NetworkError');
        if (!gatt.connected) this.connections++;
        gatt.connected = true;
        return gatt;
      },
      disconnect: () => this.drop(),
      getPrimaryService: async () => found,
      getPrimaryServices: async () => [found],
    };
    this.gatt = gatt;
  }
  drop() {
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    this.dispatchEvent(new Event('gattserverdisconnected'));
  }
}

const base = (id: string) => `0000${id}-0000-1000-8000-00805f9b34fb`;
const later = (ms = 0) => vi.advanceTimersByTimeAsync(ms);

function qiyiCube() {
  const aes = new ModeOfOperation.ecb([87, 177, 249, 171, 205, 90, 232, 167, 156, 185, 140, 231, 87, 140, 81, 8]);
  const COLOURS = 'LRDUFB';
  const CODES: Record<string, number> = { "L'": 1, L: 2, "R'": 3, R: 4, "D'": 5, D: 6, "U'": 7, U: 8, "F'": 9, F: 10, "B'": 11, B: 12 };
  const state = { facelets: SOLVED_FACELET, clock: 1000, hellos: 0, answers: [] as number[][], turns: [] as string[] };
  const packed = () =>
    Array.from({ length: 27 }, (_, i) => COLOURS.indexOf(state.facelets[2 * i]) | (COLOURS.indexOf(state.facelets[2 * i + 1]) << 4));
  const time = () => [state.clock >>> 24, (state.clock >>> 16) & 255, (state.clock >>> 8) & 255, state.clock & 255];
  const send = (body: number[]) => {
    const message = [0xfe, body.length + 4, ...body];
    const crc = crc16modbus(message);
    message.push(crc & 255, crc >> 8);
    while (message.length % 16) message.push(0);
    const out: number[] = [];
    for (let i = 0; i < message.length; i += 16) out.push(...aes.encrypt(message.slice(i, i + 16)));
    characteristic.send(out);
  };
  const characteristic = new Characteristic(base('fff6'), (bytes) => {
    const message: number[] = [];
    for (let i = 0; i < bytes.length; i += 16) message.push(...aes.decrypt(bytes.slice(i, i + 16)));
    if (message[1] !== 21) return void state.answers.push(message.slice(2, 7));
    state.hellos++;
    setTimeout(() => send([2, ...time(), ...packed(), 0, 77]), 20);
  });
  const cube = new Cube('QY-QYSC-A-1234', base('fff0'), [characteristic]);
  const turn = (move: string, heard = true) => {
    state.clock += 160;
    state.turns.push(move);
    state.facelets = faceletsAfter(state.turns.join(' '));
    if (heard) send([3, ...time(), ...packed(), CODES[move], 77, ...Array(55).fill(0xff), 0]);
  };
  return { cube, state, turn };
}

async function connectTo(cube: Cube, address?: string) {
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
    moves: () => events.flatMap((e) => (e.type === 'MOVE' ? [e.move] : [])),
    facelets: () => events.flatMap((e) => (e.type === 'FACELETS' ? [e.facelets] : [])).at(-1),
    ended: () => events.some((e) => e.type === 'DISCONNECT'),
  };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('a QiYi cube', () => {
  it('is greeted once, and every turn is answered', async () => {
    const { cube, state, turn } = qiyiCube();
    const { connection, moves, facelets } = await connectTo(cube);
    await connection.sendCommand({ type: 'REQUEST_FACELETS' });
    await connection.sendCommand({ type: 'REQUEST_BATTERY' });
    for (const move of ['R', 'U', "F'"]) {
      turn(move);
      await later(1000);
      await connection.sendCommand({ type: 'REQUEST_FACELETS' });
    }
    expect(state.hellos).toBe(1);
    expect(state.answers.map(([kind]) => kind)).toEqual([2, 3, 3, 3]);
    expect(moves()).toEqual(['R', 'U', "F'"]);
    expect(facelets()).toBe(faceletsAfter("R U F'"));
  });
  it('puts itself right when a turn was missed', async () => {
    const { cube, turn } = qiyiCube();
    const { facelets } = await connectTo(cube);
    turn('R');
    turn('U', false);
    turn('L');
    expect(facelets()).toBe(faceletsAfter('R U L'));
  });
});

describe('a MoYu cube', () => {
  const ADDRESS = 'CF:30:16:00:12:34';
  const crypto = createMoyu32SessionCrypto(ADDRESS);
  const bits = (value: number, width: number) => value.toString(2).padStart(width, '0');
  const FACES = 'FBUDLR';
  const pack = (text: string) => Array.from({ length: 20 }, (_, i) => parseInt(text.padEnd(160, '0').slice(i * 8, i * 8 + 8), 2));

  it('reports the first turns after a restart, and is not asked for motion data', async () => {
    const asked: number[] = [];
    const facelets = [18, 45, 0, 27, 36, 9] // F B U D L R
      .map((from) => [...SOLVED_FACELET.slice(from, from + 9)].filter((_, i) => i !== 4).map((c) => bits(FACES.indexOf(c), 3)).join(''))
      .join('');
    const read = new Characteristic('0783b03e-7735-b5a0-1760-a305d2795cb1');
    const write = new Characteristic('0783b03e-7735-b5a0-1760-a305d2795cb2', (bytes) => {
      const [kind] = crypto.decrypt(bytes);
      asked.push(kind);
      if (kind === 163) setTimeout(() => read.send(crypto.encrypt(pack(bits(163, 8) + facelets + bits(0, 8)))), 5);
    });
    const cube = new Cube('WCU_MY32_1234', '0783b03e-7735-b5a0-1760-a305d2795cb0', [read, write]);
    const { connection, moves } = await connectTo(cube, ADDRESS);
    // One turn made, and four empty places where older turns will go.
    const turns = (count: number, codes: number[]) =>
      pack(bits(165, 8) + bits(50, 16).repeat(5) + bits(count, 8) + codes.map((code) => bits(code, 5)).join(''));
    read.send(crypto.encrypt(turns(1, [10, 31, 31, 31, 31])));
    read.send(crypto.encrypt(turns(2, [5, 10, 31, 31, 31])));
    expect(moves()).toEqual(['R', "U'"]);
    expect(asked).not.toContain(172);
    await connection.disconnect();
  });
});

describe('a GAN cube', () => {
  it('stays connected when it says it is ending the connection, until it really does', async () => {
    const ADDRESS = 'AB:12:34:56:78:9A';
    const [{ key, iv }] = gan.GAN_ENCRYPTION_KEYS;
    const salt = new Uint8Array(ADDRESS.split(':').map((part) => parseInt(part, 16)).reverse());
    const crypto = new GanGen4CubeEncrypter(new Uint8Array(key), new Uint8Array(iv), salt);
    const message = (bytes: number[]) => crypto.encrypt(Uint8Array.from([...bytes, ...Array(20 - bytes.length).fill(0)]));
    const solved = () => {
      const text = [
        ...[0, 1, 2, 3, 4, 5, 6].map((n) => n.toString(2).padStart(3, '0')), '0'.repeat(14), '00',
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => n.toString(2).padStart(4, '0')), '0'.repeat(11),
      ].join('').padEnd(96, '0');
      return message([0xed, 0x10, 0, 0, ...Array.from({ length: 12 }, (_, i) => parseInt(text.slice(i * 8, i * 8 + 8), 2))]);
    };
    const state = new Characteristic(gan.GAN_GEN4_STATE_CHARACTERISTIC);
    const command = new Characteristic(gan.GAN_GEN4_COMMAND_CHARACTERISTIC, (bytes) => {
      if (crypto.decrypt(Uint8Array.from(bytes))[3] === 0xed) setTimeout(() => state.send(solved()), 5);
    });
    const cube = new Cube('GAN-1234', gan.GAN_GEN4_SERVICE, [state, command]);
    const { moves, ended } = await connectTo(cube, ADDRESS);
    state.send(message([0xea, 1, 0]));
    await later(10);
    state.send(message([0x01, 7, 0, 0, 0, 0, 1, 0, 2])); // turn number 1: U
    await later(10);
    expect([ended(), cube.gatt.connected]).toEqual([false, true]);
    expect(moves()).toEqual(['U']);
    cube.drop();
    await later(10);
    expect(ended()).toBe(true);
  });
});

describe('losing the connection to a cube', () => {
  let results: Finished[], notices: string[], engine: TimerEngine, devices: Devices, fake: ReturnType<typeof qiyiCube>;
  const state = () => devices.state.get()['smart-cube'];
  beforeEach(async () => {
    fake = qiyiCube();
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => fake.cube } });
    results = [];
    notices = [];
    engine = new TimerEngine({ onFinish: (result) => results.push(result) });
    devices = new Devices(engine, {
      onScrambled: () => engine.startInspection(performance.now()),
      onReset: () => {}, resetInspects: () => true, onNotice: (text) => notices.push(text),
    });
    devices.tracker.setScramble('R U');
    void devices.connect('smart-cube');
    await later(6000);
    expect(state()).toMatchObject({ state: 'on', name: 'QY-QYSC-A-1234', battery: 77 });
    fake.turn('R');
    fake.turn('U');
    expect(engine.getSnapshot().phase).toBe('inspecting');
  });

  it('connects again by itself and finishes the solve that was under way', async () => {
    await later(2000);
    fake.turn("U'");
    await later(1000);
    fake.cube.drop();
    expect(state().state).toBe('reconnecting');
    expect(engine.getSnapshot().phase).toBe('running');
    await later(3000);
    expect(state().state).toBe('on');
    fake.turn("R'");
    expect(results).toMatchObject([{ ms: 4000, source: 'smart-cube' }]);
    expect(fake.cube.connections).toBe(2);
  });
  it('drops on the very first turn, and is still ready to go afterwards', async () => {
    fake.turn("U'", false);
    fake.cube.drop();
    await later(3000);
    expect(state().state).toBe('on');
    expect(devices.state.get().cube).toMatchObject({ stage: 'scrambling', done: 1 });
  });
  it('waits for a cube that is asleep', async () => {
    fake.cube.reachable = false;
    fake.cube.drop();
    await later(20_000);
    expect(state().state).toBe('reconnecting');
    fake.cube.reachable = true;
    await later(4000);
    expect(state().state).toBe('on');
  });
  it('saves no time for a solve that ended out of reach', async () => {
    fake.turn("U'");
    fake.cube.drop();
    fake.turn("R'", false);
    await later(3000);
    expect(results).toEqual([]);
    expect(notices).toHaveLength(1);
    expect(engine.getSnapshot().phase).toBe('idle');
  });
  it('gives up after a minute and says what to do', async () => {
    fake.turn("U'");
    fake.cube.reachable = false;
    fake.cube.drop();
    await later(16_000);
    expect(engine.getSnapshot().phase).toBe('idle');
    await later(60_000);
    expect(state()).toMatchObject({ state: 'off', error: expect.stringContaining('Turn a face') });
  });
  it('stays disconnected when the user asked for that', async () => {
    await devices.disconnect('smart-cube');
    await later(5000);
    expect([state().state, fake.cube.gatt.connected]).toEqual(['off', false]);
    fake.cube.drop();
  });
  it('stops trying when told to', async () => {
    fake.cube.reachable = false;
    fake.cube.drop();
    await later(3000);
    await devices.disconnect('smart-cube');
    fake.cube.reachable = true;
    await later(30_000);
    expect([state().state, fake.cube.gatt.connected]).toEqual(['off', false]);
  });
  it('keeps a log that shows what happened', () => {
    fake.cube.drop();
    const texts = devices.log.get().entries.map((entry) => entry.text);
    expect(texts[0]).toBe('connection lost');
    expect(texts).toContain('R');
    expect(texts).toContain('connected to QY-QYSC-A-1234 (qiyi)');
    expect(texts.some((text) => text.startsWith('sent fe5e03'))).toBe(true);
  });
});
