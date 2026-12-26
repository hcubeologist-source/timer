import { expect, test } from 'vitest';
import { FACES } from '../core/cubeNet';
import { after, movesOf, split, undone, uprightAfter } from './cube';
import { casesOf, type ListId } from './lists';
import { pictureOf } from './pictures';
import data from './pictures.json';

const fillsOf = (inside: string) => [...inside.matchAll(/fill="(#\w+)"/g)].map(([, colour]) => colour);

test('every case has a picture with all of its colours', () => {
  for (const list of Object.keys(data.lists) as ListId[]) {
    expect(data.lists[list as keyof typeof data.lists]).toHaveLength(casesOf(list).length);
    for (const { name } of casesOf(list)) {
      const { box, inside } = pictureOf(list, name);
      expect(box).toMatch(/^0 0 \d+ \d+$/);
      expect(inside).not.toMatch(/undefined|"#"/);
    }
  }
});

test('the pictures show what the algorithms are for', () => {
  /** The colours of the home page with yellow on top and green in front. */
  const colours: Record<string, string> = { U: '#ffd23f', D: '#f4f4f2', F: '#2bd06f', B: '#4b86ff', R: '#ff8a1f', L: '#ff4a3d' };
  // The top row by row, then the back and the front in turn from left to right, then the left and the right from the back on.
  const [R, F, L, B] = [1, 2, 4, 5].map((face) => face * 9);
  const places = [...Array(9).keys(), ...[0, 1, 2].flatMap((i) => [B + 2 - i, F + i]), ...[0, 1, 2].flatMap((i) => [L + i, R + 2 - i])];
  for (const list of ['full-pll', 'zbll'] as const) {
    for (const { name, algs: [alg] } of casesOf(list)) {
      const moves = movesOf(split(alg));
      const cube = undone(after(moves, uprightAfter(moves).moves));
      expect(fillsOf(pictureOf(list, name).inside).slice(0, 21), `${list} ${name}`).toEqual(places.map((place) => colours[FACES[Math.floor(cube[place] / 9)]]));
    }
  }
});
