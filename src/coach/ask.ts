import type { Answer, Question } from './plan';
import type { Review, ReviewQuestion } from './review';

/** What can be asked, and what comes back. */
export interface Asks {
  solve: [Question, Answer];
  review: [ReviewQuestion, Review];
}
export type Asked = { [K in keyof Asks]: { id: number; what: K; question: Asks[K][0] } }[keyof Asks];

interface Waiting {
  resolve(answer: never): void;
  reject(error: Error): void;
}

let worker: Worker | undefined;
let last = 0;
const waiting = new Map<number, Waiting>();

/** The search runs in a worker, so the page goes on smoothly. It starts with the first question. */
function start(): Worker {
  const made = new Worker(new URL('./coach.worker.ts', import.meta.url), { type: 'module' });
  made.onmessage = ({ data }: MessageEvent<{ id: number; answer: never }>) => {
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

function ask<K extends keyof Asks>(what: K, question: Asks[K][0]): Promise<Asks[K][1]> {
  worker ??= start();
  const id = ++last;
  const asked = worker;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    asked.postMessage({ id, what, question });
  });
}

export const askCoach = (question: Question) => ask('solve', question);
export const askReview = (question: ReviewQuestion) => ask('review', question);
