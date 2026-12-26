import { expect, test } from 'vitest';
import { applyAlg, SOLVED } from './cube3';
import { applyAlg4, asCube3, onCube4, SOLVED4 } from './cube4';
import { cubeNet, FACES } from './cubeNet';

const FACE_TURNS = [...'URFDLB'].flatMap((face) => ['', "'", '2'].flatMap((way) => [face + way, `${face}w${way}`, `3${face}w${way}`]));
const some = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];
const many = (n: number, from: readonly string[]) => Array.from({ length: n }, () => some(from)).join(' ');

test('turns the way the picture beside the scramble does', () => {
  for (let i = 0; i < 20; i++) {
    const scramble = many(40, [...FACE_TURNS, 'x', "y'", 'z2']);
    expect([...applyAlg4(SOLVED4, scramble)].map((face) => FACES[face]).join('')).toBe(cubeNet(4, scramble));
  }
});

test('single layers and the middle', () => {
  const same = (a: string, b: string) => expect(applyAlg4(SOLVED4, a).join()).toBe(applyAlg4(SOLVED4, b).join());
  same('2R', "Rw R'");
  same("2L'", "Lw' L");
  same('M', "x' R L'");
  same('3Rw', 'x L');
  same("E2 S'", "Dw2 D2 Uw2 U2 Fw' F Bw B'");
  for (const wrong of ['4R', '3R', 'Mw', 'r', '2x']) expect(() => applyAlg4(SOLVED4, wrong)).toThrow(wrong);
});

test('is a 3x3 as long as nothing inside is turned', () => {
  const moves = [...'URFDLBurfdlbMESxyz'].flatMap((letter) => ['', "'", '2'].map((way) => letter + way));
  for (let i = 0; i < 20; i++) {
    const alg = many(25, moves).split(' ');
    expect(asCube3(applyAlg4(SOLVED4, alg.map(onCube4).join(' ')))!.join()).toBe(applyAlg(SOLVED, alg.join(' ')).join());
  }
  expect(asCube3(applyAlg4(SOLVED4, 'Rw'))).toBeNull();
  // The parity algorithms leave the centres and edges done.
  expect(asCube3(applyAlg4(SOLVED4, "Rw U2 x Rw U2 Rw U2 Rw' U2 Lw U2 Rw' U2 Rw U2 Rw' U2 Rw'"))).not.toBeNull();
  expect(asCube3(applyAlg4(SOLVED4, 'Rw2 F2 U2 Rw2 R2 U2 F2 Rw2'))).not.toBeNull();
});
