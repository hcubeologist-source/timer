import { expect, test } from 'vitest';
import { readChoices } from './choices';

test('starts with something useful for most people', () => {
  expect(readChoices(null)).toMatchObject({ colours: [0], covered: false, help: 'guide', spoken: false, method: 'yau', inRounds: true, speed: 1 });
  expect(readChoices(undefined).sets['333']).toContain('full-pll');
});

test('keeps what is valid and drops the rest', () => {
  const read = readChoices({ colours: [3, 3, 9, 'x'], sets: { '333': ['zbll', 'nonsense'], '222': 4 }, unknown: ['zbll:ZBLL U 1', 7], help: 'loud', spoken: 1, covered: true });
  expect(read.colours).toEqual([3]);
  expect(read.sets['333']).toEqual(['2-look-oll', '2-look-pll', 'zbll']);
  expect(read.sets['222']).toEqual(['ortega', 'cll']);
  expect(read.unknown).toEqual(['zbll:ZBLL U 1']);
  expect(read).toMatchObject({ help: 'guide', spoken: false, covered: true });
  expect(readChoices({ method: 'redux', inRounds: false, speed: 2 })).toMatchObject({ method: 'redux', inRounds: false, speed: 2 });
  expect(readChoices({ method: 'k4', inRounds: 1, speed: 9 })).toMatchObject({ method: 'yau', inRounds: true, speed: 1 });
  expect(readChoices({ colours: [] }).colours).toEqual([0]);
});
