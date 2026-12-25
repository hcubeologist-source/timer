import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Solve } from './types';

interface Schema extends DBSchema {
  solves: { key: string; value: Solve; indexes: { at: number } };
}

export class SolveStore {
  private db: Promise<IDBPDatabase<Schema>>;

  constructor(name = 'cube-timer') {
    this.db = openDB<Schema>(name, 1, {
      upgrade(db) {
        db.createObjectStore('solves', { keyPath: 'id' }).createIndex('at', 'at');
      },
    });
  }

  async all(): Promise<Solve[]> {
    return (await (await this.db).getAllFromIndex('solves', 'at')).reverse();
  }

  /** Resolves only once the browser has committed the solve. Also used to undo a delete. */
  async put(solve: Solve): Promise<void> {
    const tx = (await this.db).transaction('solves', 'readwrite', { durability: 'strict' });
    await Promise.all([tx.store.put(solve), tx.done]);
  }

  /** Adds solves that are not stored yet and returns those. Ones already here keep any later edits. */
  async addNew(solves: readonly Solve[]): Promise<Solve[]> {
    const tx = (await this.db).transaction('solves', 'readwrite', { durability: 'strict' });
    const known = new Set(await tx.store.getAllKeys());
    const added = solves.filter((solve) => !known.has(solve.id));
    await Promise.all([...added.map((solve) => tx.store.add(solve)), tx.done]);
    return added;
  }

  async remove(...ids: string[]): Promise<void> {
    const tx = (await this.db).transaction('solves', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  }
}
