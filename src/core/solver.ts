import type { Wanted } from './quickSolvers.worker';

/** Puzzles whose scrambles need a solver. The rest are made in instantScrambles.ts. */
export type Source = '333' | '222' | 'pyram' | 'skewb' | 'sq1' | '444' | 'fto';

/** The first team is quickSolvers.ts. The second is cubing.js, several times faster at these than csTimer. */
export const TEAMS: readonly (readonly Source[])[] = [
  ['333', '222', 'pyram', 'skewb', 'sq1'],
  ['444', 'fto'],
];

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, { resolve: (moves: string) => void; reject: (error: Error) => void }>();

function startWorker(): Worker {
  const made = new Worker(new URL('./quickSolvers.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = ({ data }: MessageEvent<{ id: number; moves: string }>) => {
    waiting.get(data.id)?.resolve(data.moves);
    waiting.delete(data.id);
  };
  made.onerror = (event) => {
    made.terminate();
    worker = undefined;
    for (const { reject } of waiting.values()) reject(new Error(`The scramble worker failed. ${event.message ?? ''}`));
    waiting.clear();
  };
  return made;
}

function askWorker(wanted: Wanted): Promise<string> {
  const current = (worker ??= startWorker());
  const id = ++last;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    current.postMessage({ id, ...wanted });
  });
}

/** Moves that lead from a solved 3x3 to this one, given as its 54 stickers. */
export const leadTo = (facelets: string) => askWorker({ facelets });

/**
 * Loaded on demand, which also keeps it in its own file. cubing.js runs that file in a worker, and a
 * worker crashes if it contains any of the app's page code. vite.config.ts checks this on each build.
 */
async function askLibrary(source: Source): Promise<string> {
  const { randomScrambleForEvent } = await import('cubing/scramble');
  return (await randomScrambleForEvent(source)).toString();
}

/** Makes a random state and the moves that lead to it. */
export const solve = (source: Source): Promise<string> =>
  TEAMS[0].includes(source) ? askWorker({ source } as Wanted) : askLibrary(source);
