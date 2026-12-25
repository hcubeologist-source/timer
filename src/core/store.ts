import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Session, Solve } from './types';

interface Schema extends DBSchema {
  solves: { key: string; value: Solve; indexes: { at: number } };
  sessions: { key: string; value: Session };
}

export class SolveStore {
  private db: Promise<IDBPDatabase<Schema>>;

  constructor(name = 'cube-timer') {
    this.db = openDB<Schema>(name, 2, {
      async upgrade(db, from, _to, tx) {
        if (from < 1) db.createObjectStore('solves', { keyPath: 'id' }).createIndex('at', 'at');
        if (from < 2) {
          db.createObjectStore('sessions', { keyPath: 'id' });
          // Solves from before sessions existed go to their event's first session.
          let cursor = await tx.objectStore('solves').openCursor();
          while (cursor) {
            await cursor.update({ ...cursor.value, session: cursor.value.session ?? cursor.value.event });
            cursor = await cursor.continue();
          }
        }
      },
      // Another tab with a newer version of the page needs this one out of the way to upgrade.
      blocking: (_current, _blocked, event) => (event.target as IDBDatabase).close(),
    });
  }

  async all(): Promise<{ solves: Solve[]; sessions: Session[] }> {
    const db = await this.db;
    const [solves, sessions] = await Promise.all([db.getAllFromIndex('solves', 'at'), db.getAll('sessions')]);
    return { solves: solves.reverse(), sessions };
  }

  /** Resolves only once the browser has committed the solves. Also used to undo a delete. */
  async put(...solves: Solve[]): Promise<void> {
    const tx = (await this.db).transaction('solves', 'readwrite', { durability: 'strict' });
    await Promise.all([...solves.map((solve) => tx.store.put(solve)), tx.done]);
  }

  /** Adds solves that are not stored yet and returns those. Ones already here keep any later edits. */
  async addNew(solves: readonly Solve[]): Promise<Solve[]> {
    const tx = (await this.db).transaction('solves', 'readwrite', { durability: 'strict' });
    const known = new Set(await tx.store.getAllKeys());
    const added = solves.filter((solve) => !known.has(solve.id) && known.add(solve.id));
    await Promise.all([...added.map((solve) => tx.store.add(solve)), tx.done]);
    return added;
  }

  async remove(...ids: string[]): Promise<void> {
    const tx = (await this.db).transaction('solves', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  }

  async putSession(...sessions: Session[]): Promise<void> {
    const tx = (await this.db).transaction('sessions', 'readwrite');
    await Promise.all([...sessions.map((session) => tx.store.put(session)), tx.done]);
  }

  async removeSession(...ids: string[]): Promise<void> {
    const tx = (await this.db).transaction('sessions', 'readwrite');
    await Promise.all([...ids.map((id) => tx.store.delete(id)), tx.done]);
  }
}
