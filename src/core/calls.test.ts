import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { watchInspection } from './calls';
import { TimerEngine } from './engine';
import type { Settings } from './settings';

describe('the calls at 8 and 12 seconds', () => {
  let engine: TimerEngine, heard: string[], kind: Settings['calls'];
  /** A voice takes a second to begin, as some do. */
  const speech = {
    waiting: [] as ReturnType<typeof setTimeout>[],
    getVoices: () => [],
    speak: ({ text }: { text: string }) => void speech.waiting.push(setTimeout(() => heard.push(text), 1000)),
    cancel: () => speech.waiting.splice(0).forEach(clearTimeout),
  };
  const later = (ms: number) => vi.advanceTimersByTime(ms);
  const inspect = () => engine.startInspection(performance.now());
  const start = () => engine.start(performance.now(), 'gan-timer');
  beforeEach(() => {
    vi.useFakeTimers();
    [heard, kind] = [[], 'voice'];
    vi.stubGlobal('window', Object.assign(globalThis, { speechSynthesis: speech }));
    vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} });
    engine = new TimerEngine({ onFinish: () => {} });
    watchInspection(engine, () => kind, () => window);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('are heard during inspection', () => {
    inspect();
    later(13_500);
    expect(heard).toEqual(['8 seconds', '12 seconds']);
  });
  it('are not heard once the solve has started', () => {
    inspect();
    later(5000);
    start();
    later(20_000);
    expect(heard).toEqual([]);
  });
  it('stop halfway when the solve starts just after 8 seconds', () => {
    inspect();
    later(8400);
    start();
    later(20_000);
    expect(heard).toEqual([]);
  });
  it('wait a moment while hands are on the timer, since it may have started already', () => {
    const speak = vi.spyOn(speech, 'speak');
    inspect();
    later(7000);
    engine.devicePhase('ready', 'gan-timer');
    later(1150);
    start(); // at 7.95 s by its own clock
    later(20_000);
    expect(speak).not.toHaveBeenCalled();
  });
  it('still come while the hands rest on the timer', () => {
    inspect();
    engine.devicePhase('ready', 'gan-timer');
    later(13_500);
    expect(heard).toEqual(['8 seconds', '12 seconds']);
  });
  it('can be off while inspection is on', () => {
    kind = 'off';
    inspect();
    later(13_500);
    expect([heard, engine.getSnapshot().phase]).toEqual([[], 'inspecting']);
  });
});
