import { beforeEach, describe, expect, it } from 'vitest';
import type { SmartCubeEvent } from 'smartcube-web-bluetooth';
import { movesTo } from '../core/quickSolvers';
import { combine, CubieCube, faceletsAfter, fromFacelets, invert, scramblePaths, SOLVED_FACELET } from './cubeState';
import { CubeTracker, solveDuration, turnTimes, type CubeChange, type CubeStatus, type Recording } from './cubeTracker';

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
    expect(new Set(paths.map((path) => [...path].find(([, { done }]) => done === 3)![0]))).toHaveProperty('size', 24);
    expect(paths.some((path) => path.get(faceletsAfter("F U2 L'"))?.done === 3)).toBe(true); // another face in front
    expect(paths[0].get(faceletsAfter('R'))).toEqual({ done: 1, half: false });
    expect(paths[0].get(faceletsAfter('R U'))).toEqual({ done: 1, half: true });
    expect(paths[0].get(faceletsAfter("R U'"))).toEqual({ done: 1, half: true }); // turned the other way
    expect(paths[0].get(faceletsAfter('R U2'))).toEqual({ done: 2, half: false });
  });
  it('lets opposite faces go in either order, or half and half', () => {
    const [path] = scramblePaths('R2 L2 U');
    expect(path.get(faceletsAfter('L'))).toEqual({ done: 0, half: false, ahead: 'half' });
    expect(path.get(faceletsAfter("R L'"))).toEqual({ done: 0, half: true, ahead: 'half' });
    expect(path.get(faceletsAfter('L2 R'))).toEqual({ done: 0, half: true, ahead: 'done' });
    expect(path.get(faceletsAfter('L2 R2'))).toEqual({ done: 2, half: false });
  });
});

describe('CubeTracker', () => {
  let started: number[], solved: number[], recorded: (string | undefined)[], unseen: number, startedUnseen: number, scrambled: number, status: CubeStatus, changes: CubeChange[], claims: (string | null)[], repaired: number[];
  let tracker: CubeTracker;
  const play = (names: string, from: number, step = 100) =>
    names.split(' ').forEach((n, i) => tracker.handle(move(n, from + i * step)));
  beforeEach(() => {
    started = [];
    solved = [];
    recorded = [];
    unseen = startedUnseen = 0;
    changes = [];
    claims = [];
    repaired = [];
    scrambled = 0;
    tracker = new CubeTracker({
      onStart: (t) => started.push(t), onSolved: (ms, turns) => (solved.push(ms), recorded.push(turns)), onScrambled: () => scrambled++,
      onSolvedUnseen: () => unseen++, onStartedUnseen: () => startedUnseen++,
      onStatus: (s) => (status = s), onCube: (c) => changes.push(c),
      onClaim: (claim) => claims.push(claim), onRepaired: (turns) => repaired.push(turns),
    });
    tracker.connect(null);
  });

  describe('from a cube that is not solved', () => {
    const wayThere = () => {
      const { from, to } = tracker.astrayFrom!;
      return movesTo(combine(invert(from), to).toFaceCube());
    };
    const quarters = (alg: string) => alg.split(' ').flatMap((name) => (name.endsWith('2') ? [name[0], name[0]] : [name])).join(' ');

    it('leads to the same scramble from there', () => {
      tracker.setScramble("R U2 F' L D2");
      tracker.handle(report(faceletsAfter("B2 U' L F R2 D")));
      expect(status).toMatchObject({ stage: 'unsolved', way: null });
      tracker.takeWay(wayThere());
      expect(status).toMatchObject({ stage: 'scrambling', done: 0, undo: [] });
      const { way } = status;
      play(quarters(way!).split(' ')[0], 0);
      expect(status.done > 0 || status.half).toBe(true);
      play(quarters(way!).split(' ').slice(1).join(' '), 100);
      expect(status).toMatchObject({ stage: 'scrambled', way: null, done: 5 });
      expect(tracker.facelets).toBe(faceletsAfter("R U2 F' L D2"));
      expect(scrambled).toBe(1);
      play("D' D' L' F U U R'", 10_000);
      expect(solved).toHaveLength(1);
    });

    it('says how to go back after a wrong turn, and finds another way after more', () => {
      tracker.setScramble("R U2 F' L D2");
      tracker.handle(report(faceletsAfter("B2 U' L F R2 D")));
      tracker.takeWay(wayThere());
      const wrong = 'URFDLB'.split('').find((face) => ![...status.way!.split(' ').slice(0, 2)].some((name) => 'URFDLB'.indexOf(name[0]) % 3 === 'URFDLB'.indexOf(face) % 3))!;
      play(wrong, 0);
      expect(status).toMatchObject({ stage: 'scrambling', undo: [`${wrong}'`] });
      expect(tracker.astrayFrom).toBeNull();
      play(`${wrong}'`, 100);
      expect(status.undo).toEqual([]);
      const other = 'URFDLB'[('URFDLB'.indexOf(wrong) + 1) % 6];
      play(`${wrong} ${other} ${wrong}`, 200);
      expect(tracker.astrayFrom).not.toBeNull();
      const before = status.way;
      tracker.takeWay(wayThere());
      expect(status).toMatchObject({ stage: 'scrambling', done: 0, undo: [] });
      expect(status.way).not.toBe(before);
      play(quarters(status.way!), 1000);
      expect(status.stage).toBe('scrambled');
    });

    it('names the turns as they look in the hands, and forgets the way once the cube is solved', () => {
      // White on top and red in front, so R is what the cube itself calls B.
      tracker.setScramble("R U2 F' L D2");
      play("B U U R'", 0);
      expect(status).toMatchObject({ stage: 'scrambling', done: 3 });
      expect(tracker.held).toEqual({ top: 0, front: 1 });
      play('D', 500);
      expect(status.undo).toEqual(["D'"]);
      play("R", 600);
      expect(status.undo).toEqual(["F'", "D'"]);
      play('U', 700);
      tracker.takeWay(wayThere());
      expect(tracker.held).toEqual({ top: 0, front: 1 });
      expect(status.stage).toBe('scrambling');
      tracker.handle(report(SOLVED_FACELET));
      expect(status).toMatchObject({ way: null, stage: 'scrambling', done: 0 });
    });
  });

  it('only watches while the coach is open, and times again afterwards', () => {
    tracker.setScramble("R U2 F'");
    tracker.watchOnly(true);
    play("R U U F'", 0);
    expect(status.stage).toBe('scrambled');
    play("F U' U' R'", 1000);
    expect([started, solved]).toEqual([[], []]);
    expect(changes.filter((change) => change.type !== 'sync')).toHaveLength(8);
    tracker.watchOnly(false);
    play("R U U F'", 3000);
    play("F U' U' R'", 5000);
    expect(started).toEqual([5000]);
    expect(solved).toHaveLength(1);
  });

  it('gives what was done so far when somebody stops in the middle', () => {
    tracker.setScramble("R U2 F'");
    expect(tracker.leave()).toBeNull();
    play("R U U F'", 0);
    expect(tracker.leave()).toBeNull();
    play("F U'", 1000);
    expect(status.stage).toBe('solving');
    const { facelets } = tracker;
    expect(tracker.leave()).toEqual({ turns: "F@0 U'@100", end: facelets });
    expect(status.stage).toBe('scrambling');
    play("U' R'", 2000);
    expect(solved).toEqual([]);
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
    tracker.markSolved();
    const claim = claims.at(-1)!;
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

  describe('when turns go missing', () => {
    const SCRAMBLE = "R U2 F' L D2 B' R2 U F L2 D' B U2 R' F2 L";
    const SOLVE = "L' F F R U U B' D L L F' U' R R B D D L' F U U R'".split(' ');
    const play = (names: string[], from: number, step: number, heard = (_: number) => true) =>
      names.forEach((name, i) => heard(i) && tracker.handle(move(name, from + i * step, serialOf(from, i))));
    const serialOf = (from: number, i: number) => ((from === 0 ? 0 : 22) + i + 1) & 0xff;
    const made = (n: number) => faceletsAfter(`${SCRAMBLE} ${SOLVE.slice(0, n).join(' ')}`);
    beforeEach(() => {
      tracker.setScramble(SCRAMBLE);
      play(SCRAMBLE.split(' ').flatMap((m) => (m[1] === '2' ? [m[0], m[0]] : [m])), 0, 100);
      expect(status.stage).toBe('scrambled');
    });

    it('reads a turn that got lost from the position, and finishes with it', () => {
      play(SOLVE, 5000, 100, (i) => i < 21);
      expect(solved).toEqual([]);
      tracker.handle({ ...report(made(22), 44), timestamp: 7300 });
      expect(solved).toEqual([2100]);
      expect(recorded[0]!.split(' ')).toHaveLength(22);
      expect(recorded[0]).toMatch(/U@2000 R'@2100$/);
    });
    it('starts the clock for a first turn that only shows in the position', () => {
      tracker.handle({ ...report(made(1), 23), timestamp: 5100 });
      expect([started, status.stage]).toEqual([[5100], 'solving']);
      play(SOLVE, 5000, 100, (i) => i > 0);
      expect(solved).toEqual([2100]);
    });
    it('counts a turn once when it arrives after the position that includes it', () => {
      play(SOLVE, 5000, 100, (i) => i < 10);
      tracker.handle({ ...report(made(11), 33), timestamp: 6010 });
      play(SOLVE, 5000, 100, (i) => i >= 10);
      expect(solved).toEqual([2100]);
      expect(recorded[0]!.split(' ')).toHaveLength(22);
      expect(recorded[0]).toMatch(/F'@1000 U'@1100/);
    });
    it('puts back a turn the cube itself missed, and knows from then on that it is solved', () => {
      play(SOLVE.filter((_, i) => i !== 9), 5000, 100);
      expect(solved).toEqual([]);
      tracker.repair(1);
      expect([solved, repaired, status.solved]).toEqual([[2000], [1], true]);
      expect(recorded[0]!.split(' ')).toHaveLength(22);
      expect(claims.at(-1)).toBe(faceletsAfter(`${SCRAMBLE} ${SOLVE.filter((_, i) => i !== 9).join(' ')}`));
    });
    it('needs to be told to look for two missed turns', () => {
      play(SOLVE.filter((_, i) => i !== 5 && i !== 14), 5000, 100);
      tracker.repair(1);
      expect(solved).toEqual([]);
      tracker.repair(2);
      expect([solved, repaired]).toEqual([[1900], [2]]);
    });
    it('does not take a cube for solved that is one or two turns from it', () => {
      play(SOLVE, 5000, 100, (i) => i < 21);
      tracker.repair(2);
      expect(solved).toEqual([]);
      play(SOLVE, 5000, 100, (i) => i >= 21);
      expect(solved).toEqual([2100]);
    });
    it('asks again what a solved cube looks like if turns were still on their way when told it was solved', () => {
      play(SOLVE, 5000, 100, (i) => i < 17);
      tracker.markSolved();
      expect(claims).toEqual([made(17)]);
      tracker.handle({ ...report(made(22), 44), timestamp: 7600 });
      expect([status.solved, claims.at(-1)]).toEqual([true, null]);
    });
    it('goes by the turn number after 255 too, even if the cube says 0 too early', () => {
      tracker.connect(null);
      tracker.handle(report(SOLVED_FACELET, 254));
      tracker.handle(move('R', 0, 255));
      tracker.handle(report(faceletsAfter('R'), 0));
      tracker.handle(move('U', 100, 0));
      expect(tracker.facelets).toBe(faceletsAfter('R U'));
    });
  });

  describe('while a timer starts and stops the clock', () => {
    let outcomes: (Recording | 'solved' | '+2' | 'dnf' | 'too soon')[];
    const outcome = {
      onTurnedTooSoon: () => void outcomes.push('too soon'),
      onSolved: (recording: Recording | null) => void outcomes.push(recording ?? 'solved'),
      onUnsolved: (isOneTurnShort: boolean, recording: Recording | null) => {
        outcomes.push(isOneTurnShort ? '+2' : 'dnf');
        unsolved = recording;
      },
    };
    let unsolved: Recording | null;
    const SOLVE = "F U2 R'";
    const all = "F U U R'";
    beforeEach(() => {
      outcomes = [];
      tracker.timeBy('timer');
      tracker.setScramble("R U2 F'");
      play("R U U F'", 0);
    });

    it('records the turns, with the time before the first and after the last', () => {
      expect([status.stage, scrambled]).toEqual(['scrambled', 1]);
      tracker.begin(5000);
      expect(status.stage).toBe('solving');
      play(all, 5400, 200);
      expect(outcomes).toEqual([]); // solved, but the timer still runs
      tracker.stop(1300, 6300, outcome);
      expect(outcomes).toEqual([{ turns: "F@0 U@200 U@400 R'@600", pickup: 400 }]);
      expect([started, solved]).toEqual([[], []]);
      expect(status).toMatchObject({ stage: 'scrambling', done: 0 });
    });
    it('waits for turns that come in after the timer stopped', () => {
      tracker.begin(5000);
      play('F U U', 5400, 200);
      tracker.stop(1300, 6300, outcome);
      expect([outcomes, status.stage]).toEqual([[], 'solving']);
      play("R'", 6400);
      expect(outcomes).toEqual([{ turns: "F@0 U@200 U@400 R'@1000", pickup: 300 }]); // never longer than the solve
    });
    it('counts a first turn that is heard before the timer is', () => {
      play('F', 5000);
      expect(status).toMatchObject({ stage: 'scrambling', done: 2 }); // a step back
      tracker.begin(5100);
      play("U U R'", 5200, 200);
      tracker.stop(1000, 5950, outcome); // so it really started at 4950
      expect(outcomes).toEqual([{ turns: "F@0 U@200 U@400 R'@600", pickup: 50 }]);
    });
    it('does not start by itself, and leaves out what was turned long before', () => {
      play("L L'", 3000);
      expect([status.stage, started]).toEqual(['scrambled', []]);
      tracker.begin(5000);
      play(all, 5400, 200);
      tracker.stop(1300, 6300, outcome);
      expect(outcomes).toMatchObject(['too soon', { turns: "F@0 U@200 U@400 R'@600", pickup: 400 }]);
    });
    it('gives +2 for one turn too few, and DNF for more', () => {
      const stopAfter = (turns: string) => {
        tracker.reset();
        tracker.handle(report(faceletsAfter("R U2 F'")));
        tracker.begin(5000);
        play(turns, 5400, 200);
        tracker.stop(1300, 6300, outcome);
        tracker.giveUp();
        return outcomes.at(-1);
      };
      expect([stopAfter('F U U'), status.stage, status.isOneTurnShort]).toEqual(['+2', 'unfinished', true]);
      expect([stopAfter('F'), status.stage, status.isOneTurnShort]).toEqual(['dnf', 'unfinished', false]);
      expect(unsolved).toEqual({ turns: 'F@0', pickup: 400, end: faceletsAfter("R U2") });
      tracker.reset();
      expect(outcomes).toHaveLength(2);
    });
    it('decides before the cube is turned for something else', () => {
      tracker.begin(5000);
      play('F U U', 5400, 200);
      tracker.stop(1300, 6300, outcome);
      play("R'", 8000); // finished it by hand, too late
      expect([outcomes, status.stage, status.solved]).toEqual([['+2'], 'scrambling', true]);
    });
    it('believes the user that it was solved, and puts the last turn back in', () => {
      tracker.begin(5000);
      play('F U U', 5400, 200);
      tracker.stop(1300, 6300, outcome);
      tracker.giveUp();
      tracker.markSolved();
      expect(outcomes).toEqual(['+2', { turns: "F@0 U@200 U@400 R'@600", pickup: 400 }]);
      expect([status.solved, repaired]).toEqual([true, [1]]);
    });
    it('makes nothing of a cube that was not touched, or was solved to begin with', () => {
      tracker.begin(5000);
      tracker.stop(9000, 14_000, outcome);
      tracker.giveUp();
      expect([outcomes, status.stage, scrambled]).toEqual([[], 'scrambled', 1]);
      play(all, 20_000);
      tracker.begin(30_000);
      expect(status.stage).toBe('scrambling');
      tracker.stop(9000, 39_000, outcome);
      expect(outcomes).toEqual([]);
    });
    it('makes nothing of a cube that went out of reach and was not heard of again', () => {
      tracker.begin(5000);
      play('F', 5400);
      tracker.resume();
      tracker.stop(1300, 6300, outcome);
      tracker.giveUp();
      expect([outcomes, status.stage]).toEqual([[], 'scrambling']);
    });
    it('does not record a solve that is called off', () => {
      tracker.begin(5000);
      play('F', 5400);
      tracker.reset();
      tracker.stop(1300, 6300, outcome);
      expect([outcomes, solved]).toEqual([[], []]);
    });
    describe('and the scrambled cube is turned before it starts', () => {
      const solveIt = () => {
        tracker.begin(10_000);
        play(all, 10_400, 200);
        tracker.stop(1300, 11_300, outcome);
      };
      it('makes the solve a DNF, even if the turn was taken back', () => {
        play('L', 6000);
        expect(status).toMatchObject({ isTurnedTooSoon: true, undo: ["L'"] });
        play("L'", 7000);
        expect(status).toMatchObject({ isTurnedTooSoon: true, stage: 'scrambled' });
        solveIt();
        expect(outcomes).toMatchObject(['too soon', { pickup: 400 }]);
        expect(status.isTurnedTooSoon).toBe(false);
      });
      it('also when the cube is not solved in the end', () => {
        play('L', 6000);
        tracker.begin(10_000);
        play('F U', 10_400, 200);
        tracker.stop(1300, 11_300, outcome);
        tracker.giveUp();
        expect(outcomes).toEqual(['too soon', 'dnf']);
      });
      it('also when only its position tells of the turn', () => {
        tracker.handle({ ...report(faceletsAfter("R U2 F' L")), timestamp: 6000 });
        expect(status.isTurnedTooSoon).toBe(true);
      });
      it('starts over with a new inspection, a new scramble or a solved cube', () => {
        play("L L'", 6000);
        tracker.startOver();
        expect(status).toMatchObject({ isTurnedTooSoon: false, stage: 'scrambled' });
        play('L', 7000);
        tracker.startOver(); // no fresh start while it is not scrambled as it should be
        expect(status.isTurnedTooSoon).toBe(true);
        tracker.setScramble("R U2 F'");
        expect(status.isTurnedTooSoon).toBe(false);
        play("L'", 8000);
        play(all, 8500);
        expect(status).toMatchObject({ isTurnedTooSoon: false, solved: true });
        expect(outcomes).toEqual([]);
      });
      it('counts what the user calls scrambled as the scramble', () => {
        play('L', 6000);
        tracker.arm();
        expect([status.isTurnedTooSoon, status.stage, scrambled]).toEqual([false, 'scrambled', 2]);
        play('D', 7000);
        expect(status.isTurnedTooSoon).toBe(true);
      });
      it('does not mistake the first turn for it when the start is heard late', () => {
        play('F', 5400);
        tracker.begin(5800); // really 5000
        play("U U R'", 5900, 200);
        tracker.stop(1500, 6500, outcome);
        expect(outcomes).toEqual([{ turns: "F@0 U@500 U@700 R'@900", pickup: 400 }]);
      });
    });
    it('works without a scramble it can follow, as for blindfolded solves', () => {
      tracker.setScramble(null);
      expect(status.stage).toBe('free');
      tracker.begin(5000);
      play(all, 25_000, 200);
      tracker.stop(21_000, 26_000, outcome);
      expect(outcomes).toEqual([{ turns: "F@0 U@200 U@400 R'@600", pickup: 20_000 }]);
    });
    it('is one turn short however that turn goes', () => {
      tracker.setScramble(null);
      for (const last of SOLVE.split(' ')) {
        tracker.reset();
        tracker.handle(report(faceletsAfter(last)));
        tracker.begin(5000);
        play("R R'", 5400);
        tracker.stop(1300, 6300, outcome);
        tracker.giveUp();
      }
      expect(outcomes).toEqual(['+2', '+2', '+2']);
    });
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
    expect(turnTimes([at(100, null), at(null, null), at(1600, null)])).toEqual([0, 750, 1500]);
    // One that was lost at either end is taken to have come at the usual pace.
    expect(turnTimes([at(null, null), at(1000, 1000), at(1100, 1100), at(1200, 1200), at(null, null)])).toEqual([0, 100, 200, 300, 400]);
  });
  it('falls back to the computer when the cube has no usable clock', () => {
    expect(solveDuration([at(100, null), at(null, null), at(1600, null)])).toBe(1500);
    expect(solveDuration([at(0, 0), at(5000, 60_000), at(10_000, 60_001)])).toBe(10_000);
  });
});
