import { beforeEach, describe, expect, it } from 'vitest';
import type { SmartCubeEvent } from 'smartcube-web-bluetooth';
import { combine, CubieCube, faceletsAfter, fromFacelets, invert, scramblePaths, SOLVED_FACELET } from './cubeState';
import { CubeTracker, solveDuration, turnTimes, type CubeChange, type CubeStatus } from './cubeTracker';

const move = (name: string, t: number, serial?: number): SmartCubeEvent => ({
  type: 'MOVE', timestamp: t, move: name, face: 'URFDLB'.indexOf(name[0]),
  direction: name.endsWith("'") ? 1 : 0, localTimestamp: t, cubeTimestamp: t, serial,
});
const report = (facelets: string, serial?: number): SmartCubeEvent => ({ type: 'FACELETS', timestamp: 0, facelets, serial });

describe('cube positions', () => {
  it('matches the reference state published with the driver for F R', () => {
    expect(faceletsAfter('F R')).toBe('UUFUUFLLFUUURRRRRRFFRFFDFFDRRBDDBDDBLLDLLDLLDLBBUBBUBB');
  });
  it('knows double and reversed turns', () => {
    expect(faceletsAfter("R2 R2 U U' L2' L2")).toBe(SOLVED_FACELET);
    expect(faceletsAfter("R U R' U' R U R' U' R U R' U' R U R' U' R U R' U' R U R' U'")).toBe(SOLVED_FACELET);
  });
  it('can be inverted', () => {
    const cube = fromFacelets(faceletsAfter("R U2 F' L D B'"))!;
    expect(combine(invert(cube), cube).toFaceCube()).toBe(new CubieCube().toFaceCube());
  });
  it('knows the scramble in all 24 holds', () => {
    const paths = scramblePaths("R U2 F'");
    expect(new Set(paths.map((path) => [...path].find(([, done]) => done === 3)![0]))).toHaveProperty('size', 24);
    expect(paths.some((path) => path.get(faceletsAfter("F U2 L'")) === 3)).toBe(true); // another face in front
    expect(paths[0].get(faceletsAfter("R U'"))).toBe(1); // half of U2, turned the other way
    expect(scramblePaths('R L U')[0].get(faceletsAfter('L'))).toBe(0); // opposite faces, other order
  });
});

describe('CubeTracker', () => {
  let started: number[], solved: number[], recorded: (string | undefined)[], unseen: number, startedUnseen: number, scrambled: number, status: CubeStatus, changes: CubeChange[];
  let tracker: CubeTracker;
  const play = (names: string, from: number, step = 100) =>
    names.split(' ').forEach((n, i) => tracker.handle(move(n, from + i * step)));
  beforeEach(() => {
    started = [];
    solved = [];
    recorded = [];
    unseen = startedUnseen = 0;
    changes = [];
    scrambled = 0;
    tracker = new CubeTracker({
      onStart: (t) => started.push(t), onSolved: (ms, turns) => (solved.push(ms), recorded.push(turns)), onScrambled: () => scrambled++,
      onSolvedUnseen: () => unseen++, onStartedUnseen: () => startedUnseen++,
      onStatus: (s) => (status = s), onCube: (c) => changes.push(c),
    });
    tracker.connect(null);
  });

  describe('when the connection is lost and found again', () => {
    beforeEach(() => {
      tracker.setScramble("R U2 F'");
      play("R U U F'", 0);
    });
    const solving = () => {
      play('F', 5000);
      tracker.resume();
    };
    it('carries on with the solve, including turns made meanwhile', () => {
      solving();
      tracker.handle(report(faceletsAfter('R U')));
      play("U' R'", 9000, 500);
      expect([solved, unseen]).toEqual([[4500], 0]);
      expect(recorded).toEqual([undefined]); // one turn is missing, so there is nothing to play back
    });
    it('does not trust a cube clock that started over', () => {
      play('F U', 5000, 1000);
      tracker.resume();
      tracker.handle(report(faceletsAfter('R U')));
      const restarted = (name: string, t: number, cubeTimestamp: number) => ({ ...move(name, t), cubeTimestamp }) as SmartCubeEvent;
      tracker.handle(restarted("U'", 8000, 0));
      tracker.handle(restarted("R'", 8200, 200));
      expect(solved).toEqual([3200]);
    });
    it('does not make up a time for a solve that ended meanwhile', () => {
      solving();
      tracker.handle(report(SOLVED_FACELET));
      expect([solved, unseen]).toEqual([[], 1]);
      expect(status.stage).toBe('scrambling');
    });
    it('asks for help if the solve began meanwhile, since nobody knows when', () => {
      tracker.resume();
      tracker.handle(report(faceletsAfter("R U2 F' R")));
      expect([started, status.stage, startedUnseen]).toEqual([[], 'unsolved', 1]);
      tracker.handle(report(faceletsAfter("R U2 F' R D")));
      expect(startedUnseen).toBe(1);
    });
    it('changes nothing if the cube was left alone', () => {
      tracker.resume();
      tracker.handle(report(faceletsAfter("R U2 F'")));
      expect(status.stage).toBe('scrambled');
      expect(scrambled).toBe(1);
      play('F', 7000);
      expect([started, startedUnseen]).toEqual([[7000], 0]);
    });
  });

  it('records every turn of the solve with its time, on the same clock as the result', () => {
    tracker.setScramble("R U2 F'");
    play("R U U F'", 0);
    play('F', 5000);
    play("D D' U U", 5600, 150);
    play("R'", 6400);
    expect(solved).toEqual([1400]);
    expect(recorded).toEqual(["F@0 D@600 D'@750 U@900 U@1050 R'@1400"]);
  });

  it('records nothing for a cube that had to be told it was solved', () => {
    tracker.setScramble("R U2 F'");
    play("R U U F'", 0);
    play('F U', 5000);
    tracker.markSolved();
    expect(solved).toEqual([100]);
    expect(recorded).toEqual([undefined]);
  });

  it('goes from scramble to inspection to solve to solved without a button', () => {
    tracker.setScramble("R U2 F'");
    expect(status).toMatchObject({ stage: 'scrambling', done: 0, solved: true });
    play('R U U', 0);
    expect(status).toMatchObject({ stage: 'scrambling', done: 2 });
    play("F'", 300);
    expect(status.stage).toBe('scrambled');
    expect(scrambled).toBe(1);
    play("F U U R'", 5000, 1000);
    expect(started).toEqual([5000]);
    expect(solved).toEqual([3000]);
    expect(changes.filter((c) => c.type === 'turn')).toHaveLength(8);
  });

  it('works when the scramble is done with another colour on top', () => {
    tracker.setScramble("R U2 F'");
    play("F U U L'", 0);
    expect(status.stage).toBe('scrambled');
    play("L U U F'", 1000);
    // From now on that hold is expected from the first turn.
    play('F', 2000);
    expect(status).toMatchObject({ done: 1, undo: [] });
  });

  it('says how to undo a wrong turn', () => {
    tracker.setScramble("R U F");
    play('R D L L', 0);
    expect(status).toMatchObject({ stage: 'scrambling', done: 1, undo: ['L2', "D'"] });
    play('L L', 500);
    expect(status.undo).toEqual(["D'"]);
    play("D'", 800);
    expect(status).toMatchObject({ done: 1, undo: [] });
  });

  // The fault reported on a real cube: its own count was wrong, so it never looked solved.
  it('stops when solved even if the cube keeps repeating a wrong count', () => {
    const wrong = "L2 D B'";
    let made = '';
    const turnAndReport = (name: string, t: number) => {
      made += ` ${name}`;
      tracker.handle(move(name, t));
      tracker.handle(report(faceletsAfter(wrong + made)));
    };
    tracker.handle(report(faceletsAfter(wrong)));
    tracker.setScramble('R U');
    expect(status).toMatchObject({ stage: 'unsolved', solved: false });
    const claim = tracker.markSolved();
    expect(status).toMatchObject({ stage: 'scrambling', solved: true });
    ['R', 'U'].forEach((m, i) => turnAndReport(m, i * 100));
    expect(status.stage).toBe('scrambled');
    ["U'", "R'"].forEach((m, i) => turnAndReport(m, 3000 + i * 1500));
    expect(solved).toEqual([1500]);

    // The correction is remembered the next time the same cube connects.
    tracker.connect(claim);
    tracker.handle(report(claim));
    expect(status.solved).toBe(true);
  });

  it('drops the correction once the cube itself has been reset', () => {
    tracker.handle(report(faceletsAfter('R')));
    tracker.markSolved();
    tracker.handle(report(SOLVED_FACELET));
    expect(tracker.status.solved).toBe(true);
    play('U', 0);
    expect(tracker.facelets).toBe(faceletsAfter('U'));
  });

  it('finishes when a missed turn is found by asking the cube', () => {
    tracker.setScramble('R U');
    ['R', 'U'].forEach((m, i) => tracker.handle(move(m, i, i + 1)));
    tracker.handle(move("U'", 1000, 3));
    // R' at 2000 never arrives as a turn. The cube reports its position instead, then sends the turn late.
    tracker.handle(report(SOLVED_FACELET, 4));
    expect(solved).toHaveLength(1);
    tracker.setScramble('F');
    tracker.handle(move("R'", 2000, 4));
    expect(tracker.status.solved).toBe(true);
  });

  it('ignores a report that is older than the latest turn', () => {
    tracker.handle(move('R', 0, 7));
    tracker.handle(report(SOLVED_FACELET, 6));
    expect(tracker.status.solved).toBe(false);
    tracker.handle(report(SOLVED_FACELET, 7));
    expect(tracker.status.solved).toBe(true);
  });

  it('can start from any scramble, and can be told the cube is solved to finish', () => {
    tracker.setScramble('R U');
    play("L D'", 0);
    tracker.arm();
    tracker.arm();
    expect(scrambled).toBe(1);
    play("D L", 2000, 500);
    expect(solved).toEqual([]);
    tracker.markSolved();
    expect(solved).toEqual([500]);
  });

  it('shows but does not follow the cube when there is no scramble for it', () => {
    tracker.setScramble(null);
    play("R U U' R'", 0);
    expect(status.stage).toBe('free');
    expect(started).toEqual([]);
  });
});

describe('turnTimes', () => {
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
  it('puts a turn that was fetched late between its neighbours', () => {
    const times = turnTimes([at(0, 0), at(200, 200), at(null, null), at(600, 600), at(800, 800)]);
    expect(times[2]).toBeGreaterThanOrEqual(times[1]);
    expect(times[2]).toBeLessThanOrEqual(times[3]);
    expect(turnTimes([at(100, null), at(null, null), at(1600, null)])).toEqual([0, 0, 1500]);
  });
  it('falls back to the computer when the cube has no usable clock', () => {
    expect(solveDuration([at(100, null), at(null, null), at(1600, null)])).toBe(1500);
    expect(solveDuration([at(0, 0), at(5000, 60_000), at(10_000, 60_001)])).toBe(10_000);
  });
});
