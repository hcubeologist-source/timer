import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { SolveStore } from './store';
import type { Solve } from './types';

const solve = (id: string, at: number): Solve => ({
  id, event: '333', ms: 10_000, penalty: 0, scramble: 'R U', at, source: 'gan-timer', where: 'another app',
});

it('keeps solves after the page is reopened, newest first', async () => {
  const first = new SolveStore('reopen');
  await first.put(solve('a', 1));
  await first.put(solve('b', 2));
  expect((await new SolveStore('reopen').all()).map((s) => s.id)).toEqual(['b', 'a']);
});

it('updates, deletes and restores a solve in place', async () => {
  const store = new SolveStore('edit');
  await store.put(solve('a', 1));
  await store.put(solve('b', 2));
  await store.put({ ...solve('a', 1), penalty: 2000 });
  expect((await store.all())[1].penalty).toBe(2000);
  await store.remove('a');
  expect(await store.all()).toHaveLength(1);
  await store.put(solve('a', 1));
  expect((await store.all()).map((s) => s.id)).toEqual(['b', 'a']);
});

it('adds an imported file once and keeps later edits', async () => {
  const store = new SolveStore('import');
  const file = [solve('x', 1), solve('y', 2)];
  expect(await store.addNew(file)).toHaveLength(2);
  await store.put({ ...solve('x', 1), penalty: 'dnf' });
  expect((await store.addNew([...file, solve('z', 3)])).map((s) => s.id)).toEqual(['z']);
  expect((await store.all()).find((s) => s.id === 'x')?.penalty).toBe('dnf');
  await store.remove('x', 'y');
  expect(await store.all()).toHaveLength(1);
});
