import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from './engine';

let results: Finished[];
let engine: TimerEngine;
let inspection = false;
const phase = () => engine.getSnapshot().phase;

beforeEach(() => {
  vi.useFakeTimers();
  results = [];
  inspection = false;
  engine = new TimerEngine({ holdMs: () => 300, inspection: () => inspection, onFinish: (r) => results.push(r) });
});

describe('holding to start', () => {
  it('times from release to the next press', () => {
    engine.contact(1000, 'keyboard');
    expect(phase()).toBe('holding');
    vi.advanceTimersByTime(300);
    expect(phase()).toBe('ready');
    engine.release(1400, 'keyboard');
    expect(phase()).toBe('running');
    engine.contact(13_740, 'keyboard');
    expect(results).toEqual([{ ms: 12_340, source: 'keyboard', penalty: 0 }]);
  });
  it('passes on the inspection time and the recording of a smart cube', () => {
    engine.startInspection(1000);
    engine.start(10_500, 'smart-cube');
    engine.deviceFinish(8000, 'smart-cube', 'R@0');
    engine.start(30_000, 'smart-cube');
    engine.deviceFinish(7000, 'smart-cube');
    expect(results).toEqual([
      { ms: 8000, source: 'smart-cube', penalty: 0, inspection: 9500, turns: 'R@0' },
      { ms: 7000, source: 'smart-cube', penalty: 0 },
    ]);
  });
  it('does not start after a short tap', () => {
    engine.contact(1000, 'keyboard');
    engine.release(1200, 'keyboard');
    expect(phase()).toBe('idle');
  });
  it('starts after a long enough hold even if a slow tab never showed "ready"', () => {
    engine.contact(1000, 'keyboard');
    engine.release(1400, 'keyboard'); // the 300 ms colour timer has not fired
    expect(phase()).toBe('running');
  });
  it('does not begin the next solve while the stopping key is still down', () => {
    engine.start(0, 'keyboard');
    engine.contact(5000, 'keyboard');
    engine.contact(5100, 'keyboard');
    expect(phase()).toBe('idle');
    engine.release(5900, 'keyboard');
    expect(phase()).toBe('idle');
    engine.contact(6000, 'keyboard');
    expect(phase()).toBe('holding');
  });
  it('lets go of a hold when the window loses focus', () => {
    engine.contact(1000, 'keyboard');
    engine.abandonHold();
    engine.release(9000, 'keyboard');
    expect(phase()).toBe('idle');
  });
});

describe('devices', () => {
  it('ignores the keyboard while a device is timing', () => {
    engine.start(0, 'smart-cube');
    engine.contact(500, 'keyboard');
    engine.start(600, 'keyboard');
    expect(engine.getSnapshot().owner).toBe('smart-cube');
    expect(results).toEqual([]);
  });
  it('lets a device take over from the keyboard', () => {
    engine.start(0, 'keyboard');
    engine.start(100, 'gan-timer');
    engine.deviceFinish(8000, 'gan-timer');
    expect(results).toEqual([{ ms: 8000, source: 'gan-timer', penalty: 0 }]);
  });
  it('saves one solve when a smart cube and a timer are used together', () => {
    engine.start(0, 'gan-timer');
    engine.start(400, 'smart-cube');
    engine.deviceFinish(9000, 'smart-cube');
    engine.deviceFinish(9700, 'gan-timer');
    expect(results).toEqual([{ ms: 9700, source: 'gan-timer', penalty: 0 }]);
  });
  it('records a finish whose start was missed', () => {
    engine.deviceFinish(9870, 'gan-timer');
    expect(results).toHaveLength(1);
  });
  it('never records an empty time', () => {
    engine.deviceFinish(0, 'gan-timer');
    engine.deviceFinish(NaN, 'gan-timer');
    expect(results).toEqual([]);
  });
});

describe('when a device does the timing', () => {
  let device: TimerEngine;
  beforeEach(() => {
    device = new TimerEngine({ inspection: () => inspection, isTimedByDevice: () => true, onFinish: (r) => results.push(r) });
  });
  it('a press starts nothing', () => {
    device.contact(0, 'keyboard');
    device.release(1000, 'keyboard');
    expect(device.getSnapshot().phase).toBe('idle');
  });
  it('a press starts inspection and the next one ends it', () => {
    inspection = true;
    const press = (at: number) => (device.contact(at, 'keyboard'), device.release(at + 100, 'keyboard'), device.getSnapshot().phase);
    expect([press(0), press(2000), press(4000)]).toEqual(['inspecting', 'idle', 'inspecting']);
    device.start(9000, 'gan-timer');
    device.deviceFinish(8000, 'gan-timer');
    expect(results).toEqual([{ ms: 8000, source: 'gan-timer', penalty: 0, inspection: 5000 }]);
  });
  it('tells of the result before the clock is seen to stop', () => {
    const order: string[] = [];
    const engine = new TimerEngine({ onFinish: () => order.push('result') });
    engine.start(0, 'gan-timer');
    engine.subscribe(() => order.push(engine.getSnapshot().phase));
    engine.deviceFinish(8000, 'gan-timer');
    expect(order).toEqual(['result', 'idle']);
  });
});

describe('inspection', () => {
  beforeEach(() => (inspection = true));
  const solveAfter = (elapsed: number) => {
    engine.contact(0, 'keyboard');
    engine.release(100, 'keyboard');
    engine.contact(elapsed - 400, 'keyboard');
    engine.release(elapsed, 'keyboard');
    engine.contact(elapsed + 9000, 'keyboard');
    engine.release(elapsed + 9100, 'keyboard');
    return results.at(-1)!.penalty;
  };
  it('begins on the first press, and the solve on the next hold', () => {
    engine.contact(1000, 'keyboard');
    expect(engine.getSnapshot()).toMatchObject({ phase: 'inspecting', inspectionAt: 1000 });
    engine.release(3000, 'keyboard'); // a long first press does not start the solve
    expect(phase()).toBe('inspecting');
    engine.contact(5000, 'keyboard');
    engine.release(5100, 'keyboard'); // too short
    expect(engine.getSnapshot()).toMatchObject({ phase: 'inspecting', inspectionAt: 1000 });
    engine.contact(6000, 'keyboard');
    engine.release(6400, 'keyboard');
    expect(phase()).toBe('running');
  });
  it('gives +2 from 15 seconds and DNF from 17', () => {
    expect([14_999, 15_000, 16_999, 17_000].map(solveAfter)).toEqual([0, 2000, 2000, 'dnf']);
  });
  it('does not carry a penalty into the next solve', () => {
    solveAfter(20_000);
    engine.deviceFinish(5000, 'gan-timer');
    expect(results.at(-1)!.penalty).toBe(0);
  });
  it('can be stopped', () => {
    engine.startInspection(0);
    engine.cancel();
    expect(phase()).toBe('idle');
  });
});

it('times nothing while it is switched off, whatever keys and devices say', () => {
  let isOff = true;
  engine = new TimerEngine({ holdMs: () => 300, inspection: () => true, isOff: () => isOff, onFinish: (r) => results.push(r) });
  engine.contact(1000, 'keyboard');
  engine.release(2000, 'keyboard');
  engine.startInspection(3000);
  engine.devicePhase('ready', 'gan-timer');
  engine.start(4000, 'smart-cube');
  engine.deviceFinish(5000, 'smart-cube', 'R@0');
  vi.advanceTimersByTime(20_000);
  expect(phase()).toBe('idle');
  expect(results).toEqual([]);
  isOff = false;
  engine.start(30_000, 'smart-cube');
  engine.deviceFinish(5000, 'smart-cube', 'R@0');
  expect(results).toHaveLength(1);
});
