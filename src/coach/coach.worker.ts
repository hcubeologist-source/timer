import type { Asked } from './ask';
import { answer } from './coach';
import { review, type ReviewQuestion } from './review';
import { reviewStages } from './reviewStages';

const goOver = (question: ReviewQuestion) => ((question.event ?? '333') === '333' ? review(question) : reviewStages(question));

onmessage = ({ data }: MessageEvent<Asked>) =>
  postMessage({ id: data.id, answer: data.what === 'solve' ? answer(data.question) : goOver(data.question) });
