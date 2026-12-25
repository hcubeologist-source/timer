import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { min2phase } from '../../vendor/cstimer/min2phase.js';
import { cubeNet, FACES } from './cubeNet';
import { EVENT_IDS, type EventId } from './events';
import { INSTANT } from './instantScrambles';
import { QUICK } from './quickSolvers';
import { scrambleProblem } from './scrambleRules';
import { Scrambler } from './scrambles';
import { make2x2, makePyraminx, makeSkewb } from './smallPuzzles';
import type { Source } from './solver';

const solved = (size: number) => [...FACES].map((face) => face.repeat(size * size)).join('');

describe('the rules for official scrambles', () => {
  it.each([
    ['222', "L F' U2 L' U2 L U' F2 U' L' U'"],
    ['333bf', "D2 L' B U R U2 F' R2 L D2 B' L2 F R2 F' L2 F2 D2 B' U2 D2 Rw Dw2"],
    ['pyram', "U R U R L U' L' B r l u'"],
    ['clock', 'U1+ R2+ D5+ L1- ALL4- UR3+ DR1- DL2+ UL1+ y2 U5- R4+ D1- L5- ALL4-'],
    ['444', "F U' D2 L B2 D R' U2 F B2 R2 B L2 D2 R2 U2 F' D2 B' L' F2 Fw2 U' L2 U' Dw2 Rw2"],
  ] as const)('refuse a wrong %s scramble', (event, scramble) => {
    expect(scrambleProblem(event, scramble)).not.toBeNull();
  });
});

describe('scrambles made at once', () => {
  it.each(Object.entries(INSTANT))('are official and never repeat for %s', (event, make) => {
    const made = Array.from({ length: 200 }, make);
    expect(made.map((scramble) => scrambleProblem(event as EventId, scramble)).filter(Boolean)).toEqual([]);
    expect(new Set(made).size).toBe(200);
  });
  it('are for the events that need no solver', () => {
    expect(Object.keys(INSTANT).sort()).toEqual(['555', '555bf', '666', '777', 'clock', 'minx']);
  });
});

describe('the quick solvers', () => {
  it('make official 3x3 scrambles that lead to the random state they were made for', () => {
    const search = new min2phase.Search();
    for (let i = 0; i < 40; i++) {
      const state = min2phase.randomCube();
      const scramble = search.solution(state, 21, 1e9, 50, 2).trim().replace(/\s+/g, ' ');
      expect(scrambleProblem('333', scramble)).toBeNull();
      expect(cubeNet(3, scramble)).toBe(state);
    }
  });
  it.each(Object.entries(QUICK))('never repeat a %s scramble', (source, make) => {
    const made = Array.from({ length: 60 }, make);
    expect(made.map((scramble) => scrambleProblem(source as Source, scramble)).filter(Boolean)).toEqual([]);
    expect(new Set(made).size).toBe(60);
  });
  it('make Square-1 scrambles whose every slash can be turned, also after the last move', () => {
    const turn = (layer: number[], by: number) => layer.map((_, i) => layer[(i - by + 24) % 12]);
    const canSlash = (layer: number[]) => layer[5] !== layer[6] && layer[11] !== layer[0];
    for (let i = 0; i < 60; i++) {
      let top = [0, 0, 1, 2, 2, 3, 4, 4, 5, 6, 6, 7];
      let bottom = [8, 9, 9, 10, 11, 11, 12, 13, 13, 14, 15, 15];
      const scramble = QUICK.sq1();
      for (const [part, x, y] of scramble.matchAll(/\/|\((-?\d), (-?\d)\)/g)) {
        if (part === '/') {
          expect(canSlash(top) && canSlash(bottom), scramble).toBe(true);
          [top, bottom] = [[...top.slice(0, 6), ...bottom.slice(6)], [...bottom.slice(0, 6), ...top.slice(6)]];
        } else [top, bottom] = [turn(top, Number(x)), turn(bottom, Number(y))];
      }
      expect(canSlash(top) && canSlash(bottom), scramble).toBe(true);
    }
  });
});

describe('Scrambler', () => {
  let saved: Map<string, string>;
  const onReady = vi.fn();
  const onFail = vi.fn();
  /** Different official scrambles without a solver: a fixed one for each puzzle with one turn changed. */
  const fake = (asked: Source[] = [], ms = 0) => {
    const base: Partial<Record<Source, string>> = {
      '333': "D2 L' B U R U2 F' R2 L D2 B' L2 F R2 F' L2 F2 D2 B'",
      '444': "F U' D2 L B2 D R' U2 F B2 R2 B L2 D2 R2 U2 F' D2 B' L' F2 Fw2 U' L2 U' Rw2",
      sq1: '(1, 0) / (3, -3) / (0, 3) / (-1, 5)',
      fto: "L' D L R' D' L' D L' F' D L' F' D R' D' F' D' R' F' R U",
    };
    return async (source: Source) => {
      asked.push(source);
      await new Promise((resolve) => setTimeout(resolve, ms));
      const n = asked.length;
      if (source === '222' || source === 'pyram' || source === 'skewb') return QUICK[source]();
      if (source === 'sq1') return `(${n % 5}, 1) / (${Math.floor(n / 5) % 5}, 1) / ${base.sq1}`;
      const turns = source === 'fto' ? ['', "'"] : ['', "'", '2'];
      const extra = [...'RURURU'].map((face, i) => face + turns[Math.floor(n / turns.length ** i) % turns.length]);
      return source === '333' ? [...extra.slice(0, 4), ...base[source]!.split(' ').slice(2, 19)].join(' ') : [...extra.slice(0, 5), 'F', ...base[source]!.split(' ').slice(1)].join(' ');
    };
  };
  const start = (generate: (source: Source) => Promise<string>) => new Scrambler({ onReady, onFail, generate });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    saved = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => saved.get(k) ?? null,
      setItem: (k: string, v: string) => saved.set(k, v),
      removeItem: (k: string) => saved.delete(k),
    });
  });
  afterEach(() => void (vi.useRealTimers(), vi.unstubAllGlobals()));

  it.each(EVENT_IDS)('gives official %s scrambles that never repeat', async (event) => {
    const scrambler = start(fake());
    scrambler.next(event, 3);
    const lines: string[] = [];
    for (let i = 0; i < 12; i++) {
      await vi.advanceTimersByTimeAsync(10);
      const scramble = scrambler.next(event, 3);
      expect(scramble).not.toBeNull();
      lines.push(...(event === '333mbf' ? scramble!.split('\n') : [scramble!]));
    }
    expect(lines).toHaveLength(event === '333mbf' ? 36 : 12);
    lines.forEach((line) => expect(scrambleProblem(event, line), line).toBeNull());
    expect(new Set(lines).size).toBe(lines.length);
  });
  it('keeps making Fewest Moves scrambles when most solved ones do not suit it', async () => {
    const make = fake();
    let n = 0;
    const scrambler = start(async (source) => (await make(source)).replace(/ B'$/, n++ % 5 ? ' R' : ' U'));
    scrambler.next('333fm');
    for (let i = 0; i < 60; i++) {
      await vi.advanceTimersByTimeAsync(50);
      expect(scrambleProblem('333fm', scrambler.next('333fm')!)).toBeNull();
    }
  });
  it('says when the very first one is ready, and has saved ones ready after that', async () => {
    const scrambler = start(fake([], 100));
    expect(scrambler.next('444')).toBeNull();
    await vi.advanceTimersByTimeAsync(99);
    expect(onReady).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2);
    expect(onReady).toHaveBeenCalledOnce();
    const first = scrambler.next('444');
    await vi.advanceTimersByTimeAsync(2000);
    const nextVisit = start(() => new Promise(() => {}));
    const rest = Array.from({ length: 5 }, () => nextVisit.next('444'));
    expect(new Set([first, ...rest]).size).toBe(6);
    expect(rest).not.toContain(null);
    expect(nextVisit.next('444')).toBeNull();
  });
  it('keeps the good scrambles that the first version saved, and drops the wrong ones', async () => {
    const making = fake()('444');
    await vi.advanceTimersByTimeAsync(1);
    const good = await making;
    saved.set('cube-timer:next-scrambles:444', JSON.stringify([good, 'Dw2 Lw2']));
    saved.set('cube-timer:next-scrambles:222', JSON.stringify(["L F' U2 L' U2 L U' F2 U' L' U'"]));
    const scrambler = start(() => new Promise(() => {}));
    expect(scrambler.next('444')).toBe(good);
    expect(scrambler.next('444')).toBeNull();
    expect(scrambler.next('222')).toBeNull();
    expect([...saved.keys()]).toEqual(['cube-timer:scrambles']);
  });
  it('never gives the same scramble to two open tabs', async () => {
    const [one, two] = [start(fake()), start(() => new Promise(() => {}))];
    one.next('333');
    await vi.advanceTimersByTimeAsync(100);
    const seen = Array.from({ length: 10 }, () => [one.next('333'), two.next('333')]).flat();
    expect(new Set(seen).size).toBe(20);
  });
  it('takes nothing until there is one for every Multi-Blind cube', async () => {
    const scrambler = start(fake([], 10));
    expect(scrambler.next('333mbf', 40)).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(scrambler.next('333mbf', 40)).toBeNull();
    await vi.advanceTimersByTimeAsync(400);
    expect(new Set(scrambler.next('333mbf', 40)!.split('\n')).size).toBe(40);
  });
  it('makes the current event’s first, and later a few for each of the others', async () => {
    const asked: Source[] = [];
    const scrambler = start(fake(asked, 1000));
    expect(scrambler.next('fto')).toBeNull();
    await vi.advanceTimersByTimeAsync(1500);
    scrambler.next('444bf');
    await vi.advanceTimersByTimeAsync(3000);
    expect(asked.slice(0, 4)).toEqual(['fto', 'fto', '444', '444']);

    await vi.advanceTimersByTimeAsync(60_000);
    saved.clear();
    const later: Source[] = [];
    const visitor = start(fake(later, 1000));
    visitor.next('333');
    visitor.prepareAll();
    await vi.advanceTimersByTimeAsync(60_000);
    const made = (source: Source) => later.filter((s) => s === source).length;
    expect(made('333')).toBe(24);
    expect((['222', 'pyram', 'skewb', 'sq1', '444', 'fto'] as const).map(made)).toEqual([2, 2, 2, 2, 2, 2]);
  });
  it('never shows a wrong scramble from a solver', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const scrambler = start(async () => "L2 L' U9");
    expect(scrambler.next('333')).toBeNull();
    await vi.advanceTimersByTimeAsync(100);
    expect(scrambler.next('333')).toBeNull();
    expect(onFail).toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
  });
  it('tries again after a failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const generate = vi.fn(fake()).mockRejectedValueOnce(new Error('offline'));
    const scrambler = start(generate);
    scrambler.next('444');
    await vi.advanceTimersByTimeAsync(10);
    expect(onFail).toHaveBeenCalledOnce();
    scrambler.next('444');
    await vi.advanceTimersByTimeAsync(10);
    expect(scrambler.next('444')).not.toBeNull();
  });
});

describe('small puzzles', () => {
  it('have the right number of states', () => {
    expect(make2x2().size).toBe(3_674_160);
    expect(makePyraminx().size).toBe(933_120);
    expect(makeSkewb().size).toBe(3_149_280);
  });
  it('turn like a real 2x2: two scrambles for one state leave the same cube', () => {
    const puzzle = make2x2();
    for (let i = 0; i < 60; i++) {
      const state = puzzle.randomState();
      const nets = [11, 11, 12].map((length) => cubeNet(2, puzzle.scramble(state, length).join(' ')));
      expect(new Set(nets).size).toBe(1);
      expect(nets[0]).not.toBe(solved(2));
    }
  });
  it.each([
    ['pyraminx', makePyraminx],
    ['skewb', makeSkewb],
  ] as const)('turn like a real %s: two scrambles for one state agree in cubing.js too', async (name, make) => {
    const { puzzles } = await import('cubing/puzzles');
    const start = (await puzzles[name].kpuzzle()).defaultPattern();
    const puzzle = make();
    for (let i = 0; i < 60; i++) {
      const state = puzzle.randomState();
      const [a, b] = [11, 12].map((length) => start.applyAlg(puzzle.scramble(state, length).join(' ')));
      // cubing.js also follows how each Skewb centre is rotated, which cannot be seen on a real one.
      const visible = ({ patternData: { CENTERS, ...rest } }: typeof a) => ({ ...rest, centres: name === 'skewb' && CENTERS.pieces });
      expect(visible(a)).toEqual(visible(b));
    }
  });
});

describe('cubeNet', () => {
  const repeat = (alg: string, times: number) => Array(times).fill(alg).join(' ');
  it.each([
    [3, 'R U', 105],
    [3, "R U R' U'", 6],
    [3, "R U2 D' B D'", 1260],
    [2, "R' D' R D", 6],
    [5, 'x y', 3],
    [4, 'Rw Lw', 4],
  ])('on a %i, %s comes home after %i times and not before', (size, alg, times) => {
    expect(cubeNet(size, repeat(alg, times))).toBe(solved(size));
    for (let i = 1; i < times; i++) if (times % i === 0) expect(cubeNet(size, repeat(alg, i))).not.toBe(solved(size));
  });
  it('shows the checkerboard and an R turn as they look in the hand', () => {
    expect(cubeNet(3, 'R2 L2 U2 D2 F2 B2').slice(0, 9)).toBe('UDUDUDUDU');
    expect(cubeNet(3, 'R').slice(0, 9)).toBe('UUFUUFUUF');
    expect(cubeNet(3, 'R').slice(18, 27)).toBe('FFDFFDFFD');
  });
  it('refuses moves it does not know', () => {
    expect(() => cubeNet(3, 'R M U')).toThrow('M');
  });
});
