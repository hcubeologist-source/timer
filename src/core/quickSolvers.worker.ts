import { QUICK } from './quickSolvers';

onmessage = ({ data }: MessageEvent<keyof typeof QUICK>) => postMessage(QUICK[data]());
