import { AES } from 'aes-js';
import { decompressFromEncodedURIComponent } from 'lz-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from '../core/engine';
import * as gan from '../../vendor/smartcube-web-bluetooth/src/gan-cube-definitions';
import { GanGen4CubeEncrypter } from '../../vendor/smartcube-web-bluetooth/src/gan-cube-encrypter';
import { CubieCube, faceletsAfter, parseTurns, SOLVED_FACELET, turn as turned, turnName } from './cubeState';
import { CubeTracker, type Recording } from './cubeTracker';
import { Devices } from './manager';
import { REAL_SOLVE } from './realGanCube';
import { base, Characteristic, connectTo, Cube, ganTimer, later } from './simulatedCube';

/** Simulated GAN cubes of every generation, speaking the real, encrypted protocols. */

const ADDRESS = 'AB:12:34:56:78:9A';
const TURNED = [2, 32, 8, 1, 16, 4]; // U R F D L B in a turn
const RECALLED = [1, 5, 3, 0, 4, 2]; // and in the turn history
const bits = (value: number, width: number) => value.toString(2).padStart(width, '0');
const bytes = (text: string, length: number) =>
  Array.from({ length }, (_, i) => parseInt(text.padEnd(length * 8, '0').slice(i * 8, i * 8 + 8), 2));
const position = (cube: CubieCube, between = '') =>
  [
    ...cube.ca.slice(0, 7).map((v) => bits(v & 7, 3)), ...cube.ca.slice(0, 7).map((v) => bits(v >> 3, 2)), between,
    ...cube.ea.slice(0, 11).map((v) => bits(v >> 1, 4)), ...cube.ea.slice(0, 11).map((v) => bits(v & 1, 1)),
  ].join('');

interface Turn { face: number; back: number; count: number; at: number; since: number }

const clock = (turns: Turn[]) => [0, 8, 16, 24].map((shift) => (turns.at(-1)!.at >> shift) & 255);

const GENERATIONS = {
  2: {
    service: gan.GAN_GEN2_SERVICE, state: gan.GAN_GEN2_STATE_CHARACTERISTIC, command: gan.GAN_GEN2_COMMAND_CHARACTERISTIC,
    asks: ([kind]: number[]) => ({ 4: 'position', 5: 'model', 9: 'battery' })[kind],
    // The cube repeats its last seven turns. Places for turns not made yet hold no face.
    turn: (turns: Turn[]) => {
      const last = Array.from({ length: 7 }, (_, i) => turns.at(-1 - i));
      return bytes(bits(2, 4) + bits(turns.at(-1)!.count, 8)
        + last.map((t) => (t ? bits(t.face, 4) + t.back : '11111')).join('') + last.map((t) => bits(t?.since ?? 0, 16)).join(''), 20);
    },
    position: (cube: CubieCube, count: number) => bytes(bits(4, 4) + bits(count, 8) + position(cube), 20),
    model: () => [[0x50, 1, 1, 1, 1, ...Buffer.from('GAN356i3')]],
    battery: () => [0x90, 80],
    ending: [0xd0],
  },
  3: {
    service: gan.GAN_GEN3_SERVICE, state: gan.GAN_GEN3_STATE_CHARACTERISTIC, command: gan.GAN_GEN3_COMMAND_CHARACTERISTIC,
    asks: ([, kind]: number[]) => ({ 1: 'position', 4: 'model', 7: 'battery', 3: 'history' })[kind],
    turn: (turns: Turn[]) => {
      const { face, back, count } = turns.at(-1)!;
      return [0x55, 1, 7, ...clock(turns), count, 0, (back << 6) | TURNED[face]];
    },
    position: (cube: CubieCube, count: number) => [0x55, 2, 14, count, 0, ...bytes(position(cube, '00'), 13)],
    model: () => [[0x55, 7, 9, 0, ...Buffer.from('GANi2'), 0x12, 0x11]],
    battery: () => [0x55, 0x10, 1, 80],
    history: (first: number, places: string) => [0x55, 6, 1 + places.length / 8, first, ...bytes(places, places.length / 8)],
    ending: [0x55, 0x11, 1],
  },
  4: {
    service: gan.GAN_GEN4_SERVICE, state: gan.GAN_GEN4_STATE_CHARACTERISTIC, command: gan.GAN_GEN4_COMMAND_CHARACTERISTIC,
    asks: ([kind, , , of]: number[]) =>
      kind === 0xdf ? 'model' : kind === 0xd1 ? 'history' : ({ 0xed: 'position', 0xef: 'battery' })[of],
    turn: (turns: Turn[]) => {
      const { face, back, count } = turns.at(-1)!;
      return [1, 7, ...clock(turns), count, 0, (back << 6) | TURNED[face]];
    },
    position: (cube: CubieCube, count: number) => [0xed, 0x10, count, 0, ...bytes(position(cube, '00'), 12)],
    model: () => [[0xfa, 5, 0, 0xe7, 7, 3, 9], [0xfc, 5, 0, ...Buffer.from('GAN4')], [0xfd, 2, 0, 0x12], [0xfe, 2, 0, 0x11]],
    battery: () => [0xef, 1, 80],
    history: (first: number, places: string) => [0xd1, 1 + places.length / 8, first, ...bytes(places, places.length / 8)],
    ending: [0xea, 1, 0],
  },
};
type Generation = keyof typeof GENERATIONS;

interface Habits {
  recalls?: boolean;
  startCount?: number;
  start?: CubieCube;
  loses?: (what: 'turn' | 'answer') => boolean;
  wait?: () => number;
  /**
   * A real cube of the fourth generation writes 0 with every position and tells where it is every second. Its
   * positions always include the last turn it told of. Here, those of the others can be late.
   */
  numbersPositions?: boolean;
}

function ganCube(
  generation: Generation,
  { recalls = true, startCount = 0, start = new CubieCube(), loses = () => false, wait = () => 5, numbersPositions = true }: Habits = {},
) {
  const protocol = GENERATIONS[generation];
  const [{ key, iv }] = gan.GAN_ENCRYPTION_KEYS;
  const salt = new Uint8Array(ADDRESS.split(':').map((part) => parseInt(part, 16)).reverse());
  const crypto = new GanGen4CubeEncrypter(new Uint8Array(key), new Uint8Array(iv), salt);
  const asked: string[] = [];
  const turns: Turn[] = [];
  let cube = start;
  let count = startCount;
  const where = () => protocol.position(cube, numbersPositions ? count : 0);
  const send = (message: number[]) =>
    state.send(crypto.encrypt(Uint8Array.from([...message, ...Array(20 - message.length).fill(0)])));
  const answer = (message: number[]) => void setTimeout(() => loses('answer') || send(message), wait());
  const state = new Characteristic(protocol.state);
  const command = new Characteristic(protocol.command, (written) => {
    const request = [...crypto.decrypt(Uint8Array.from(written))];
    const what = protocol.asks(request);
    asked.push(what ?? 'unknown');
    if (what === 'position') numbersPositions ? answer(where()) : setTimeout(() => loses('answer') || send(where()), wait());
    else if (what === 'model') protocol.model().forEach(answer);
    else if (what === 'battery') answer(protocol.battery());
    else if (what === 'history' && recalls && 'history' in protocol) {
      const [first, many] = [request[2], request[4]];
      const places = Array.from({ length: many }, (_, i) => turns.findLast((t) => t.count === ((first - i) & 255)));
      answer(protocol.history(first, places.map((t) => (t ? bits(RECALLED[t.face], 3) + t.back : '0000')).join('')));
    }
  });
  const bluetooth = new Cube(`GAN-gen${generation}`, protocol.service, [state, command]);
  /** Turns the cube without a word. */
  const make = (move: string) => {
    const [[face, amount]] = parseTurns(move);
    cube = turned(cube, face, amount);
    count = (count + 1) & 255;
    const at = Math.round(performance.now());
    turns.push({ face, back: amount === 3 ? 1 : 0, count, at, since: Math.min(65535, at - (turns.at(-1)?.at ?? 0)) });
  };
  const turn = (move: string, heard = true) => {
    make(move);
    if (heard && !loses('turn')) send(protocol.turn(turns));
    if (!numbersPositions && turns.length === 1) setInterval(() => loses('turn') || send(where()), 990);
  };
  return { cube: bluetooth, asked, turn, make, say: send, ending: protocol.ending };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each([2, 3, 4] as const)('a GAN cube, generation %i', (generation) => {
  it('is asked for its model, position and battery once, in that order, and all answers arrive', async () => {
    const { cube, asked } = ganCube(generation);
    const { events } = await connectTo(cube, ADDRESS);
    expect(asked).toEqual(['model', 'position', 'battery']);
    expect(events.map((event) => event.type).sort()).toEqual(['BATTERY', 'FACELETS', 'HARDWARE']);
  });
  it('reports the first turns after it was switched on', async () => {
    const { cube, asked, turn } = ganCube(generation);
    const { moves, ended } = await connectTo(cube, ADDRESS);
    turn('R');
    await later();
    expect(moves()).toEqual(['R']);
    turn("U'");
    await later(5000);
    expect(moves()).toEqual(['R', "U'"]);
    expect([ended(), cube.gatt.connected, asked.length]).toEqual([false, true, 3]);
  });
  it('recovers turns that were missed, in the right order', async () => {
    const { cube, turn } = ganCube(generation, { startCount: 253 });
    const { moves } = await connectTo(cube, ADDRESS);
    turn('R');
    for (const move of ['U', "F'", 'L', 'D']) turn(move, false);
    for (const move of ["B'", 'U']) {
      turn(move);
      await later(50);
    }
    expect(moves()).toEqual(['R', 'U', "F'", 'L', 'D', "B'", 'U']);
  });
  it('stays connected and finds its position again when too many turns were missed', async () => {
    const { cube, turn } = ganCube(generation, { recalls: false });
    const { connection, events, ended } = await connectTo(cube, ADDRESS);
    const made: string[] = [];
    const make = (move: string, heard?: boolean) => (made.push(move), turn(move, heard));
    make('R');
    for (let i = 0; i < 4; i++) for (const move of ['U', "F'", 'L']) make(move, false);
    for (let i = 0; i < 10; i++) {
      for (const move of ['D', "B'"]) {
        make(move);
        await later(20);
      }
    }
    await later(1000);
    expect([ended(), cube.gatt.connected]).toEqual([false, true]);
    const nothing = () => {};
    const tracker = new CubeTracker({
      onScrambled: nothing, onStart: nothing, onSolved: nothing, onSolvedUnseen: nothing, onStartedUnseen: nothing,
      onStatus: nothing, onCube: nothing, onClaim: nothing, onRepaired: nothing,
    });
    events.forEach((event) => tracker.handle(event));
    expect(tracker.facelets).toBe(faceletsAfter(made.join(' ')));
    expect(connection.deviceMAC).toBe(ADDRESS);
  });
  it('stays connected when it says it is ending the connection, until it really does', async () => {
    const { cube, turn, say, ending } = ganCube(generation);
    const { moves, ended } = await connectTo(cube, ADDRESS);
    say(ending);
    await later(10);
    turn('U');
    await later(10);
    expect([ended(), cube.gatt.connected]).toEqual([false, true]);
    expect(moves()).toEqual(['U']);
    cube.drop();
    await later(10);
    expect(ended()).toBe(true);
  });
});

/** The first GAN cubes do not speak up. They are read again and again, one question at a time. */
function firstGanCube(startCount = 0) {
  const hardware = [1, 2, 3, 4, 5, 6];
  const key: number[] = JSON.parse(decompressFromEncodedURIComponent(gan.GAN_GEN1_COMPRESSED_KEYS[1])!);
  hardware.forEach((_, i) => (key[i] = (key[i] + hardware[5 - i]) & 255));
  const aes = new AES(key);
  const encryptBlock = (block: number[]) => [...new Uint8Array(aes.encrypt(block) as ArrayLike<number>)];
  const encrypt = (message: number[]) => {
    const out = [...message];
    out.splice(0, 16, ...encryptBlock(out.slice(0, 16)));
    if (out.length > 16) out.splice(-16, 16, ...encryptBlock(out.slice(-16)));
    return out;
  };
  let cube = new CubieCube();
  let count = startCount;
  const codes = Array<number>(6).fill(0);
  const gaps = Array<number>(9).fill(200);
  let lastAt = 0;
  let busy = false;
  const clashes: string[] = [];
  const readable = (id: string, value: () => number[]) => {
    const characteristic = new Characteristic(base(id));
    characteristic.readValue = async () => {
      if (busy) {
        clashes.push(id);
        throw new DOMException('GATT operation already in progress.', 'NetworkError');
      }
      busy = true;
      await new Promise((resolve) => setTimeout(resolve, 15));
      busy = false;
      return new DataView(Uint8Array.from(value()).buffer);
    };
    return characteristic;
  };
  const position = () => {
    const facelets = cube.toFaceCube();
    const text = [0, 1, 2, 3, 4, 5]
      .map((face) => [...facelets.slice(face * 9, face * 9 + 9)].filter((_, i) => i !== 4))
      .flat().map((colour) => bits('URFDLB'.indexOf(colour), 3)).join('');
    const plain = bytes(text, 18);
    return plain.map((_, i) => plain[i ^ 1]);
  };
  const bluetooth = new Cube('GAN-first', base('fff0'), [
    readable('fff2', () => encrypt(position())),
    readable('fff4', () => []),
    readable('fff5', () => encrypt([...Array(12).fill(0), count, ...codes])),
    readable('fff6', () => encrypt([0, ...gaps.flatMap((gap) => [gap & 255, gap >> 8])])),
    readable('fff7', () => encrypt([0, 0, 0, 0, 0, 0, 0, 64, ...Array(8).fill(0)])),
  ]);
  bluetooth.addService(base('180a'), [readable('2a28', () => [1, 1, 0]), readable('2a23', () => hardware)]);
  const turn = (move: string) => {
    const [[face, amount]] = parseTurns(move);
    cube = turned(cube, face, amount);
    count = (count + 1) & 255;
    codes.push(face * 3 + amount - 1);
    codes.shift();
    gaps.push(Math.min(65535, Math.round(performance.now() - lastAt)));
    gaps.shift();
    lastAt = performance.now();
  };
  return { cube: bluetooth, turn, clashes };
}

describe('a first-generation GAN cube', () => {
  it('is read one thing at a time, and says where it is and how full its battery is', async () => {
    const { cube, clashes } = firstGanCube();
    const { connection, events, facelets } = await connectTo(cube);
    expect(connection.protocol.id).toBe('gan-gen1');
    await connection.sendCommand({ type: 'REQUEST_FACELETS' });
    await connection.sendCommand({ type: 'REQUEST_BATTERY' });
    await later(5000);
    expect(clashes).toEqual([]);
    expect(facelets()).toBe(faceletsAfter(''));
    expect(events).toContainEqual(expect.objectContaining({ type: 'BATTERY', batteryLevel: 64 }));
  });
  it('reports every turn, single and double', async () => {
    const { cube, turn } = firstGanCube(200);
    const { moves, ended } = await connectTo(cube);
    for (const move of ['R', "U'", 'F2']) {
      turn(move);
      await later(200);
    }
    expect(moves()).toEqual(['R', "U'", 'F', 'F']);
    turn('L');
    turn('D');
    await later(200);
    expect(moves().slice(4)).toEqual(['L', 'D']);
    expect(ended()).toBe(false);
  });
});

describe.each([
  ['first', true], [2, true], [3, true], [4, true], [3, false], [4, false],
] as const)('solving on a GAN cube, generation %s, positions numbered: %s', (generation, numbersPositions) => {
  let results: Finished[], notices: string[], engine: TimerEngine, devices: Devices;
  let fake: { cube: Cube; turn: (move: string) => void };
  beforeEach(async () => {
    fake = generation === 'first' ? firstGanCube(150) : ganCube(generation, { startCount: 150, numbersPositions });
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => fake.cube } });
    vi.stubGlobal('localStorage', { getItem: () => ADDRESS, setItem: () => {}, removeItem: () => {} });
    results = [];
    notices = [];
    engine = new TimerEngine({ onFinish: (result) => results.push(result) });
    devices = new Devices(engine, {
      onScrambled: () => engine.startInspection(performance.now()),
      onReset: () => {}, resetInspects: () => true, onNotice: (text) => notices.push(text),
    });
    devices.tracker.setScramble("R U F' L");
    void devices.connect('smart-cube');
    await later(6000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    for (const move of ['R', 'U', "F'", 'L']) {
      fake.turn(move);
      await later(1500);
    }
    expect(engine.getSnapshot().phase).toBe('inspecting');
  });
  it('starts on the first turn and stops when solved', async () => {
    for (const move of ["L'", 'F', "U'", "R'"]) {
      fake.turn(move);
      await later(1000);
    }
    expect(results).toHaveLength(1);
    expect(Math.abs(results[0].ms - 3000)).toBeLessThan(100);
  });
  it('carries on with a solve when the connection drops and comes back', async () => {
    fake.turn("L'");
    await later(1000);
    fake.cube.drop();
    await later(3000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    for (const move of ['F', "U'", "R'"]) {
      fake.turn(move);
      await later(1000);
    }
    expect(results).toHaveLength(1);
    expect(Math.abs(results[0].ms - 6000)).toBeLessThan(150);
  });
  it('says so when the connection dropped with the very first turn', async () => {
    fake.cube.drop();
    fake.turn("L'");
    await later(4000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    expect(engine.getSnapshot().phase).toBe('idle');
    expect(notices).toHaveLength(1);
    expect(results).toEqual([]);
  });
  it('notes how long the cube had been silent when the connection was lost', async () => {
    await later(1000);
    fake.cube.drop();
    await later(1);
    // The ones that tell where they are every second are never silent for longer.
    expect(devices.log.get().entries[0].text).toMatch(numbersPositions ? /^connection lost, 1\.\d s after its last message$/ : /^connection lost, 0\.\d s /);
  });
});

describe.each([
  ['first', true], [2, true], [3, true], [4, true], [3, false], [4, false],
] as const)('ten fast solves on a GAN cube, generation %s, positions numbered: %s', (generation, numbersPositions) => {
  const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  it.each([
    ['with nothing lost', 0, 0, 0],
    ['when bursts of up to five turns get lost', 0.05, 0.1, 0],
    ['when the cube misses a turn itself', 0.02, 0, 1],
    ['when the cube misses two turns itself', 0, 0, 2],
  ])('all end by themselves with the right time %s', async (_, bursts, lostAnswers, missing) => {
    const random = seeded(generation === 'first' ? 1 : generation);
    let calm = true;
    let burst = 0;
    const loses = (what: 'turn' | 'answer') => {
      if (calm) return false;
      if (what === 'answer') return random() < lostAnswers;
      if (burst === 0 && random() < bursts) burst = Math.ceil(random() * 5);
      return burst > 0 && burst-- > 0;
    };
    const fake = generation === 'first' ? firstGanCube(150) : ganCube(generation, { startCount: numbersPositions ? 150 : 20, numbersPositions, loses, wait: () => 15 + random() * 60 });
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => fake.cube } });
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key.includes('mac') ? ADDRESS : null), setItem: () => {}, removeItem: () => {} });
    const results: Finished[] = [];
    const engine = new TimerEngine({ onFinish: (result) => results.push(result) });
    const devices = new Devices(engine, { onScrambled: () => {}, onReset: () => {}, resetInspects: () => true, onNotice: () => {} });
    void devices.connect('smart-cube');
    await later(6000);
    const errors: number[] = [];
    for (let round = 0; round < 10; round++) {
      const turns: string[] = [];
      while (turns.length < 50) {
        const face = 'URFDLB'[Math.floor(random() * 6)];
        // Never the same or the opposite face again, as in an official scramble.
        const axis = (name: string) => 'URFDLB'.indexOf(name[0]) % 3;
        if (turns.length === 0 || axis(face) !== axis(turns.at(-1)!)) turns.push(face + (random() < 0.5 ? "'" : ''));
      }
      calm = true;
      devices.tracker.setScramble(turns.join(' '));
      for (const turn of turns) {
        fake.turn(turn);
        await later(120);
      }
      await later(1500);
      expect(devices.tracker.status.stage).toBe('scrambled');
      calm = false;
      const solve = turns.reverse().map((turn) => (turn.endsWith("'") ? turn[0] : `${turn}'`));
      const skipped = Array.from({ length: missing }, () => 5 + Math.floor(random() * 35));
      const pace = 60 + random() * 60; // 8 to 16 turns a second
      const start = performance.now();
      for (const [i, turn] of solve.entries()) {
        if (i > 0) await later(pace * (0.4 + random() * 1.2));
        if (!skipped.includes(i)) fake.turn(turn);
      }
      const took = performance.now() - start;
      await later(4000);
      expect(results).toHaveLength(round + 1);
      errors.push(Math.abs(results[round].ms - took));
    }
    // Only a second-generation cube cannot repeat turns that got lost at the very end.
    expect(results.filter(({ turns }) => turns === undefined).length).toBeLessThanOrEqual(generation === 2 && bursts > 0 ? 1 : 0);
    expect(Math.max(...errors)).toBeLessThan(250);
  });
});

it('asks a GAN cube where it is when it says a turn solved it, but its turns say otherwise', async () => {
  const { cube, asked, turn, make, say } = ganCube(4, { startCount: 40, numbersPositions: false });
  const { moves } = await connectTo(cube, ADDRESS);
  const solvedBy = (count: number, face: number) => {
    make('URFDLB'[face]);
    say([1, 7, 1, 2, 3, 0, count, 0, TURNED[face], 2, 4, 1, 2, 3, 0]);
  };
  turn("R'");
  solvedBy(42, 1);
  await later(100);
  expect(moves()).toEqual(["R'", 'R']);
  expect(asked).toHaveLength(3);
  solvedBy(43, 0);
  await later(100);
  expect(moves()).toEqual(["R'", 'R', 'U']);
  expect(asked.slice(3)).toEqual(['position']);
});

describe('a recording of a real fourth-generation GAN cube', () => {
  const messages = REAL_SOLVE.trim().split('\n').map((line) => {
    const [at, hex] = line.split(' ');
    return { at: Number(at), bytes: hex.match(/../g)!.map((byte) => parseInt(byte, 16)) };
  });
  const turnsOf = (message: number[]) => {
    const turns: string[] = [];
    for (let i = 0; message[i] === 1; i += 9) turns.push(turnName(TURNED.indexOf(message[i + 8] & 63), message[i + 8] >> 6 ? 3 : 1));
    return turns;
  };
  const made = messages.flatMap(({ bytes: message }) => turnsOf(message));
  const back = (turns: string[]) => turns.toReversed().map((turn) => (turn.endsWith("'") ? turn[0] : `${turn}'`)).join(' ');
  // The first six turns end the scramble, the next seventy-one solve the cube.
  const solve = made.slice(6, 77);

  it('is scrambled, timed and solved without a press, whatever it did before it was connected', async () => {
    const before = "R U F' L D D B' R R U' F D".split(' ');
    const start = parseTurns(`${back(solve)} ${back(made.slice(0, 6))}`).reduce((cube, [face, amount]) => turned(cube, face, amount), new CubieCube());
    const earlier = parseTurns(`${back(before)}`).reduce((cube, [face, amount]) => turned(cube, face, amount), start);
    const fake = ganCube(4, { startCount: 8, start: earlier, numbersPositions: false });
    before.forEach((turn) => fake.make(turn));
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => fake.cube } });
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key.includes('mac') ? ADDRESS : null), setItem: () => {}, removeItem: () => {} });
    const results: Finished[] = [];
    const engine = new TimerEngine({ onFinish: (result) => results.push(result) });
    const devices = new Devices(engine, { onScrambled: () => {}, onReset: () => {}, resetInspects: () => true, onNotice: () => {} });
    devices.tracker.setScramble(back(solve));
    void devices.connect('smart-cube');
    await later(6000);
    expect(devices.state.get()['smart-cube'].state).toBe('on');
    const began = performance.now();
    for (const { at, bytes: message } of messages) {
      await later(at - (performance.now() - began));
      turnsOf(message).forEach((turn) => fake.make(turn));
      fake.say(message);
    }
    await later(3000);
    expect(results).toHaveLength(1);
    expect(Math.abs(results[0].ms - 9989)).toBeLessThan(60);
    expect(results[0].turns!.split(' ')).toHaveLength(71);
    expect(devices.tracker.facelets).toBe(SOLVED_FACELET);
  });
});

/** The set-up of the user who asked for it: a GAN cube that does not number its positions, and a GAN timer. */
describe('a GAN cube and a GAN timer together', () => {
  const SCRAMBLE = "R U2 F' L D B' R2 U F D' L2 B";
  const SOLVE = "B' L2 D F' U' R2 B D' L' F U2 R'".split(' ').flatMap((turn) => (turn[1] === '2' ? [turn[0], turn[0]] : [turn]));
  let cube: ReturnType<typeof ganCube>, timer: ReturnType<typeof ganTimer>, devices: Devices, engine: TimerEngine;
  let results: Finished[], outcomes: (Recording | 'solved' | '+2' | 'dnf' | 'too soon')[], notices: string[], next: Cube, dropAnswers: boolean;
  /** `lost`: the message does not arrive. `unnoticed`: not even the cube knows of the turn. */
  type Fate = 'heard' | 'lost' | 'unnoticed';
  const turn = async (moves: readonly string[], gap = 100, fate: (i: number) => Fate = () => 'heard') => {
    for (const [i, move] of moves.entries()) {
      if (fate(i) === 'heard') cube.turn(move);
      else if (fate(i) === 'lost') cube.make(move);
      await later(gap);
    }
  };
  /** Hands on the timer, lifted at 0, first turn at 400, and the timer stopped 300 after the last turn. */
  const solve = async (moves: readonly string[], fate?: (i: number) => Fate, before: () => void = () => {}) => {
    timer.say('hands on');
    await later(600);
    timer.say('ready');
    await later(500);
    timer.say('running');
    await later(400);
    await turn(moves, 100, fate);
    await later(200);
    before();
    timer.say('stopped', 400 + 100 * moves.length + 200);
    timer.say('finished');
    await later(3000);
  };
  beforeEach(async () => {
    dropAnswers = false;
    cube = ganCube(4, { startCount: 250, numbersPositions: false, loses: () => dropAnswers });
    timer = ganTimer();
    [results, outcomes, notices] = [[], [], []];
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: async () => next } });
    vi.stubGlobal('localStorage', { getItem: (key: string) => (key.includes('mac') ? ADDRESS : null), setItem: () => {}, removeItem: () => {} });
    engine = new TimerEngine({
      onFinish: (result) => {
        results.push(result);
        devices.finishRecording(result.ms, {
          onTurnedTooSoon: () => outcomes.push('too soon'),
          onSolved: (recording) => outcomes.push(recording ?? 'solved'),
          onUnsolved: (isOneTurnShort) => outcomes.push(isOneTurnShort ? '+2' : 'dnf'),
        });
      },
    });
    devices = new Devices(engine, {
      onScrambled: () => engine.startInspection(performance.now()),
      onReset: () => {}, resetInspects: () => true, onNotice: (text) => notices.push(text),
    });
    devices.follow('gan-timer+cube', 'gan-timer+cube', false);
    devices.tracker.setScramble(SCRAMBLE);
    next = cube.cube;
    void devices.connect('smart-cube');
    await later(6000);
    next = timer.device;
    void devices.connect('gan-timer');
    await later(500);
    expect([devices.state.get()['smart-cube'].state, devices.state.get()['gan-timer'].state]).toEqual(['on', 'on']);
    await turn(SCRAMBLE.split(' ').flatMap((move) => (move[1] === '2' ? [move[0], move[0]] : [move])));
    expect(engine.getSnapshot().phase).toBe('inspecting');
    await later(5000);
  });

  it('gives the time of the timer with the turns, the pickup and the drop', async () => {
    await solve(SOLVE);
    expect(results).toMatchObject([{ ms: 2100, source: 'gan-timer', penalty: 0 }]);
    expect(Math.abs(results[0].inspection! - 6200)).toBeLessThan(200);
    const [{ turns, pickup }] = outcomes as Recording[];
    expect(turns.split(' ')).toHaveLength(15);
    expect(Math.abs(pickup - 400)).toBeLessThan(30);
    expect(Math.abs(Number(turns.split('@').at(-1)) - 1400)).toBeLessThan(30);
    expect(devices.tracker.status).toMatchObject({ solved: true, stage: 'scrambling', done: 0 });
  });
  it('finds a turn that got lost on the way, and one that the cube missed itself', async () => {
    await solve(SOLVE, (i) => (i === 5 ? 'lost' : 'heard'));
    expect([outcomes.length, notices.length]).toEqual([1, 0]);
    await turn(SCRAMBLE.split(' ').flatMap((move) => (move[1] === '2' ? [move[0], move[0]] : [move])));
    await solve(SOLVE, (i) => (i === 5 ? 'unnoticed' : 'heard'));
    expect([outcomes.length, notices.length]).toEqual([2, 1]);
    expect(outcomes.map((recording) => (recording as Recording).turns.split(' ').length)).toEqual([15, 15]);
  });
  it('gives +2 for one turn too few and DNF for a cube that is not solved', async () => {
    await solve(SOLVE.slice(0, -1));
    expect(outcomes).toEqual(['+2']);
    await turn([SOLVE.at(-1)!]);
    await turn(SCRAMBLE.split(' ').flatMap((move) => (move[1] === '2' ? [move[0], move[0]] : [move])));
    await solve([...SOLVE.slice(0, -4), 'R', 'U', 'F', 'L']);
    expect([outcomes, results.length]).toEqual([['+2', 'dnf'], 2]);
  });
  it('gives DNF for a turn during inspection, until a new inspection starts', async () => {
    await turn(['L']);
    await solve(["L'", ...SOLVE.slice(0)]);
    expect(outcomes).toMatchObject(['too soon', { pickup: expect.any(Number) }]);
    await turn(SCRAMBLE.split(' ').flatMap((move) => (move[1] === '2' ? [move[0], move[0]] : [move])));
    await turn(['L', "L'"], 200);
    expect(devices.tracker.status.isTurnedTooSoon).toBe(true);
    engine.cancel();
    engine.startInspection(performance.now());
    expect(devices.tracker.status.isTurnedTooSoon).toBe(false);
    await solve(SOLVE);
    expect(outcomes).toHaveLength(3);
  });
  it('gives no penalty to a cube that does not answer', async () => {
    await solve(SOLVE.slice(0, -1), undefined, () => (dropAnswers = true));
    expect([results.length, outcomes]).toEqual([1, []]);
  });
  it('saves the time alone when the cube was not used, or is out of reach', async () => {
    await solve([]);
    expect([results.length, outcomes]).toEqual([1, []]);
    cube.cube.reachable = false;
    cube.cube.drop();
    await solve([]);
    expect([results.length, outcomes]).toEqual([2, []]);
  });
  it('lets go of what another mode does not use, at once', async () => {
    devices.follow('gan-timer', 'gan-timer', false);
    await later(10);
    expect([devices.state.get()['smart-cube'].state, cube.cube.gatt.connected]).toEqual(['off', false]);
    expect(devices.state.get()['gan-timer'].state).toBe('on');
    devices.follow('smart-cube', 'smart-cube', false);
    await later(10);
    expect([devices.state.get()['gan-timer'].state, timer.device.gatt.connected]).toEqual(['off', false]);
    timer.say('running');
    expect(engine.getSnapshot().phase).not.toBe('running');
  });
  it('lets go of a timer that was still being connected when the mode changed', async () => {
    await devices.disconnect('gan-timer');
    let pick = (_: unknown) => {};
    vi.stubGlobal('navigator', { bluetooth: { requestDevice: () => new Promise((resolve) => (pick = resolve)) } });
    void devices.connect('gan-timer');
    devices.follow('keyboard', 'keyboard', false);
    pick(timer.device);
    await later(1000);
    expect([devices.state.get()['gan-timer'].state, timer.device.gatt.connected]).toEqual(['off', false]);
  });
  it('says so when the timer is lost during a solve', async () => {
    timer.say('running');
    timer.device.drop();
    await later(10);
    expect(engine.getSnapshot().phase).toBe('idle');
    expect([devices.state.get()['gan-timer'].error, notices.length]).toEqual([expect.stringContaining('Lost the connection'), 1]);
  });
});
