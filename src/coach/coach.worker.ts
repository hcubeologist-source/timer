import type { Asked } from './ask';
import { answer } from './coach';
import { review } from './review';

onmessage = ({ data }: MessageEvent<Asked>) =>
  postMessage({ id: data.id, answer: data.what === 'solve' ? answer(data.question) : review(data.question) });
