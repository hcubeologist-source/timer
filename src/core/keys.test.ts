import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TimerEngine, type Finished } from './engine';
import { KeyInput, type Key, type KeyTest } from './keys';

const press = (code: string, extra: Partial<KeyboardEvent> = {}) =>
  ({
    code, key: code === 'Space' ? ' ' : code.replace('Key', '').toLowerCase(),
    preventDefault: vi.fn(), target: null, ...extra,
  }) as unknown as KeyboardEvent;

const FOUR: Key[] = ['D', 'K', 'V', 'N'].map((label) => ({ code: `Key${label}`, label }));
let commands: string[], canStart: boolean;
let results: Finished[], engine: TimerEngine, keys: KeyInput, four: Key[] | null, tests: (KeyTest | null)[];
const phase = () => engine.getSnapshot().phase;

beforeEach(() => {
  vi.useFakeTimers();
  results = [];
  tests = [];
  commands = [];
  canStart = true;
  four = FOUR;
  engine = new TimerEngine({ onFinish: (r) => results.push(r) });
  keys = new KeyInput({
    engine, fourKeys: () => four, onTest: (t) => tests.push(t), onFourHeld: (k) => (four = k),
    canStart: () => canStart, onShortcut: (e) => commands.push(e.key) > 0,
  });
});

describe('space bar', () => {
  it('starts on release and stops on any key', () => {
    keys.down(press('Space'), 0);
    keys.up(press('Space'), 500);
    expect(phase()).toBe('running');
    keys.down(press('KeyJ'), 10_500);
    expect(results).toEqual([{ ms: 10_000, source: 'keyboard', penalty: 0 }]);
    keys.up(press('KeyJ'), 10_600);
    keys.down(press('Space'), 11_000);
    expect(phase()).toBe('holding');
  });
  it('ignores auto-repeat, and shortcuts such as Ctrl+C while timing', () => {
    keys.down(press('Space'), 0);
    keys.down(press('Space', { repeat: true }), 400);
    keys.up(press('Space'), 500);
    keys.down(press('KeyC', { ctrlKey: true }), 900);
    expect(phase()).toBe('running');
  });
  it('leaves Space alone when a button has the focus', () => {
    const button = { closest: () => ({}) } as unknown as EventTarget;
    keys.down(press('Space', { target: button }), 0);
    expect(phase()).toBe('idle');
  });
});

describe('four keys', () => {
  const holdAll = (from: number) => FOUR.forEach((k, i) => keys.down(press(k.code), from + i * 10));
  it('needs all four, starts when one lifts and stops when one lands', () => {
    FOUR.slice(0, 3).forEach((k) => keys.down(press(k.code), 0));
    expect(phase()).toBe('idle');
    keys.down(press('KeyN'), 100);
    expect(phase()).toBe('holding');
    keys.up(press('KeyD'), 600);
    FOUR.slice(1).forEach((k) => keys.up(press(k.code), 620));
    expect(phase()).toBe('running');
    keys.down(press('KeyK'), 8600);
    expect(results).toEqual([{ ms: 8000, source: 'four-key', penalty: 0 }]);
  });
  it('is ready for the next solve after stopping with all four', () => {
    holdAll(0);
    FOUR.forEach((k) => keys.up(press(k.code), 600));
    holdAll(5000);
    expect(results).toHaveLength(1);
    FOUR.forEach((k) => keys.up(press(k.code), 5600));
    expect(phase()).toBe('idle');
    holdAll(7000);
    expect(phase()).toBe('holding');
  });
});

it('the key test reports what the keyboard can do without starting the timer', () => {
  keys.startTest();
  ['KeyA', 'KeyS', 'KeyL'].forEach((c) => keys.down(press(c), 0));
  expect(tests.at(-1)).toMatchObject({ most: 3 });
  keys.up(press('KeyS'), 10);
  expect(tests.at(-1)?.held).toHaveLength(2);
  expect(tests.at(-1)?.most).toBe(3);
  keys.down(press('KeyS'), 20);
  keys.down(press('Semicolon', { key: ';' }), 30);
  expect(four!.map((k) => k.label).sort()).toEqual([';', 'A', 'L', 'S']);
  expect(phase()).toBe('idle');
});

describe('single-key commands', () => {
  it('run only when no solve is going on and the hands have settled', () => {
    keys.down(press('KeyP'), 0);
    keys.down(press('Space'), 1000);
    keys.down(press('KeyP'), 1100);
    keys.up(press('Space'), 1500);
    keys.down(press('KeyJ'), 9000); // stops the clock
    keys.down(press('KeyP'), 9100); // the rest of the hand
    keys.down(press('KeyE'), 9800);
    expect(results).toHaveLength(1);
    expect(commands).toEqual(['p', 'e']);
  });
  it('still work where the timer is switched off', () => {
    canStart = false;
    keys.down(press('Space'), 0);
    keys.down(press('KeyE'), 10);
    expect(phase()).toBe('idle');
    expect(commands).toEqual(['e']);
  });
});
