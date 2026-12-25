import { describe, expect, it } from 'vitest';
import { formatSolve } from './score';
import { formatMs, parseTyped, truncateTime } from './time';
import { parseResult } from './typed';

describe('WCA time rules', () => {
  it('cuts to hundredths instead of rounding', () => {
    expect(formatMs(12_349.9)).toBe('12.34');
    expect(formatMs(59_999)).toBe('59.99');
    expect(formatMs(12_349.9, 1)).toBe('12.3');
    expect(formatMs(12_349.9, 0)).toBe('12');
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
    expect(formatSolve({ event: '333', ms: 12_340, penalty: 2000 })).toBe('14.34+');
    expect(formatSolve({ event: '333', ms: 12_340, penalty: 'dnf' })).toBe('DNF (12.34)');
  });
});

it('reads typed times', () => {
  const read = (text: string) => {
    const result = parseTyped(text);
    return result && formatSolve({ event: '333', ...result });
  };
  expect(['1234', '5', '10523', '12.34', '1:05.23', '12,3', '1234+', 'dnf', 'DNF(9.87)', ' 987 '].map(read)).toEqual([
    '12.34', '0.05', '1:05.23', '12.34', '1:05.23', '12.30', '14.34+', 'DNF', 'DNF (9.87)', '9.87',
  ]);
  expect(['', 'abc', '0', '17523', '1:', '1.2.3', '+'].map(read)).toEqual(Array(7).fill(null));
});

it('reads typed results for moves and Multi-Blind', () => {
  expect(parseResult('333fm', '28')).toEqual({ ms: 0, penalty: 0, moves: 28 });
  expect(parseResult('333fm', '12.34')).toBeNull();
  expect(parseResult('333mbf', '9/10 52:30')).toEqual({ ms: 3_150_000, penalty: 0, multi: { solved: 9, attempted: 10 } });
  expect(parseResult('333mbf', '11/10 52:30')).toBeNull();
});
