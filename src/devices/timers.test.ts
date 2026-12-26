import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from '../core/engine';
import { connectBluetoothTimer } from './bluetoothTimer';
import { GAN_TIMER_SERVICE } from './ganTimer';
import { crc16modbus, encodeMessage, guessAddress, helloData, MessageReader, QIYI_SERVICE, readReport, repeatFilter } from './qiyiTimer';
import { Characteristic, Cube } from './simulatedCube';
import { TimerSession, type TimerEvent, type TimerState } from './timerSession';

describe('TimerSession', () => {
  let results: Finished[], engine: TimerEngine, session: TimerSession, time: number, resets: number;
  const phase = () => engine.getSnapshot().phase;
  const send = (state: TimerState, after = 1000, ms?: number) => {
    time += after;
    session.handle({ state, ms });
  };
  beforeEach(() => {
    results = [];
    time = 0;
    resets = 0;
    engine = new TimerEngine({ onFinish: (r) => results.push(r) });
    session = new TimerSession(engine, 'qiyi-timer', { now: () => time, onReset: () => resets++ });
  });

  it('follows hands on, ready, running and stopped', () => {
    const phases = (['hands on', 'ready', 'running'] as const).map((state) => {
      session.handle({ state });
      return engine.getSnapshot().phase;
    });
    expect(phases).toEqual(['holding', 'ready', 'running']);
    session.handle({ state: 'stopped', ms: 9876 });
    session.handle({ state: 'finished' });
    expect(results).toEqual([{ ms: 9876, source: 'qiyi-timer', penalty: 0 }]);
  });
  it('counts a solve once when the timer reports it twice', () => {
    session.handle({ state: 'running' });
    session.handle({ state: 'stopped', ms: 9876 });
    session.handle({ state: 'stopped', ms: 9876 });
    expect(results).toHaveLength(1);
  });
  it('counts two separate solves with the same time', () => {
    for (let i = 0; i < 2; i++) {
      session.handle({ state: 'running' });
      session.handle({ state: 'stopped', ms: 9876 });
    }
    expect(results).toHaveLength(2);
  });

  describe('the reset button', () => {
    const connect = (idleIsReset: boolean, inspects = true) => {
      session = new TimerSession(engine, idleIsReset ? 'gan-timer' : 'qiyi-timer', {
        now: () => time,
        onReset: () => resets++,
        idleIsReset: () => idleIsReset,
        resetInspects: () => inspects,
      });
    };
    beforeEach(() => connect(true));

    it('clears the display, then starts inspection, then stops it', () => {
      send('running');
      send('stopped', 8000, 8000);
      send('idle', 2000);
      expect([phase(), resets]).toEqual(['idle', 1]);
      send('idle', 3000);
      expect(phase()).toBe('inspecting');
      send('idle', 2000);
      expect(phase()).toBe('idle');
      send('idle', 4000);
      expect(phase()).toBe('inspecting');
    });
    it('works at once when the timer says it is at zero', () => {
      session.setDisplay(0);
      send('idle');
      expect(phase()).toBe('inspecting');
    });
    it('leads into a solve, with the penalty when inspection ran over', () => {
      session.setDisplay(0);
      send('idle');
      send('hands on', 14_000);
      send('ready', 600);
      expect(engine.getSnapshot().inspectionAt).toBe(1000);
      send('running', 900);
      send('stopped', 7000, 7000);
      expect(results).toEqual([{ ms: 7000, source: 'gan-timer', penalty: 2000, inspection: 15_500 }]);
    });
    it('is not mixed up with hands that lift too early', () => {
      session.setDisplay(0);
      send('hands on');
      send('hands off', 200);
      send('idle', 100);
      expect(phase()).toBe('idle');
      send('idle', 5000);
      expect(phase()).toBe('inspecting');
      send('hands on', 3000);
      send('hands off', 200);
      send('idle', 100);
      expect(phase()).toBe('inspecting'); // inspection carries on
    });
    it('counts one press that is reported twice as one', () => {
      session.setDisplay(0);
      send('idle');
      send('idle', 300);
      expect(phase()).toBe('inspecting');
    });
    it('can be turned off, and still clears the display', () => {
      connect(true, false);
      send('running');
      send('stopped', 8000, 8000);
      send('idle', 2000);
      send('idle', 3000);
      expect([phase(), resets]).toEqual(['idle', 1]);
    });

    it('is left alone on a timer that says "idle" every second by itself, as a real QiYi adapter does', () => {
      connect(false);
      const beat = () => new Set(Array.from({ length: 30 }, () => (send('idle', 1150), phase())));
      expect(beat()).toEqual(new Set(['idle']));
      send('running');
      send('stopped', 9000, 9000);
      expect(beat()).toEqual(new Set(['idle']));
      expect([results.length, resets]).toEqual([1, 0]);
      engine.startInspection(time);
      expect(beat()).toEqual(new Set(['inspecting']));
      send('hands on');
      send('ready', 600);
      send('idle', 300); // let go too early
      expect(phase()).toBe('inspecting');
      send('running', 5000);
      send('stopped', 8000, 8000);
      expect(results.at(-1)).toMatchObject({ ms: 8000, source: 'qiyi-timer', penalty: 'dnf' });
    });
  });
});

describe('QiYi messages', () => {
  const read = (packets: Uint8Array[]) => {
    const reader = new MessageReader();
    return packets.map((p) => reader.read(p)).find(Boolean) ?? null;
  };

  it('uses the standard Modbus checksum', () => {
    expect(crc16modbus([...'123456789'].map((c) => c.charCodeAt(0)))).toBe(0x4b37);
  });
  it('reads back a message that spans several packets', () => {
    const data = Array.from({ length: 40 }, (_, i) => i);
    const packets = encodeMessage(7, 3, 0x1003, data);
    expect(packets.length).toBeGreaterThan(1);
    expect(read(packets)).toEqual({ send: 7, ack: 3, command: 0x1003, data });
  });
  it('rejects damaged packets and recovers on the next message', () => {
    const reader = new MessageReader();
    const [bad] = encodeMessage(1, 0, 1, [1]);
    bad[8] ^= 0xff;
    expect(reader.read(bad)).toBeNull();
    const [good] = encodeMessage(2, 0, 1, [1]);
    expect(reader.read(good)?.send).toBe(2);
  });
  it('understands a finished solve and a status change', () => {
    const record = [1, 1, 0, 12, 0, 0, 0, 0, 0, 0, 0x30, 0x34, 0, 0, 0, 0];
    expect(readReport(record)).toEqual({ event: { state: 'stopped', ms: 12_340 }, acknowledge: true });
    expect(readReport([4, 4, 0, 5, 3, 0, 0, 0, 0])?.event.state).toBe('running');
    expect(readReport([9, 9])).toBeNull();
  });
  it('leaves out a message that is sent again, but not a second press', () => {
    const isRepeat = repeatFilter();
    const idle = (send: number) => ({ send, ack: 0, command: 0x1003, data: [4, 4, 0, 5, 0, 0, 0, 0, 0] });
    expect([1, 2, 2, 2, 3].map((n) => isRepeat(idle(n)))).toEqual([false, false, true, true, false]);
    const neverCounts = repeatFilter();
    expect([0, 0, 0].map((n) => neverCounts(idle(n)))).toEqual([false, false, false]);
  });
  it('works out the address from the device name', () => {
    expect(guessAddress('QY-Adapter-1A2B')).toBe('CC:A8:00:00:1A:2B');
    expect(guessAddress('QY-Timer-V2-00FF')).toBe('CC:A1:00:00:00:FF');
    expect(guessAddress('QY-Timer')).toBeNull();
    expect(helloData('QY-Adapter-1A2B', 'CC:A8:00:00:1A:2B').slice(-6)).toEqual([0x2b, 0x1a, 0, 0, 0xa8, 0xcc]);
  });
});

describe('connecting a Bluetooth timer', () => {
  const pick = (device: Cube) => {
    const requestDevice = vi.fn(async (_options: RequestDeviceOptions) => device);
    vi.stubGlobal('navigator', { bluetooth: { requestDevice } });
    return requestDevice;
  };
  const connect = async (device: Cube, showAll = false) => {
    const events: TimerEvent[] = [];
    const notes: string[] = [];
    const connection = await connectBluetoothTimer((event) => events.push(event), async () => null, (text) => notes.push(text), showAll);
    expect(device.gatt.connected).toBe(true);
    return { connection, events, notes };
  };
  const status = (state: number, ms: number) => encodeMessage(1, 1, 0x1003, [4, 4, 0, 5, state, ...[24, 16, 8, 0].map((shift) => (ms >> shift) & 255)]);
  afterEach(() => void vi.unstubAllGlobals());

  it('talks to a QiYi adapter, whose idle reports mean nothing', async () => {
    const read = new Characteristic('00000002-0000-1001-8001-00805f9b07d0');
    const hello: number[][] = [];
    const write = Object.assign(new Characteristic('00000001-0000-1001-8001-00805f9b07d0'), { writeValue: async (bytes: Uint8Array) => void hello.push([...bytes]) });
    const device = new Cube('QY-Adapter-A-12AB', QIYI_SERVICE, [write, read]);
    pick(device);
    const { connection, events } = await connect(device);
    expect([connection.idleIsReset, connection.name, hello.length]).toEqual([false, 'QY-Adapter-A-12AB', 2]);
    status(3, 4).forEach((packet) => read.send(packet));
    expect(events).toEqual([{ state: 'running', ms: 4, raw: expect.any(String) }]);
  });
  it("talks to any timer that works like GAN's, whatever its name", async () => {
    const time = new Characteristic('0000fff2-0000-1000-8000-00805f9b34fb');
    time.onRead = () => Array(16).fill(0);
    const state = new Characteristic('0000fff5-0000-1000-8000-00805f9b34fb');
    const device = new Cube('Some other timer', GAN_TIMER_SERVICE, [time, state]);
    const request = pick(device);
    const { connection } = await connect(device, true);
    expect(request.mock.calls[0][0]).toMatchObject({ acceptAllDevices: true });
    expect([connection.idleIsReset, connection.name, connection.display]).toEqual([true, 'Some other timer', 0]);
  });
  it('says so, and lets go, when a device is no timer it knows', async () => {
    const device = new Cube('Headphones', '0000180f-0000-1000-8000-00805f9b34fb', []);
    pick(device);
    await expect(connect(device)).rejects.toThrow('Headphones does not talk like a GAN or QiYi timer');
    expect(device.gatt.connected).toBe(false);
  });
});
