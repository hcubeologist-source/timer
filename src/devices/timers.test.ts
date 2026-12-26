import { beforeEach, describe, expect, it } from 'vitest';
import { TimerEngine, type Finished } from '../core/engine';
import { crc16modbus, encodeMessage, guessAddress, helloData, MessageReader, readReport, repeatFilter } from './qiyiTimer';
import { TimerSession, type TimerState } from './timerSession';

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
    const connect = (idleMeans: 'reset' | 'unsure', inspects = true) => {
      session = new TimerSession(engine, idleMeans === 'reset' ? 'gan-timer' : 'qiyi-timer', {
        now: () => time,
        onReset: () => resets++,
        idleMeans,
        resetInspects: () => inspects,
      });
    };
    beforeEach(() => connect('reset'));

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
      connect('reset', false);
      send('running');
      send('stopped', 8000, 8000);
      send('idle', 2000);
      send('idle', 3000);
      expect([phase(), resets]).toEqual(['idle', 1]);
    });

    describe('on a QiYi, which also sends "idle" unasked', () => {
      const phasesOver = (gaps: number[]) => new Set(gaps.map((gap) => (send('idle', gap), phase())));
      beforeEach(() => connect('unsure'));

      it.each([
        ['every second', Array(60).fill(1000)],
        ['every five seconds', Array(20).fill(5000)],
        ['at an uneven pace', Array.from({ length: 80 }, (_, i) => 200 + ((i * 7919) % 6000))],
      ])('never starts or stops inspection by itself when it repeats "idle" %s', (_, gaps) => {
        expect(phasesOver(gaps)).toEqual(new Set(['idle']));
        send('running');
        send('stopped', 9000, 9000);
        expect(phasesOver(gaps)).toEqual(new Set(['idle']));
      });
      it('leaves inspection started with the keyboard alone', () => {
        phasesOver(Array(10).fill(1000));
        engine.startInspection(time);
        expect(phasesOver(Array(10).fill(1000))).toEqual(new Set(['inspecting']));
      });
      it('follows the button once the timer has been quiet at zero', () => {
        send('running');
        send('stopped', 9000, 9000);
        send('idle', 2000);
        expect([phase(), resets]).toEqual(['idle', 1]);
        send('idle', 25_000); // after scrambling
        expect(phase()).toBe('inspecting');
        send('idle', 1500); // the same press, sent again
        expect(phase()).toBe('inspecting');
        send('idle', 6000);
        expect(phase()).toBe('idle');
        send('idle', 5000);
        expect(phase()).toBe('inspecting');
      });
      it('soon stops believing a timer with a slow, even beat', () => {
        phasesOver(Array(6).fill(12_000));
        expect(phasesOver(Array(20).fill(12_000))).toEqual(new Set(['idle']));
      });

      describe('that repeats it about once a second, like the one in the log from a real adapter', () => {
        const BEAT = 1150;
        // Never quite even: up to 80 ms late, in an order that is the same on every run.
        const delay = (i: number) => (i * 7919) % 81;
        let beats: number;
        const waitForBeats = (count: number) => {
          const phases = new Set<string>();
          for (let i = 0; i < count; i++) {
            const at = ++beats * BEAT + delay(beats);
            send('idle', at - time);
            phases.add(phase());
          }
          return [...phases];
        };
        /** An extra report, some way into the current beat. The beat itself carries on as before. */
        const press = (into: number) => send('idle', beats * BEAT + into - time);
        beforeEach(() => {
          beats = 0;
          waitForBeats(8);
        });

        it('starts nothing by itself, however long it waits', () => {
          expect(waitForBeats(2000)).toEqual(['idle']);
          engine.startInspection(time);
          expect(waitForBeats(2000)).toEqual(['inspecting']);
        });
        it.each([90, 200, 400, 600, 800, 900])('starts and stops inspection with a press %i ms into the beat', (into) => {
          press(into);
          expect(phase()).toBe('inspecting');
          expect(waitForBeats(6)).toEqual(['inspecting']);
          press(into);
          expect(phase()).toBe('idle');
          expect(waitForBeats(6)).toEqual(['idle']);
        });
        it.each([950, 1050, 1140])('notices a press just before the next beat (%i ms) once that beat arrives', (into) => {
          press(into);
          waitForBeats(1);
          expect(phase()).toBe('inspecting');
          expect(waitForBeats(6)).toEqual(['inspecting']);
        });
        it('counts a press that is reported several times as one', () => {
          press(400);
          press(420);
          press(700);
          expect(phase()).toBe('inspecting');
        });
        it('keeps up when the beat starts over at a press', () => {
          const beatFromHere = (count: number) => Array.from({ length: count }, () => (send('idle', BEAT), phase()));
          press(500);
          expect(new Set(beatFromHere(6))).toEqual(new Set(['inspecting']));
          send('idle', 500);
          expect(phase()).toBe('idle');
          expect(new Set(beatFromHere(6))).toEqual(new Set(['idle']));
        });
        it('is not fooled by reports that Bluetooth held back and delivered together', () => {
          for (const held of [2, 3, 5]) {
            beats += held; // all of them arrive when the last one was due
            send('idle', beats * BEAT + 40 - time);
            for (let i = 1; i < held; i++) {
              send('idle', 3);
              expect(phase()).toBe('idle');
            }
            expect(waitForBeats(8)).toEqual(['idle']);
          }
        });
        it('is not fooled by reports that never arrive', () => {
          for (const lost of [1, 2, 7]) {
            beats += lost;
            expect(waitForBeats(8)).toEqual(['idle']);
          }
        });
        it('after a solve, clears the display first and waits for the next press', () => {
          resets = 0;
          send('running');
          send('stopped', 737, 737);
          beats = Math.ceil(time / BEAT);
          send('idle', 300); // the press that clears it, away from the beat
          expect([phase(), resets]).toEqual(['idle', 1]);
          expect(waitForBeats(8)).toEqual(['idle']);
          press(500);
          expect(phase()).toBe('inspecting');
          expect(resets).toBe(1);
        });
        it('goes from inspection into the solve', () => {
          press(300);
          waitForBeats(12);
          send('running', 500, 4);
          send('stopped', 9000, 9000);
          expect(results).toEqual([{ ms: 9000, source: 'qiyi-timer', penalty: 0, inspection: expect.any(Number) }]);
        });
      });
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
