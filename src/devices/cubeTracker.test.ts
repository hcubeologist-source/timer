import { beforeEach, describe, expect, it } from 'vitest';
import type { SmartCubeEvent } from 'smartcube-web-bluetooth';
import { CubeTracker, faceletsAfter, solveDuration } from './cubeTracker';

const SOLVED = 'UUUUUUUUURRRRRRRRRFFFFFFFFFDDDDDDDDDLLLLLLLLLBBBBBBBBB';
const move = (name: string, t: number, serial?: number): SmartCubeEvent => ({
  type: 'MOVE', timestamp: t, move: name, face: 'URFDLB'.indexOf(name[0]),
  direction: name.endsWith("'") ? 1 : 0, localTimestamp: t, cubeTimestamp: t, serial,
});

describe('faceletsAfter', () => {
  it('matches the reference state published with the driver for F R', () => {
    expect(faceletsAfter('F R')).toBe('UUFUUFLLFUUURRRRRRFFRFFDFFDRRBDDBDDBLLDLLDLLDLBBUBBUBB');
  });
  it('knows double and reversed turns', () => {
    expect(faceletsAfter("R2 R2 U U' L2' L2")).toBe(SOLVED);
    expect(faceletsAfter("R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'")).toBe(SOLVED);
  });
  it('refuses moves a smart cube cannot report', () => expect(() => faceletsAfter('Rw')).toThrow());
});

describe('CubeTracker', () => {
  let started: number[], solved: number[], tracker: CubeTracker;
  const play = (names: string, from: number, step = 100) =>
    names.split(' ').forEach((n, i) => tracker.handle(move(n, from + i * step)));
  beforeEach(() => {
    started = [];
    solved = [];
    tracker = new CubeTracker({
      onStart: (t) => started.push(t), onSolved: (ms) => solved.push(ms), onChange: () => {},
    });
  });

  it('waits for the scramble, starts on the next turn and stops when solved', () => {
    tracker.setScramble("R U2 F'");
    play('R U U', 0);
    expect(tracker.stage).toBe('waiting for scramble');
    play("F'", 300);
    expect(tracker.stage).toBe('scrambled');
    play("F U U R'", 5000, 1000);
    expect(started).toEqual([5000]);
    expect(solved).toEqual([3000]);
    expect(tracker.stage).toBe('waiting for scramble');
  });
  it('does not start from a wrong scramble', () => {
    tracker.setScramble('R U');
    play('U R', 0);
    play("R'", 900);
    expect(started).toEqual([]);
  });
  it('can start from any scramble when asked', () => {
    play('L D', 0);
    tracker.arm();
    play("D' L'", 2000, 500);
    expect(solved).toEqual([500]);
  });
  it('ignores an out-of-date state report but accepts a current one', () => {
    tracker.handle(move('R', 0, 7));
    tracker.handle({ type: 'FACELETS', timestamp: 1, serial: 6, facelets: SOLVED });
    expect(tracker.isSolved).toBe(false);
    tracker.handle({ type: 'FACELETS', timestamp: 2, serial: 7, facelets: SOLVED });
    expect(tracker.isSolved).toBe(true);
  });
});

describe('solveDuration', () => {
  const at = (local: number | null, cube: number | null) =>
    ({ face: 0, direction: 0, move: 'U', localTimestamp: local, cubeTimestamp: cube });
  it('corrects a cube clock that runs 2% fast', () => {
    const moves = Array.from({ length: 50 }, (_, i) => at(i * 200, Math.round(i * 204)));
    expect(Math.abs(solveDuration(moves) - 9800)).toBeLessThanOrEqual(2);
  });
  it('smooths late Bluetooth delivery', () => {
    const late = (i: number) => (i === 49 ? 120 : 0);
    const moves = Array.from({ length: 50 }, (_, i) => at(i * 200 + late(i), i * 200));
    expect(Math.abs(solveDuration(moves) - 9800)).toBeLessThan(30);
  });
  it('falls back to the computer when the cube has no usable clock', () => {
    expect(solveDuration([at(100, null), at(null, null), at(1600, null)])).toBe(1500);
    expect(solveDuration([at(0, 0), at(5000, 60_000), at(10_000, 60_001)])).toBe(10_000);
  });
});
