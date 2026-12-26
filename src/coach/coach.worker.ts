import { answer } from './coach';
import type { Question } from './plan';

onmessage = ({ data: { id, question } }: MessageEvent<{ id: number; question: Question }>) =>
  postMessage({ id, answer: answer(question) });
