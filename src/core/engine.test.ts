import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from './engine';

let results: Finished[];
let engine: TimerEngine;
const phase = () => engine.getSnapshot().phase;

beforeEach(() => {
  vi.useFakeTimers();
  results = [];
  engine = new TimerEngine({ holdMs: 300, onFinish: (r) => results.push(r) });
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
    expect(results).toEqual([{ ms: 12_340, source: 'keyboard' }]);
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
    expect(results).toEqual([{ ms: 8000, source: 'gan-timer' }]);
  });
  it('saves one solve when a smart cube and a timer are used together', () => {
    engine.start(0, 'gan-timer');
    engine.start(400, 'smart-cube');
    engine.deviceFinish(9000, 'smart-cube');
    engine.deviceFinish(9700, 'gan-timer');
    expect(results).toEqual([{ ms: 9700, source: 'gan-timer' }]);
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
