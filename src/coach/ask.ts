import type { Answer, Question } from './plan';

interface Waiting {
  resolve(answer: Answer): void;
  reject(error: Error): void;
}

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, Waiting>();

/** The search runs in a worker, so the page goes on smoothly. It starts with the first question. */
function start(): Worker {
  const made = new Worker(new URL('./coach.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = ({ data }: MessageEvent<{ id: number; answer: Answer }>) => {
    waiting.get(data.id)?.resolve(data.answer);
    waiting.delete(data.id);
  };
  made.onerror = (event) => {
    made.terminate();
    worker = undefined;
    for (const { reject } of waiting.values()) reject(new Error(`The coach stopped. ${event.message ?? ''}`));
    waiting.clear();
  };
  return made;
}

export function askCoach(question: Question): Promise<Answer> {
  worker ??= start();
  const id = ++last;
  const asked = worker;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    asked.postMessage({ id, question });
  });
}
