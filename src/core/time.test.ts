import { describe, expect, it } from 'vitest';
import { averageOf, formatMs, formatSolve, truncateTime } from './time';
import type { Penalty, Solve } from './types';

const solve = (ms: number, penalty: Penalty = 0): Solve => ({
  id: String(ms), event: '333', ms, penalty, scramble: '', at: 0, source: 'keyboard', where: 'main',
});

describe('WCA time rules', () => {
  it('cuts to hundredths instead of rounding', () => {
    expect(formatMs(12_349.9)).toBe('12.34');
    expect(formatMs(59_999)).toBe('59.99');
  });
  it('does not lose a hundredth to binary rounding', () => {
    expect(truncateTime(12_339.999999999998)).toBe(12_340);
  });
  it('cuts to whole seconds from ten minutes', () => {
    expect(formatMs(599_990)).toBe('9:59.99');
    expect(formatMs(600_990)).toBe('10:00');
    expect(formatMs(3_725_000)).toBe('1:02:05');
  });
  it('shows penalties', () => {
    expect(formatSolve(solve(12_340, 2000))).toBe('14.34+');
    expect(formatSolve(solve(12_340, 'dnf'))).toBe('DNF (12.34)');
  });
});

describe('averages', () => {
  const five = [12_340, 13_020, 11_870, 14_100, 12_650].map((ms) => solve(ms));
  it('drops the best and worst of five', () => expect(averageOf(five, 5)).toBe(12_670));
  it('waits until there are enough solves', () => expect(averageOf(five.slice(1), 5)).toBeNull());
  it('counts one DNF as the worst solve, and two as a DNF average', () => {
    const one = [solve(1000, 'dnf'), ...five.slice(1)];
    expect(averageOf(one, 5)).toBe(13_260); // 13.02, 12.65 and 14.10, rounded up from 13.2566
    expect(averageOf([solve(1000, 'dnf'), solve(2000, 'dnf'), ...five.slice(2)], 5)).toBe('dnf');
  });
  it('drops five from each end of an average of 100', () => {
    const hundred = Array.from({ length: 100 }, (_, i) => solve(i < 5 ? 1000 : i < 95 ? 10_000 : 90_000));
    expect(averageOf(hundred, 100)).toBe(10_000);
  });
});
