import { expect, test } from 'vitest';
import { SPOTS } from '../core/cube3';
import { after, HOME, movesOf, split, undone, uprightAfter, type Cube } from './cube';
import { casesOf, LIST_IDS, type ListId } from './lists';

const faceOf = (sticker: number) => Math.floor(sticker / 9);
const sizeOf = (place: number) => SPOTS[place].at.filter((n) => n !== 0).length;
const places = [...HOME];
const isTopLayer = (place: number) => faceOf(place) === 0 || (faceOf(place) !== 3 && place % 9 < 3);
const below = places.filter((place) => !isTopLayer(place) && sizeOf(place) > 1);
const pieces = (cube: Cube, among: number[]) => new Set(among.filter((place) => cube[place] !== place).map((place) => SPOTS[place].at.join())).size;
/** The cube an algorithm is for, and the cube after it, both held upright. */
const stateFor = (alg: string) => {
  const moves = movesOf(split(alg));
  return undone(after(moves, uprightAfter(moves).moves));
};
const corners = (face: number) => places.filter((place) => faceOf(place) === face && sizeOf(place) === 3);
const isOne = (cube: Cube, among: number[]) => new Set(among.map((place) => faceOf(cube[place]))).size === 1;
/** Sides whose two lower corners go together. */
const bars = (cube: Cube) => [1, 2, 4, 5].filter((face) => isOne(cube, [face * 9 + 6, face * 9 + 8])).length;

const IS_FOR: Partial<Record<ListId, (cube: Cube) => boolean>> = {
  f2l: (cube) => pieces(cube, below) <= 2,
  'ortega-oll': (cube) => isOne(cube, corners(3)),
  pbl: (cube) => isOne(cube, corners(3)) && isOne(cube, corners(0)),
  cll: (cube) => isOne(cube, corners(3)) && bars(cube) === 4,
  'eg-1': (cube) => isOne(cube, corners(3)) && bars(cube) === 1,
  'eg-2': (cube) => isOne(cube, corners(3)) && bars(cube) === 0,
  'leg-1': (cube) => isOne(cube, corners(3)) && bars(cube) === 1,
};
for (const list of ['wv', 'sv', 'vls', 'zbls'] as const) IS_FOR[list] = (cube) => pieces(cube, below) <= 2;
for (const list of ['tcll-plus', 'tcll-minus'] as const) {
  IS_FOR[list] = (cube) => corners(3).filter((place) => faceOf(cube[place]) === 3).length === 3;
}

test.each(LIST_IDS)('every algorithm of %s starts from what its list is for', (list) => {
  const fits = IS_FOR[list] ?? ((cube: Cube) => pieces(cube, below) === 0);
  const wrong = casesOf(list).filter(({ algs }) => !fits(stateFor(algs[0]))).map(({ name }) => name);
  expect(wrong).toEqual([]);
});

test('every case is there once', () => {
  for (const list of LIST_IDS) {
    const names = casesOf(list).map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  }
});
