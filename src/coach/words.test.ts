import { expect, test } from 'vitest';
import type { Plan, PlanStep } from './plan';
import { reasonOf } from './words';

test('says that the back is not turned only when that is so', () => {
  const at = { where: 'top front right', hidden: false };
  const about = (alg: string) => {
    const step: PlanStep = { id: 'pair', part: 1, name: 'Pair', moves: alg.split(' '), facts: { corner: at, edge: at, slot: 'back right' } };
    return reasonOf(step, { bottom: 0 } as Plan);
  };
  expect(about("y R' U R")).toContain('goes in at the back right without turning the back.');
  expect(about("y B U' B'")).toContain('goes in at the back right.');
  expect(about("R' U R")).toContain('Goes in at the back right.');
});
