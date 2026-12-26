import { expect, test } from 'vitest';
import { applyAlg, SOLVED } from '../core/cube3';
import { cubeNet, FACES } from '../core/cubeNet';
import { kindOf, readMoves, withoutScramble, type Kind } from './typed';

const read = (text: string, kind: Kind = 3, isScramble = false) => readMoves(text, kind, { isScramble }).join(' ');
const problem = (text: string, kind: Kind, isScramble = false) => {
  try {
    return read(text, kind, isScramble);
  } catch (error) {
    return (error as Error).message;
  }
};

test('reads a 3x3 the ways people write it', () => {
  expect(read("R U R’ U' // sexy\n(r U2') Rw m x Y'")).toBe("R U R' U' r U2 r M x y'");
  expect(read("RUR'U'R'FR2U'")).toBe("R U R' U' R' F R2 U'");
  expect(read("R3 U'2 F1")).toBe("R' U2 F");
  expect(read("r Rw2 l'", 3, true)).toBe("Rw Rw2 Lw'");
});

test('reads what the other puzzles have', () => {
  expect(read("Rw r 3Rw' 2R2 3l M x", 4)).toBe("Rw Rw 3Rw' 2R2 3Lw M x");
  expect(read("R2U3RwU", 4)).toBe('R2 U 3Rw U');
  expect(read("3Rw 3u' Fw2", 6, true)).toBe("3Rw 3Uw' Fw2");
  expect(read("R U2 L' z", 2)).toBe("R U2 L' z");
  expect(read("U L' R2 B u l' [R]' y", 'pyraminx')).toBe("U L' R' B u l' [R]' y");
});

test('names what is no move there', () => {
  expect(problem('R U Q2 F', 3)).toBe('“Q2” is not a valid move on a 3x3.');
  expect(problem("RUR'K", 3)).toBe('“K” is not a valid move on a 3x3.');
  expect(problem('R4', 3)).toBe('“R4” is not a valid move on a 3x3.');
  expect(problem("R U''", 3)).toBe("“U''” is not a valid move on a 3x3.");
  expect(problem('hello', 'pyraminx')).toContain('is not a valid move on a Pyraminx.');
  // A move of another puzzle.
  expect(problem('R Rw U', 2)).toBe('“Rw” is not a valid move on a 2x2.');
  expect(problem('r', 2)).toBe('“r” is not a valid move on a 2x2.');
  expect(problem('M', 2)).toBe('“M” is not a valid move on a 2x2.');
  expect(problem('3Rw', 3)).toBe('“3Rw” is not a valid move on a 3x3.');
  expect(problem('4Rw', 4)).toBe('“4Rw” is not a valid move on a 4x4.');
  expect(problem('U F', 'pyraminx')).toBe('“F” is not a valid move on a Pyraminx.');
  expect(problem('U Rw', 'pyraminx')).toBe('“Rw” is not a valid move on a Pyraminx.');
  expect(problem("U y'", 'pyraminx', true)).toContain("“y'” turns the whole Pyraminx.");
});

test('knows which events it can read', () => {
  expect((['333', '222', '444', '333oh', '777', 'pyram', 'skewb', 'minx', '333mbf'] as const).map(kindOf)).toEqual([3, 2, 4, 3, 7, 'pyraminx', 'skewb', null, null]);
});

test('every move of a scramble can be drawn', () => {
  const net = (alg: string) => [...applyAlg(SOLVED, alg)].map((face) => FACES[face]).join('');
  for (const alg of ["Rw U M E' S2 x F", 'Lw Uw2 Dw Bw M2']) expect(cubeNet(3, read(alg, 3, true))).toBe(net(alg));
  expect(cubeNet(4, "2R' Rw R'")).toBe(cubeNet(4, ''));
});

test('leaves out the scramble at the top of a whole reconstruction', () => {
  const scramble = "R2 U Fw' Uw2";
  expect(withoutScramble(`${scramble}\n\nx' // inspection\nR U // white`, scramble).trim()).toBe("x' // inspection\nR U // white");
  expect(withoutScramble("R2  U Fw'\nUw2", scramble)).toBe('');
  for (const text of ["R2 U Fw' Uw2'", "R2 U Fw'", 'R U', '']) expect(withoutScramble(text, scramble)).toBe(text);
  expect(withoutScramble('R U', '')).toBe('R U');
});
