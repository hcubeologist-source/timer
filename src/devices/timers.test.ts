import { beforeEach, describe, expect, it } from 'vitest';
import { TimerEngine, type Finished } from '../core/engine';
import { crc16modbus, encodeMessage, guessAddress, helloData, MessageReader, readReport } from './qiyiTimer';
import { TimerSession } from './timerSession';

describe('TimerSession', () => {
  let results: Finished[], engine: TimerEngine, session: TimerSession;
  beforeEach(() => {
    results = [];
    engine = new TimerEngine({ onFinish: (r) => results.push(r) });
    session = new TimerSession(engine, 'qiyi-timer', () => 1000);
  });

  it('follows hands on, ready, running and stopped', () => {
    const phases = (['hands on', 'ready', 'running'] as const).map((state) => {
      session.handle({ state });
      return engine.getSnapshot().phase;
    });
    expect(phases).toEqual(['holding', 'ready', 'running']);
    session.handle({ state: 'stopped', ms: 9876 });
    session.handle({ state: 'finished' });
    expect(results).toEqual([{ ms: 9876, source: 'qiyi-timer' }]);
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
  it('works out the address from the device name', () => {
    expect(guessAddress('QY-Adapter-1A2B')).toBe('CC:A8:00:00:1A:2B');
    expect(guessAddress('QY-Timer-V2-00FF')).toBe('CC:A1:00:00:00:FF');
    expect(guessAddress('QY-Timer')).toBeNull();
    expect(helloData('QY-Adapter-1A2B', 'CC:A8:00:00:1A:2B').slice(-6)).toEqual([0x2b, 0x1a, 0, 0, 0xa8, 0xcc]);
  });
});
