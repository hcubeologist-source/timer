import { ModeOfOperation } from 'aes-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from '../core/engine';
import { createMoyu32SessionCrypto } from '../../vendor/smartcube-web-bluetooth/src/smartcube/attachment/moyu32-session-crypto';
import { faceletsAfter, SOLVED_FACELET } from './cubeState';
import { Devices } from './manager';
import { crc16modbus } from './qiyiTimer';
import { base, Characteristic, connectTo, Cube, later } from './simulatedCube';

/** Simulated cubes that speak the real, encrypted protocols, so the drivers run exactly as they would. */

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

describe('a GoCube, whose driver works out a position after every turn', () => {
  it('is still asked where it is when the turning stops, so a lost last turn ends the solve', async () => {
    const [AXES, PLACES, OFFSETS] = [[5, 2, 0, 3, 1, 4], [0, 1, 2, 5, 8, 7, 6, 3], [0, 0, 6, 2, 0, 0]];
    let made = '';
    const frame = (type: number, data: number[]) => {
      const bytes = [0x2a, data.length + 4, type, ...data];
      read.send([...bytes, bytes.reduce((sum, byte) => sum + byte, 0) & 255, 13, 10]);
    };
    const read = new Characteristic('6e400003-b5a3-f393-e0a9-e50e24dcca9e');
    const write = new Characteristic('6e400002-b5a3-f393-e0a9-e50e24dcca9e', ([command]) => {
      if (command !== 51) return;
      const position = faceletsAfter(made);
      const colour = (place: number) => 'BFUDRL'.indexOf(position[place]);
      const faces = AXES.flatMap((axis, i) => [
        colour(axis * 9 + 4), ...PLACES.map((_, k) => colour(axis * 9 + PLACES[(k + OFFSETS[i]) % 8])),
      ]);
      setTimeout(() => frame(2, faces), 5);
    });
    const cube = new Cube('GoCube_1', '6e400001-b5a3-f393-e0a9-e50e24dcca9e', [write, read]);
    const turn = (move: string, heard = true) => {
      made += ` ${move}`;
      if (heard) frame(1, [(AXES.indexOf('URFDLB'.indexOf(move[0])) << 1) | (move[1] === "'" ? 1 : 0), 0]);
    };
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => cube } });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    const results: Finished[] = [];
    const engine = new TimerEngine({ onFinish: (result) => results.push(result) });
    const devices = new Devices(engine, { onScrambled: () => {}, onReset: () => {}, resetInspects: () => true, onNotice: () => {} });
    void devices.connect('smart-cube');
    await later(6000);
    devices.tracker.setScramble("R U F' L D B'");
    for (const move of ['R', 'U', "F'", 'L', 'D', "B'"]) {
      turn(move);
      await later(300);
    }
    const solve = ['B', "D'", "L'", 'F', "U'", "R'"];
    for (const [i, move] of solve.entries()) {
      turn(move, i < 5);
      await later(100);
    }
    await later(500);
    expect(results).toHaveLength(1);
    expect(Math.abs(results[0].ms - 500)).toBeLessThan(60);
    expect(results[0].turns!.split(' ')).toHaveLength(6);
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
    expect(texts[0]).toBe('connection lost, 0.0 s after its last message');
    expect(texts).toContain('R');
    expect(texts).toContain('connected to QY-QYSC-A-1234 (qiyi)');
    expect(texts.some((text) => text.startsWith('sent fe5e03'))).toBe(true);
  });
});

describe('opening the page again after using a smart cube', () => {
  let fake: ReturnType<typeof qiyiCube>, stored: Map<string, string>, known: Cube[], asked: number;
  const open = () =>
    new Devices(new TimerEngine({ onFinish: () => {} }), {
      onScrambled: () => {}, onReset: () => {}, resetInspects: () => true, onNotice: () => {},
    });
  beforeEach(async () => {
    fake = qiyiCube();
    stored = new Map();
    known = [];
    asked = 0;
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    });
    vi.stubGlobal('navigator', {
      bluetooth: { requestDevice: async () => (asked++, fake.cube), getDevices: async () => known },
    });
    const before = open();
    expect(before.state.get().lastCube).toBeNull();
    void before.connect('smart-cube');
    await later(6000);
    expect(before.state.get().lastCube).toBe('QY-QYSC-A-1234');
    fake.cube.gatt.connected = false; // the browser ends it when the page closes
  });

  it('remembers which cube it was, and waits for a press if the browser forgot it', async () => {
    const devices = open();
    devices.follow('smart-cube', 'smart-cube', false);
    await later(5000);
    expect(devices.state.get()).toMatchObject({ lastCube: 'QY-QYSC-A-1234', 'smart-cube': { state: 'off' } });
    void devices.connect('smart-cube');
    await later(6000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    expect(asked).toBe(2);
  });
  it('opens a cube the browser still knows as soon as it wakes up, without asking', async () => {
    const cube = Object.assign(fake.cube, { watchAdvertisements: async () => {} });
    known = [cube];
    const devices = open();
    devices.follow('smart-cube', 'smart-cube', false);
    await later(5000);
    expect(devices.state.get()['smart-cube'].state).toBe('off');
    cube.dispatchEvent(new Event('advertisementreceived'));
    await later(6000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    expect(asked).toBe(1);
    fake.turn('R');
    expect(devices.tracker.facelets).toBe(faceletsAfter('R'));
  });
  it('is quiet about a cube that cannot be reached', async () => {
    fake.cube.reachable = false;
    known = [fake.cube];
    const devices = open();
    devices.follow('smart-cube', 'smart-cube', false);
    await later(6000);
    expect(devices.state.get()['smart-cube']).toEqual({ state: 'off', error: undefined });
    expect(devices.state.get().lastCube).toBe('QY-QYSC-A-1234');
  });
  it('no longer waits for the cube when the user goes on without it, until they come back to it', async () => {
    known = [Object.assign(fake.cube, { watchAdvertisements: async () => {} })];
    const devices = open();
    devices.follow('smart-cube', 'smart-cube', false);
    await later(100);
    devices.follow('keyboard', 'keyboard', false);
    fake.cube.dispatchEvent(new Event('advertisementreceived'));
    await later(6000);
    expect(devices.state.get()['smart-cube']).toEqual({ state: 'off' });
    devices.follow('gan-timer+cube', 'gan-timer+cube', false);
    await later(100);
    fake.cube.dispatchEvent(new Event('advertisementreceived'));
    await later(6000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    expect(asked).toBe(1);
  });
});
