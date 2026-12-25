import { describe, expect, it } from 'vitest';
import { guessEvent, readCsTimerCsv } from './importCsv';
import { formatSolve } from './time';

// Made-up rows in csTimer's format. Personal exports are never added to the repository.
const file = [
  'No.;Time;Comment;Scramble;Date;P.1;P.2',
  "1;21.40;;B R' L BR;2025-03-04 15:07:00;10.00;11.40",
  '2;1:12.50+;"misturn; then ""saved"" it";D BL F;2025-03-04 15:09:00;70.50;',
  "3;DNF(33.33);;U BR' L;2025-03-04 15:11:30;33.33;",
  '4;oops;;U;2025-03-04 15:12:00;;',
].join('\r\n');

describe('csTimer CSV', () => {
  const result = readCsTimerCsv(file);
  it('reads times and penalties so they display as they did in csTimer', () => {
    expect(result.solves.map(formatSolve)).toEqual(['21.40', '1:12.50+', 'DNF (33.33)']);
    expect(result.solves[1]).toMatchObject({ ms: 70_500, penalty: 2000 });
  });
  it('keeps notes that contain semicolons and quotes', () => {
    expect(result.solves[1].comment).toBe('misturn; then "saved" it');
  });
  it('uses local time, and counts from the end of the solve', () => {
    expect(result.solves[0].at).toBe(new Date(2025, 2, 4, 15, 7, 0).getTime() + 21_400);
  });
  it('keeps the order of results that were typed in quickly', () => {
    const typed = [
      'No.;Time;Comment;Scramble;Date;P.1',
      "1;20.70;;U BR;2025-03-05 10:00:50;20.70",
      "2;1:00.10;;U BL;2025-03-05 10:00:11;1:00.10", // saved in the same second as the first
      "3;30.00;;U BL;2025-03-05 10:00:55;30.00",
    ].join('\r\n');
    const at = readCsTimerCsv(typed).solves.map((s) => s.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(new Set(at).size).toBe(3);
  });
  it('reports lines it cannot read', () => expect(result.skipped).toEqual(['4']));
  it('gives the same solve the same id every time', () => {
    expect(readCsTimerCsv(file).solves.map((s) => s.id)).toEqual(result.solves.map((s) => s.id));
  });
  it('recognises the puzzle from its moves', () => {
    expect(result.event).toBe('fto');
    expect(guessEvent(["R U2 F' B2"])).toBe('333');
    expect(guessEvent(["B' R L"])).toBe('333');
    expect(guessEvent(['Rw U'])).toBeNull();
    expect(guessEvent(["R U2 F'"])).toBeNull(); // most likely 2x2
    expect(guessEvent([])).toBeNull();
  });
  it('refuses other files', () => expect(() => readCsTimerCsv('a,b\n1,2')).toThrow());
});
