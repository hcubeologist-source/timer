import { describe, expect, it } from 'vitest';
import { guessEvent, readFile, writeBackup, writeCsv } from './files';
import { formatSolve } from './score';
import type { Solve } from './types';

// Made-up rows in csTimer's format. Personal exports are never added to the repository.
const csv = [
  'No.;Time;Comment;Scramble;Date;P.1;P.2',
  "1;21.40;;B R' L BR;2025-03-04 15:07:00;10.00;11.40",
  '2;1:12.50+;"misturn; then ""saved"" it";D BL F;2025-03-04 15:09:00;70.50;',
  "3;DNF(33.33);;U BR' L;2025-03-04 15:11:30;33.33;",
  '4;oops;;U;2025-03-04 15:12:00;;',
].join('\r\n');

const sessionsIn = (text: string) => {
  const file = readFile(text);
  if (file.from !== 'csTimer') throw new Error('expected a csTimer file');
  return file.sessions;
};
const show = (solves: { ms: number; penalty: Solve['penalty'] }[]) =>
  solves.map((solve) => formatSolve({ event: 'fto', ...solve }));

describe('csTimer CSV', () => {
  const [session] = sessionsIn(csv);
  it('reads times and penalties so they display as they did in csTimer', () => {
    expect(show(session.solves)).toEqual(['21.40', '1:12.50+', 'DNF (33.33)']);
    expect(session.solves[1]).toMatchObject({ ms: 70_500, penalty: 2000 });
  });
  it('keeps notes that contain semicolons and quotes', () => {
    expect(session.solves[1].comment).toBe('misturn; then "saved" it');
  });
  it('uses local time, and counts from the end of the solve', () => {
    expect(session.solves[0].at).toBe(new Date(2025, 2, 4, 15, 7, 0).getTime() + 21_400);
  });
  it('keeps the order of results that were typed in quickly', () => {
    const typed = [
      'No.;Time;Comment;Scramble;Date;P.1',
      '1;20.70;;U BR;2025-03-05 10:00:50;20.70',
      '2;1:00.10;;U BL;2025-03-05 10:00:11;1:00.10', // saved in the same second as the first
      '3;30.00;;U BL;2025-03-05 10:00:55;30.00',
    ].join('\r\n');
    const at = sessionsIn(typed)[0].solves.map((s) => s.at);
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(new Set(at).size).toBe(3);
  });
  it('counts lines it cannot read', () => expect(session.skipped).toBe(1));
});

describe('csTimer full export', () => {
  const at = new Date(2025, 2, 4, 15, 7, 0).getTime() / 1000;
  const text = JSON.stringify({
    session1: [[[0, 21_403], "B R' L BR", '', at], [[-1, 9000], 'U', 'pop', at + 60]],
    session2: JSON.stringify([[[2000, 61_000, 30_000], 'R U2', '', at], ['broken']]),
    session3: [],
    properties: {
      sessionData: JSON.stringify({
        1: { name: 'Octahedron', rank: 2, opt: { scrType: 'ftoso' } },
        2: { name: 'One hand', rank: 1, opt: { scrType: '333oh' } },
      }),
    },
  });
  it('brings every session over in the order shown in csTimer', () => {
    const sessions = sessionsIn(text);
    expect(sessions.map(({ name, event, skipped }) => [name, event, skipped])).toEqual([
      ['One hand', '333oh', 1],
      ['Octahedron', 'fto', 0],
    ]);
    expect(show(sessions[0].solves)).toEqual(['1:03.00+']);
    expect(show(sessions[1].solves)).toEqual(['21.40', 'DNF (9.00)']);
    expect(sessions[1].solves[1].comment).toBe('pop');
  });
  it('brings over the turns a smart cube recorded, if they fit the scramble', () => {
    const session = (turns: string) =>
      JSON.stringify({ session1: [[[0, 600], "R U2 F' L", '', at, [turns, '333']]], properties: {} });
    const good = "L'@0 F@200 U2@400 R'@600";
    expect(sessionsIn(session(good))[0].solves[0].turns).toBe(good);
    expect(sessionsIn(session("L'@0 F@200 U@400 R'@600"))[0].solves[0].turns).toBeUndefined();
    expect(sessionsIn(session(good))[0].solves[0].id).toBe(`cstimer:${at * 1000}:600`);
  });
  it('gives a solve the same id as the CSV file does, so nothing is imported twice', () => {
    expect(sessionsIn(text)[1].solves[0].id).toBe(sessionsIn(csv)[0].solves[0].id);
  });
});

describe('own files', () => {
  const solve: Solve = {
    id: 'a', session: 's', event: '333', ms: 12_345.6, penalty: 2000, scramble: 'R U', at: Date.UTC(2027, 0, 5), source: 'keyboard',
    comment: 'a; b',
  };
  it('reads its own backup and leaves out damaged entries', () => {
    const session = { id: 's', name: 'Home', event: '333' as const, createdAt: 1 };
    const backup = JSON.parse(writeBackup([solve], [session], { theme: 'dark' }));
    backup.solves.push({ id: 'b' });
    expect(readFile(JSON.stringify(backup))).toEqual({
      from: 'backup', solves: [solve], sessions: [session], settings: { theme: 'dark' },
    });
  });
  it('writes a CSV that reads back the same', () => {
    const [session] = sessionsIn(writeCsv([solve, { ...solve, penalty: 'dnf', at: solve.at + 60_000 }]));
    expect(show(session.solves)).toEqual(['14.34+', 'DNF (12.34)']);
    expect(session.solves[0].comment).toBe('a; b');
  });
  it('refuses other files', () => {
    expect(() => readFile('a,b\n1,2')).toThrow('neither');
    expect(() => readFile('{"a":1}')).toThrow('neither');
    expect(() => readFile('null')).toThrow('neither');
  });
});

it('recognises each puzzle from its moves', () => {
  const long = (moves: string, times: number) => Array(times).fill(moves).join(' ');
  const cases: [string, string | null][] = [
    ["R U2 F' B2", '333'], ["B' R L D", '333'], ["R U2 F' R2'", '222'], ["B' U L B' L U' b' r u", 'pyram'],
    ["U L U L' R B' L", 'skewb'], ["B' L' BR D BL' U'", 'fto'], ['R-- D++ U', 'minx'], ['(1, 0) / (-3, 0) /', 'sq1'],
    ['U6+ R1- ALL0+ y2 UR5-', 'clock'], ["R' U' R D2 R L' B2 Rw2 Dw2", '333bf'], [long("Rw U2 F' Uw2", 11), '444'],
    [long("Rw U2 Dw' Bw2", 15), '555'], [long("3Rw U2 Dw' Bw2", 20), '666'], [long("3Rw U2 Dw' 3Bw2", 25), '777'],
    ['hello there', null],
  ];
  for (const [scramble, event] of cases) expect([scramble, guessEvent([scramble, ''])]).toEqual([scramble, event]);
  expect(guessEvent([])).toBeNull();
});
