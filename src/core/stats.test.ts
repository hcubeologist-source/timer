import { describe, expect, it } from 'vitest';
import { averageText } from './averageText';
import { DNF, formatChange, formatScore, formatSolve, scoreOf } from './score';
import { bestHistory, histogram, nextAverageOf5, recentChange, rollingAverages, shareBeaten, summarize } from './stats';
import type { Solve } from './types';

const solve = (ms: number, rest: Partial<Solve> = {}): Solve => ({
  id: String(Math.random()), session: '333', event: '333', ms, penalty: 0, scramble: 'R U', at: ms, source: 'keyboard', ...rest,
});
const last = (scores: number[], size: number) => rollingAverages(scores, size).at(-1);

describe('averages', () => {
  const five = [12_340, 13_020, 11_870, 14_100, 12_650];
  it('drops the best and worst of five', () => expect(last(five, 5)).toBe(12_670));
  it('waits until there are enough solves', () => expect(last(five.slice(1), 5)).toBeNull());
  it('counts one DNF as the worst solve, and two as a DNF average', () => {
    expect(last([DNF, ...five.slice(1)], 5)).toBe(13_260); // 13.02, 12.65 and 14.10, rounded up from 13.2566
    expect(last([DNF, DNF, ...five.slice(2)], 5)).toBe(DNF);
  });
  it('drops nothing from a mean of three', () => {
    expect(last([10_000, 11_000, 15_000], 3)).toBe(12_000);
    expect(last([10_000, 11_000, DNF], 3)).toBe(DNF);
  });
  it('drops five from each end of an average of 100', () => {
    expect(last(Array.from({ length: 100 }, (_, i) => (i < 5 ? 1000 : i < 95 ? 10_000 : 90_000)), 100)).toBe(10_000);
  });
  it('gives the same answer as sorting every window from scratch', () => {
    const scores = Array.from({ length: 400 }, (_, i) => ((i * 7919) % 101 === 0 ? DNF : 8000 + ((i * 7919) % 997) * 10));
    for (const size of [5, 12, 50, 100]) {
      const trim = Math.ceil(size * 0.05);
      const slow = scores.map((_, i) => {
        if (i < size - 1) return null;
        const kept = scores.slice(i - size + 1, i + 1).sort((a, b) => a - b).slice(trim, size - trim);
        return kept.includes(DNF) ? DNF : Math.round(kept.reduce((a, b) => a + b, 0) / kept.length / 10) * 10;
      });
      expect(rollingAverages(scores, size)).toEqual(slow);
    }
  });
});

describe('what the next solve can do', () => {
  it('gives the best and worst possible ao5, and the time that beats the record', () => {
    const next = nextAverageOf5([10_000, 11_000, 12_000, 13_000], 11_500)!;
    expect(next).toMatchObject({ best: 11_000, worst: 12_000 });
    const beat = next.toBeat as number;
    expect(last([10_000, 11_000, 12_000, 13_000, beat], 5)).toBeLessThan(11_500);
    expect(last([10_000, 11_000, 12_000, 13_000, beat + 10], 5)).toBeGreaterThanOrEqual(11_500);
  });
  it('knows when the record is safe, or already beaten', () => {
    expect(nextAverageOf5([10_000, 11_000, 12_000, 13_000], 9000)!.toBeat).toBeNull();
    expect(nextAverageOf5([10_000, 11_000, 12_000, 13_000], 12_500)!.toBeat).toBe('any');
    expect(nextAverageOf5([10_000, 11_000, 12_000], 9000)).toBeNull();
  });
});

describe('events that are not only a time', () => {
  it('ranks Multi-Blind by points, then time, then cubes missed', () => {
    const multi = (solved: number, attempted: number, minutes: number) =>
      scoreOf(solve(minutes * 60_000, { event: '333mbf', multi: { solved, attempted } }));
    const ranked = [multi(10, 10, 50), multi(9, 9, 40), multi(10, 11, 45), multi(2, 2, 5), multi(2, 4, 1)];
    expect(ranked).toEqual([...ranked].sort((a, b) => a - b));
    expect(multi(1, 2, 5)).toBe(DNF);
    expect(multi(4, 9, 30)).toBe(DNF);
    expect(formatScore(multi(10, 11, 45), 'multi')).toBe('10/11 45:00');
  });
  it('averages moves to two decimals', () => {
    const fmc = [25, 27, 28].map((moves) => solve(0, { event: '333fm', moves }));
    const { averages } = summarize(fmc);
    expect(formatScore(averages[0].current, 'moves', true)).toBe('26.67');
    expect(formatSolve(fmc[0])).toBe('25');
  });
});

it('summarises a session', () => {
  const solves = [12_000, 10_000, 14_000, 9000].map((ms) => solve(ms));
  const summary = summarize([...solves, solve(5000, { penalty: 'dnf' })]);
  expect(summary).toMatchObject({ best: 9000, bestIndex: 3, worst: 14_000, mean: 11_250, finished: 4 });
  expect(bestHistory(solves, summary.scores).map((s) => s.ms)).toEqual([12_000, 10_000, 9000]);
  expect(averageText(solves.slice(0, 3), 12_000).split('\n')[0]).toBe('3x3 mo3: 12.00');
  expect(summarize([])).toMatchObject({ best: null, mean: null, finished: 0 });
});

it('puts every finished solve in exactly one bar', () => {
  const scores = Array.from({ length: 300 }, (_, i) => 9000 + ((i * 37) % 60) * 100).concat(90_000, DNF);
  const bins = histogram(scores);
  expect(bins.reduce((sum, bin) => sum + bin.count, 0)).toBe(301);
  expect(bins.length).toBeLessThanOrEqual(17);
  expect(bins.at(-1)!.to).toBe(Infinity);
  expect(histogram([])).toEqual([]);
});

describe('how the last solve and the latest solves compare', () => {
  it('counts the share of other results the last one beat', () => {
    expect(shareBeaten([10, 20, 30, 40, 50, 35])).toBe(0.4);
    expect(shareBeaten([10, 20, 30, 40, DNF, 35])).toBe(0.4); // a DNF counts as beaten
    expect(shareBeaten([10, 20, 30, 40, 50, 50])).toBe(0);
  });
  it('says nothing about a DNF, or with too few others', () => {
    expect([shareBeaten([10, 20, 30, 40, 50, DNF]), shareBeaten([10, 20, 30]), shareBeaten([])]).toEqual([null, null, null]);
  });
  it('compares the latest solves with the ones before them, without DNFs', () => {
    expect(recentChange([99, 10, 20, DNF, 30, 40, 50], 3)).toEqual({ now: 40, before: 15 });
    expect(recentChange([10, 20, 30], 2)).toBeNull();
    expect(recentChange([DNF, DNF, 30, 40], 2)).toBeNull();
  });
  it('writes a change with its sign', () => {
    expect([1230, -350, 4, 0].map((change) => formatChange(change, 'time'))).toEqual(['+1.23', '−0.35', '0.00', '0.00']);
  });
});
