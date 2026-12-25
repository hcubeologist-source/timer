import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { expect, it } from 'vitest';
import { SolveStore } from './store';
import type { Solve } from './types';

const solve = (id: string, at: number): Solve => ({
  id, session: '333', event: '333', ms: 10_000, penalty: 0, scramble: 'R U', at, source: 'gan-timer', where: 'another app',
});

it('keeps solves after the page is reopened, newest first', async () => {
  const first = new SolveStore('reopen');
  await first.put(solve('a', 1));
  await first.put(solve('b', 2));
  expect((await new SolveStore('reopen').all()).solves.map((s) => s.id)).toEqual(['b', 'a']);
});

it('updates, deletes and restores a solve in place', async () => {
  const store = new SolveStore('edit');
  await store.put(solve('a', 1));
  await store.put(solve('b', 2));
  await store.put({ ...solve('a', 1), penalty: 2000 });
  expect((await store.all()).solves[1].penalty).toBe(2000);
  await store.remove('a');
  expect((await store.all()).solves).toHaveLength(1);
  await store.put(solve('a', 1));
  expect((await store.all()).solves.map((s) => s.id)).toEqual(['b', 'a']);
});

it('adds an imported file once and keeps later edits', async () => {
  const store = new SolveStore('import');
  const file = [solve('x', 1), solve('y', 2)];
  expect(await store.addNew(file)).toHaveLength(2);
  await store.put({ ...solve('x', 1), penalty: 'dnf' });
  expect((await store.addNew([...file, solve('z', 3)])).map((s) => s.id)).toEqual(['z']);
  expect((await store.all()).solves.find((s) => s.id === 'x')?.penalty).toBe('dnf');
  await store.remove('x', 'y');
  expect((await store.all()).solves).toHaveLength(1);
});

it('keeps solves saved by the first version of the page', async () => {
  const old = await openDB('old', 1, {
    upgrade: (db) => void db.createObjectStore('solves', { keyPath: 'id' }).createIndex('at', 'at'),
  });
  const { session: _, ...before } = solve('a', 1);
  await old.put('solves', before);
  await old.put('solves', { ...before, id: 'b', event: 'fto', at: 2 });
  old.close();
  const { solves, sessions } = await new SolveStore('old').all();
  expect(solves.map((s) => [s.id, s.session])).toEqual([['b', 'fto'], ['a', '333']]);
  expect(sessions).toEqual([]);
});

it('saves and deletes sessions', async () => {
  const store = new SolveStore('sessions');
  const session = { id: 's', name: 'Home', event: '333' as const, createdAt: 1 };
  await store.putSession(session);
  await store.putSession({ ...session, name: 'Club' });
  expect((await store.all()).sessions).toEqual([{ ...session, name: 'Club' }]);
  await store.removeSession('s');
  expect((await store.all()).sessions).toEqual([]);
});
