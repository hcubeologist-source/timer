import { describe, expect, it } from 'vitest';
import { applyAlg, applyTurn, HOLDS, SOLVED } from './cube3';
import { cubeNet } from './cubeNet';
import { nameOll, namePll } from './lastLayer';
import { holdWithBottom, isRecordingOf, movesOf, positions, readNaturally, readTurns, writeMoves, writeTurns } from './recording';
import { Timeline } from './replay';
import { isSolved, simulateSolve } from './simulatedSolve';
import { splitSolve, wordsForLeft, type Method, type Step } from './steps';

/** Real steps, one string each. The last ones undo nothing, so every earlier step ends where it says. */
const CFOP = {
  steps: [
    "D R2 F' L D' F", // cross
    "U R U' R'", "U' L' U L", "U R' U' R", "U' L U L'", // pairs: front right, front left, back right, back left
    "R U R' U R U2 R'", // Sune
    "R U R' U' R' F R2 U' R' U' R U R' F' U", // T perm
  ],
  names: ['Cross', 'Pair 1', 'Pair 2', 'Pair 3', 'Pair 4', 'OLL', 'PLL'],
};
/** With rotations, turns of the front face and slices, and no luck with the edges. */
const CFOP_TURNING = {
  steps: [
    "F' R D2 B L' D", "U2 R U' R'", "y U' R U R'", "y U F' U' F", "y U R U2 R' U R U' R'",
    "U' F R U R' U' F'", "M2 U M U2 M' U M2 U'",
  ],
};
const ROUX = {
  steps: [
    "F' D L U2 L' B", // left block
    "r U R' U2 M U' R U' r'", // right block
    "R U R' U' R' F R2 U' R' U' R U R' F'", // CMLL
    "U M' U M U' M' U2 M U2 M2 U", // last six edges
  ],
};
const ZZ = {
  steps: [
    "F B' D L F U F2 B2 D2", // edges oriented, with the front and back bottom edges
    "L U L' U2 L' U' L2 U L'", // left block
    "R U' R' U R' U R U2 R'", // right block
    "R U R' U R U2 R'", "R2 U R U R' U' R' U' R' U R'", // Sune, then a U perm
  ],
};
const LBL = {
  steps: [
    "D R2 F' L D' F", // cross
    "R U R' U R U' R' L' U' L B U B'", // corners only
    Array(4).fill("U R U' R' U' F' U F").join(' y '), // middle edges
    "F R U R' U' F'", // top cross
    "R U R' U R U2 R' U R U' L' U R' U' L", // the rest
  ],
};

const times = (steps: Step[]) => steps.map(({ from, to }) => [from, to]);

describe('recordings', () => {
  it('are written and read back unchanged, and read as csTimer writes them', () => {
    const { turns } = simulateSolve(CFOP.steps);
    expect(readTurns(writeTurns(turns))).toEqual(turns);
    expect(readTurns("R @0 U2@120 F'@300")?.map(({ at }) => at)).toEqual([0, 120, 120, 300]);
    expect(readTurns('R@100 U@50')).toBeNull();
    expect(readTurns('Rw@0')).toBeNull();
    expect(readTurns('')).toBeNull();
  });

  it('tell how the solve began', () => {
    const scramble = "R U2 F' L D B2 U'";
    const undo = "U B2 D' L' F U2 R'";
    const { turns } = simulateSolve([undo]);
    const start = positions(turns)[0];
    expect([...start].map((face) => 'URFDLB'[face]).join('')).toBe(cubeNet(3, scramble));
    expect(positions(turns).at(-1)).toEqual(SOLVED);
  });

  it('are only taken from another program when they solve the scramble', () => {
    const scramble = "R U2 F' L D B2 U'";
    const undo = "U B2 D' L' F U2 R'";
    const text = writeTurns(simulateSolve([undo]).turns);
    const ms = 900;
    expect(isRecordingOf(text, scramble, ms)).toBe(true);
    expect(isRecordingOf(text, scramble, 9000)).toBe(false);
    expect(isRecordingOf(text, "R U2 F' L D B2", ms)).toBe(false);
    expect(isRecordingOf(text, 'nonsense', ms)).toBe(false);
    // Scrambled and solved with yellow on top: the same moves, but other faces of the cube.
    const other = writeTurns(simulateSolve([`z2 y ${undo}`]).turns);
    expect(other).not.toBe(text);
    expect(isRecordingOf(other, scramble, ms)).toBe(true);
  });

  it('are named as the user would name them, slices included', () => {
    for (const alg of ["M' U M U2 M' U M", "R U R' F' M2 U M' U2 S E' R B", "R L' U R2 L2 D'"]) {
      const { turns } = simulateSolve([alg]);
      expect(writeMoves(movesOf(turns)).map(({ text }) => text).join(' ')).toBe(alg);
    }
  });

  it('play back to a solved cube however it is held', () => {
    for (const { steps } of [CFOP, CFOP_TURNING, ROUX, ZZ, LBL]) {
      const { turns } = simulateSolve(steps);
      for (const hold of HOLDS) {
        const start = hold.turns.reduce(applyTurn, positions(turns)[0]);
        const moves = movesOf(turns, hold);
        expect(isSolved(moves.reduce(applyTurn, start))).toBe(true);
        expect(moves.at(-1)!.done).toBe(turns.length);
      }
    }
  });

  describe('read the way they were done', () => {
    const read = (steps: string[], options?: Parameters<typeof simulateSolve>[1]) => {
      const { turns } = simulateSolve(steps, options);
      const splits = splitSolve(turns)!;
      const starts = splits.steps.map(({ start }) => start);
      const { hold, moves } = readNaturally(turns, splits.bottom, starts, splits.method !== 'roux');
      expect(isSolved(moves.reduce(applyTurn, hold.turns.reduce(applyTurn, positions(turns)[0])))).toBe(true);
      expect(moves.every(({ at }, i) => i === 0 || at >= moves[i - 1].at)).toBe(true);
      const text = splits.steps.map(({ start, end }) =>
        writeMoves(moves.filter(({ done }) => done > start && done <= end)).map((word) => word.text).join(' '),
      );
      return hold.name ? [`${hold.name} ${text[0]}`, ...text.slice(1)] : text;
    };

    it('with wide turns and slices, though a cube reports a wide r as L', () => {
      const steps = [...ROUX.steps.slice(0, 3), `${ROUX.steps[3]} M`]; // so the centres begin in place
      expect(read(steps)).toEqual(steps);
    });

    it.each([
      "r U R' U R U2 r'", "r U R' U' r' F R F'", "F R U R' U' F'", "f R U R' U' f'", "M U R U R' U' M' R' F R F'", "r' U' R U' R' U2 r",
    ])('with %s for the last layer', (oll) => {
      const steps = [...CFOP.steps.slice(0, 5), oll, "R U R' U' R' F R2 U' R' U' R U R' F'"];
      // Most of these leave another case than a T perm, which does not matter: the solve is read backwards.
      expect(read(steps)[5]).toBe(oll);
    });

    /** What two hands do: every quarter turn of the second layer comes just after one of the first. */
    const G = ["R2 U R' U R' U' R U' R2 U' D R' U R D'", "R' U' R U D' R2 U R' U R U' R U' R2 D"];
    it.each(G.flatMap((alg) => [10, 40, 75].map((gap): [string, number] => [alg, gap])))('with U and D turned at once in %s, %i ms apart', (alg, gap) => {
      const { turns, ends } = simulateSolve([...CFOP.steps.slice(0, 6), alg]);
      const at = turns.findIndex(({ face }, i) => i > ends[5] && face % 3 === 0 && turns[i + 1].face === (face + 3) % 6);
      const early = turns[at + 1].at - turns[at].at - gap;
      const quick = turns.map((turn, i) => (i > at ? { ...turn, at: turn.at - early } : turn));
      const splits = splitSolve(quick)!;
      const { moves } = readNaturally(quick, splits.bottom, splits.steps.map(({ start }) => start));
      const pll = splits.steps[6];
      const words = writeMoves(moves.filter(({ done }) => done > pll.start && done <= pll.end)).map(({ text }) => text);
      expect(words.join(' ')).toBe(alg);
      expect(pll.turns).toBe(words.length);
    });

    it('with U2 and D turned at once, whatever comes in first', () => {
      const { turns } = simulateSolve(["R U R' U2 D' R U2 R' D"]);
      const [one, two, down] = turns.slice(3, 6);
      expect([one.face, two.face, down.face]).toEqual([0, 0, 3]);
      for (const order of [[one, down, two], [down, one, two], [one, two, down]]) {
        const mixed = [...turns.slice(0, 3), ...order.map((turn, i) => ({ ...turn, at: one.at + i * 45 })), ...turns.slice(6)];
        const { moves } = readNaturally(mixed, 3, []);
        expect(writeMoves(moves).map(({ text }) => text).join(' ')).toMatch(/^R U R' (U2 D'|D' U2) R U2 R' D$/);
        expect(isSolved(moves.reduce(applyTurn, positions(mixed)[0]))).toBe(true);
      }
    });

    it('with the cube turned round between the steps', () => {
      const found = read(CFOP_TURNING.steps);
      expect(found[2]).toBe("y U' R U R'");
      expect(found.slice(4)).toEqual(["y2 U R U2 R' U R U' R'", ...CFOP_TURNING.steps.slice(5)]);
    });

    it('to a solved cube, whatever was turned', () => {
      const letters = ['U', "U'", 'R', "R'", 'F', "F'", 'L', "L'", 'D', 'B', 'M', "M'", 'r', "r'", 'y', 'E', 'S2', 'x'];
      let seed = 5;
      for (let i = 0; i < 40; i++) {
        const alg = Array.from({ length: 50 }, () => letters[(seed = (seed * 16807) % 2147483647) % letters.length]).join(' ');
        const { turns } = simulateSolve([alg]);
        const { hold, moves } = readNaturally(turns, i % 2 ? 0 : null, [0, 12]);
        expect(isSolved(moves.reduce(applyTurn, hold.turns.reduce(applyTurn, positions(turns)[0])))).toBe(true);
        const end = new Timeline(hold.turns.reduce(applyTurn, positions(turns)[0]), moves).at(1e9);
        expect(isSolved(end.stickers)).toBe(true);
      }
    });
  });

  it('can be shown with any face underneath', () => {
    for (let face = 0; face < 6; face++) expect(holdWithBottom(face).faces[face]).toBe(3);
    expect(holdWithBottom(3).name).toBe('');
    expect(holdWithBottom(0).name).toBe('z2');
  });
});

describe('splitSolve', () => {
  const cases: [string, Method, string[]][] = [
    ['CFOP', 'cfop', CFOP.steps], ['CFOP with rotations', 'cfop', CFOP_TURNING.steps], ['Roux', 'roux', ROUX.steps], ['ZZ', 'zz', ZZ.steps], ['layer by layer', 'lbl', LBL.steps],
  ];

  it.each(cases)('recognises %s and ends each step where it was finished, in every way of holding the cube', (_, method, steps) => {
    for (const hold of HOLDS) {
      const { turns, ends } = simulateSolve([`${hold.name} ${steps[0]}`, ...steps.slice(1)]);
      const splits = splitSolve(turns)!;
      expect(splits.method).toBe(method);
      expect(splits.steps.map(({ end }) => end)).toEqual(ends);
      expect(splits.steps[0].from).toBe(0);
      splits.steps.slice(1).forEach((step, i) => expect(step.from).toBe(splits.steps[i].to));
      expect(splits.steps.at(-1)!.to).toBe(turns.at(-1)!.at);
      expect(splits.ms).toBe(turns.at(-1)!.at);
    }
  });

  it('tells the wait before a step from the turning', () => {
    const { turns } = simulateSolve(CFOP.steps, { pauseMs: 700, turnMs: 100 });
    const { steps } = splitSolve(turns)!;
    expect(steps.map(({ name }) => name)).toEqual(CFOP.names);
    expect(steps.map(({ pause }) => pause)).toEqual([0, 700, 700, 700, 700, 700, 700]);
    expect(steps[1].to - steps[1].from).toBe(700 + 3 * 100);
    expect(times(steps)[0]).toEqual([0, 600]);
  });

  it('counts half turns and slices once', () => {
    const { steps, turns } = splitSolve(simulateSolve(CFOP.steps).turns)!;
    expect(steps.map((step) => step.turns)).toEqual([6, 4, 4, 4, 4, 7, 15]);
    expect(turns).toBe(44);
    expect(splitSolve(simulateSolve(ROUX.steps).turns)!.steps[3].turns).toBe(11);
  });

  it('names the last layer cases and the colours', () => {
    const { steps, bottom } = splitSolve(simulateSolve(CFOP.steps).turns)!;
    expect(steps[5].detail).toBe('OLL 27, Sune');
    expect(steps[6].detail).toBe('T perm');
    expect(bottom).toBe(3);
    expect(steps[0].colours).toEqual([3]);
    expect(steps.slice(1, 5).map(({ colours }) => colours)).toEqual([[1, 2], [2, 4], [1, 5], [4, 5]]);
  });

  it('shows a skipped last layer step as taking no time', () => {
    const pllSkip = splitSolve(simulateSolve([...CFOP.steps.slice(0, 6), 'U']).turns)!;
    expect(pllSkip.steps.at(-1)).toMatchObject({ detail: 'Skipped', turns: 1 });
    const ollSkip = splitSolve(simulateSolve([...CFOP.steps.slice(0, 5), CFOP.steps[6]]).turns)!;
    expect(ollSkip.steps[5]).toMatchObject({ detail: 'Skipped', turns: 0, pause: 0 });
    expect(ollSkip.steps[5].from).toBe(ollSkip.steps[5].to);
  });

  it('gives a pair finished with the cross no time of its own', () => {
    const xcross = splitSolve(simulateSolve([CFOP.steps[0], ...CFOP.steps.slice(2)]).turns)!;
    expect(xcross.method).toBe('cfop');
    expect(xcross.steps[1]).toMatchObject({ name: 'Pair 1', turns: 0 });
    expect(xcross.steps[1].from).toBe(xcross.steps[1].to);
  });

  it('can be told the method', () => {
    const { turns } = simulateSolve(LBL.steps);
    expect(splitSolve(turns, 'cfop')!.steps.map(({ name }) => name)).toEqual(CFOP.names);
    expect(splitSolve(turns, 'zz')!.method).toBe('zz');
    expect(splitSolve(turns, 'roux')?.steps.at(-1)!.to ?? turns.at(-1)!.at).toBe(turns.at(-1)!.at);
  });

  describe('of a cube that was put down unsolved', () => {
    /** The solve without its last turns. */
    const cut = (steps: string[], off: number, wanted: Method | null = null) => {
      const { turns, ends } = simulateSolve(steps);
      const all = positions(turns);
      const whole = splitSolve(turns, wanted)!;
      const count = turns.length - off;
      return { whole, ends, count, turns, splits: splitSolve(turns.slice(0, count), wanted, all[count]) };
    };

    it.each(cases)('has every step of %s when one turn is left, in every way of holding the cube', (_, method, steps) => {
      for (const { name } of HOLDS) {
        const { whole, count, turns, splits } = cut([`${name} ${steps[0]}`, ...steps.slice(1)], 1);
        expect(splits!.method).toBe(method);
        expect(splits!.steps.slice(0, -1)).toEqual(whole.steps.slice(0, -1));
        const { id, detail } = whole.steps.at(-1)!;
        expect(splits!.steps.at(-1)).toMatchObject({ id, end: count, to: turns[count - 1].at, left: 'turn' });
        expect(splits!.steps.at(-1)!.detail).toBe(detail);
      }
    });

    it('knows that a half turn is one turn, and where a skipped step was left', () => {
      const half = cut([...CFOP.steps.slice(0, 6), `${CFOP.steps[6]} U`], 2).splits!; // U then U
      expect(half.steps.map(({ left }) => left)).toEqual([...Array(6).fill(undefined), 'turn']);
      const skip = cut([...CFOP.steps.slice(0, 6), 'U'], 1).splits!;
      expect(skip.steps.at(-1)).toMatchObject({ detail: 'Skipped', turns: 0, left: 'turn' });
    });

    it.each(cases)('keeps the steps of %s that were finished, wherever it stops', (_, method, steps) => {
      const { turns } = simulateSolve(steps);
      const whole = splitSolve(turns)!;
      const all = positions(turns);
      let tried = 0;
      for (let count = Math.max(8, whole.steps[method === 'cfop' || method === 'lbl' ? 1 : 0].end); count < turns.length - 2; count++) {
        const splits = splitSolve(turns.slice(0, count), method, all[count])!;
        const last = splits.steps.at(-1)!;
        if (last.left !== 'more') continue; // one turn left
        tried++;
        expect(splits.steps.slice(0, -1).map(({ id, end }) => [id, end])).toEqual(whole.steps.filter(({ end }) => end <= count).slice(0, splits.steps.length - 1).map(({ id, end }) => [id, end]));
        expect(last).toMatchObject({ id: whole.steps[splits.steps.length - 1].id, end: count });
        expect(splits.ms).toBe(turns[count - 1].at);
      }
      expect(tried).toBeGreaterThan(5);
    });

    it.each(cases)('recognises %s once its last layer or edges began', (_, method, steps) => {
      const { turns, ends } = simulateSolve(steps);
      const count = ends.at(-2)! + 3;
      expect(splitSolve(turns.slice(0, count), null, positions(turns)[count])!.method).toBe(method);
    });

    it('recognises half a ZZ or Roux solve from its first block', () => {
      for (const { name } of HOLDS) {
        for (const [method, [start, ...rest]] of [['zz', ZZ.steps], ['roux', ROUX.steps]] as const) {
          const { turns, ends } = simulateSolve([`${name} ${start}`, ...rest]);
          const count = ends[method === 'zz' ? 1 : 0] + 3;
          const splits = splitSolve(turns.slice(0, count), null, positions(turns)[count])!;
          expect(splits.method).toBe(method);
          expect(splits.steps.at(-1)).toMatchObject({ name: 'Second block', left: 'more', end: count });
          expect(splits.bottom).toBe(splitSolve(turns)!.bottom);
        }
      }
    });

    it('names the case that went wrong', () => {
      const { splits } = cut(CFOP.steps, 4);
      expect(splits!.steps.slice(-2).map(({ detail, left }) => [detail, left])).toEqual([['OLL 27, Sune', undefined], ['T perm', 'more']]);
      // Put down when the last layer was oriented.
      const none = cut(CFOP.steps, simulateSolve([CFOP.steps[6]]).turns.length).splits!;
      expect(none.steps.at(-1)).toMatchObject({ detail: 'T perm', turns: 0, pause: 0, left: 'more' });
      expect(none.steps.at(-1)!.from).toBe(none.steps.at(-1)!.to);
    });

    it('has no steps when none was finished', () => {
      const mess = simulateSolve(["R2 U F2 L D' B2 R F' U2 L2 D B' R' U L2"]).turns;
      expect(splitSolve(mess, null, positions(mess, applyAlg(SOLVED, "F R U B L' D2 F2 R'"))[0])).toBeNull();
    });

    it('is told in words', () => {
      expect(wordsForLeft({ left: 'turn', turns: 9 }, 2000)).toBe('One turn left, +2');
      expect(wordsForLeft({ left: 'turn', turns: 9 }, 0)).toBe('One turn left');
      expect(wordsForLeft({ left: 'more', turns: 9 }, 'dnf')).toBe('Not finished, DNF');
      expect(wordsForLeft({ left: 'more', turns: 0 }, 'dnf')).toBe('Not started, DNF');
      expect(wordsForLeft({ turns: 9 }, 'dnf')).toBeNull();
    });
  });

  it('does not make up steps for a scramble that was undone', () => {
    expect(splitSolve(simulateSolve(["R2 U F2 L D' B2 R F' U2 L2 D B' R' U L2"]).turns)).toBeNull();
    expect(splitSolve(simulateSolve(["R U R'"]).turns)).toBeNull();
  });
});

describe('last layer cases', () => {
  it('are told apart from any side and with any colour underneath', () => {
    for (const auf of ['', 'U', "U'", 'U2']) {
      const cube = applyAlg(applyAlg(SOLVED, auf), "R U R' U' R' F R2 U' R' U' R U R' F'");
      expect(namePll(cube, 3)).toBe('T perm');
      expect(nameOll(cube, 3)).toBe('Skipped');
      expect(nameOll(applyAlg(applyAlg(SOLVED, auf), "R U2 R' U' R U' R'"), 3)).toBe('OLL 27, Sune');
      expect(nameOll(applyAlg(applyAlg(SOLVED, auf), "F U R U' R' F'"), 3)).toBe('OLL 45');
    }
    // The same T perm with white underneath: turn over, do it, and turn back.
    expect(namePll(applyAlg(SOLVED, "z2 R U R' U' R' F R2 U' R' U' R U R' F' z2"), 0)).toBe('T perm');
    expect(namePll(applyAlg(SOLVED, "x R U R' U' R' F R2 U' R' U' R U R' F' x'"), 5)).toBe('T perm');
    expect(namePll(SOLVED, 3)).toBe('Skipped');
    expect(namePll(applyAlg(SOLVED, 'U'), 3)).toBe('Skipped');
  });
});
