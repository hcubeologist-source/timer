/** Puzzles whose scrambles need a solver. The rest are made in instantScrambles.ts. */
export type Source = '333' | '222' | 'pyram' | 'skewb' | 'sq1' | '444' | 'fto';

/** The first team is quickSolvers.ts. The second is cubing.js, several times faster at these than csTimer. */
export const TEAMS: readonly (readonly Source[])[] = [
  ['333', '222', 'pyram', 'skewb', 'sq1'],
  ['444', 'fto'],
];

let worker: Worker | undefined;

/** Asks for one at a time, so the next message is always the answer. */
function askWorker(source: Source): Promise<string> {
  worker ??= new Worker(new URL('./quickSolvers.worker.ts', import.meta.url), { type: 'module' });
  const current = worker;
  return new Promise((resolve, reject) => {
    current.onmessage = ({ data }) => resolve(data);
    current.onerror = (event) => {
      current.terminate();
      worker = undefined;
      reject(new Error(`The scramble worker failed. ${event.message ?? ''}`));
    };
    current.postMessage(source);
  });
}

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
  TEAMS[0].includes(source) ? askWorker(source) : askLibrary(source);
