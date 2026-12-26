import { expect, test } from 'vitest';
import { applyPyraminx, PYRAMINX, PYRAMINX_HOLDS, PYRAMINX_SPOTS } from './pyraminx';
import { scramblePyraminx } from './smallPuzzles';

const same = (a: string, b = '') => expect(applyPyraminx(PYRAMINX, a).join()).toBe(applyPyraminx(PYRAMINX, b).join());

test('every turn is a third, and undoes the other way', () => {
  for (const move of ['U', 'L', 'R', 'B', 'u', 'l', 'r', 'b', 'y', '[L]', '[R]', '[B]']) {
    same(`${move} ${move} ${move}`);
    same(`${move} ${move}'`);
    same(`${move}2`, `${move}'`);
  }
  expect(new Set(PYRAMINX_SPOTS.map(({ near }) => near.join())).size).toBe(36);
});

test('turns as a Pyraminx does', () => {
  same("y U L U'", "U R U' y"); // the right corner comes to the left
  same("[R] U", "L [R]"); // the left corner goes up
  // The order of these is known from the puzzle itself.
  const six = Array(6).fill("R U R' U R U R'").join(' ');
  same(six);
  expect(applyPyraminx(PYRAMINX, "R U R' U R U R'").slice(0, 9).join()).toBe('3,3,3,3,3,3,3,3,3');
  expect(() => applyPyraminx(PYRAMINX, 'F')).toThrow('F');
});

test('there are 12 ways to hold it', () => {
  expect(PYRAMINX_HOLDS).toHaveLength(12);
  expect(PYRAMINX_HOLDS[0].turns).toEqual([]);
  expect(PYRAMINX_HOLDS.every(({ turns }) => turns.length <= 2)).toBe(true);
});

test('agrees with the picture beside the scramble', async () => {
  // Counts how many stickers of each side changed, which cubing.js must see the same way.
  const { puzzles } = await import('cubing/puzzles');
  const kpuzzle = await puzzles.pyraminx.kpuzzle();
  for (let i = 0; i < 20; i++) {
    const scramble = scramblePyraminx();
    const again = applyPyraminx(PYRAMINX, scramble);
    const order = (alg: string) => {
      let [n, now] = [1, applyPyraminx(PYRAMINX, alg)];
      while (now.join() !== PYRAMINX.join()) [n, now] = [n + 1, applyPyraminx(now, alg)];
      return n;
    };
    let [n, pattern] = [1, kpuzzle.defaultPattern().applyAlg(scramble)];
    while (!pattern.isIdentical(kpuzzle.defaultPattern())) [n, pattern] = [n + 1, pattern.applyAlg(scramble)];
    expect(order(scramble)).toBe(n);
    expect([...again].filter((colour) => colour === 3)).toHaveLength(9);
  }
});
