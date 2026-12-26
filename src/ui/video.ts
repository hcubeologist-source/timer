import { writeMp4, type Mp4Frame, type Mp4Track } from '../core/mp4';
import type { Order, Reply } from './video.worker';
import type { Film } from './videoFrame';

export type Shape = 'square' | 'tall';

/** How long the scrambled cube is shown before the solve, and the result after it. */
const [BEFORE_MS, AFTER_MS] = [700, 1800];
/** Solves up to this long get 60 frames a second. Half as many still look good, and are ready in half the time. */
const SMOOTH_MS = 15_000;
/** Frames a worker makes at a time. Each stretch starts with a whole picture, so it needs nothing from the one before. */
const STRETCH = 60;

interface Encoder extends Pick<VideoEncoderConfig, 'codec' | 'avc' | 'hardwareAcceleration'> {
  /** How many work side by side. */
  workers: number;
}
/**
 * Best first. H.264 plays in every app. Several workers on the processor are quicker than the encoder of the graphics
 * card, but phones have only that one. VP9 is for browsers without H.264.
 */
const encoders = (): Encoder[] => {
  const several = Math.max(1, Math.min(4, Math.floor((navigator.hardwareConcurrency || 2) / 2)));
  return [
    { codec: 'avc1.42002a', avc: { format: 'avc' }, hardwareAcceleration: 'prefer-software', workers: several },
    { codec: 'avc1.64002a', avc: { format: 'avc' }, workers: 2 },
    { codec: 'avc1.42002a', avc: { format: 'avc' }, workers: 1 },
    { codec: 'vp09.00.41.08', workers: several },
  ];
};
export const canSaveVideo = () => typeof VideoEncoder !== 'undefined' && typeof OffscreenCanvas !== 'undefined';

/**
 * Draws the solve frame by frame into an MP4 file. Filming it live would take as long as the solve did, and lose
 * whatever the browser had no time for. Null when it was called off.
 */
export async function makeVideo(film: Film, shape: Shape, signal: AbortSignal, onProgress: (share: number) => void): Promise<Blob | null> {
  let problem: unknown = new Error('This browser cannot write videos.');
  for (const { workers, ...encoder } of encoders()) {
    const framerate = film.ms <= SMOOTH_MS && encoder.hardwareAcceleration === 'prefer-software' ? 60 : 30;
    const config: VideoEncoderConfig = { ...encoder, width: 1080, height: shape === 'tall' ? 1920 : 1080, framerate, bitrate: framerate * 160_000 };
    const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
    if (!supported) continue;
    try {
      const track = await encode(film, config, workers, signal, onProgress);
      return track && writeMp4(track);
    } catch (error) {
      problem = error; // Some say they can and then fail, so the next one gets a try.
    }
  }
  throw problem;
}

async function encode(film: Film, config: VideoEncoderConfig, count: number, signal: AbortSignal, onProgress: (share: number) => void) {
  const { width, height, codec } = config;
  const rate = config.framerate!;
  const total = Math.ceil(((BEFORE_MS + film.ms + AFTER_MS) / 1000) * rate);
  const stretches: Mp4Frame[][] = Array.from({ length: Math.ceil(total / STRETCH) }, () => []);
  const workers = Array.from({ length: Math.min(count, stretches.length) }, () => new Worker(new URL('./video.worker.ts', import.meta.url), { type: 'module' }));
  try {
    return await new Promise<Mp4Track | null>((resolve, reject) => {
      const stop = () => resolve(null);
      if (signal.aborted) return stop();
      signal.addEventListener('abort', stop, { once: true });
      let [given, made] = [0, 0];
      let track: Pick<Mp4Track, 'description' | 'colours'> = {};
      const giveWork = (worker: Worker) => {
        const from = given++ * STRETCH;
        if (from < total) worker.postMessage({ film, config, from, to: Math.min(total, from + STRETCH), begin: (from / rate) * 1000 - BEFORE_MS } satisfies Order);
      };
      for (const worker of workers) {
        worker.onerror = ({ message }) => reject(new Error(`The video worker failed. ${message ?? ''}`));
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if ('problem' in data) reject(new Error(data.problem));
          else if ('isDone' in data) giveWork(worker);
          else if ('track' in data) {
            // One file has one description, so all the workers must have written in the same way.
            if (track.description && String(track.description) !== String(data.track.description)) reject(new Error('The parts of the video do not match.'));
            track = data.track;
          } else {
            stretches[Math.floor(data.frame.index / STRETCH)].push(data.frame);
            onProgress(++made / total);
            if (made === total) resolve({ width, height, rate, codec, ...track, frames: stretches.flat() });
          }
        };
        giveWork(worker);
      }
    });
  } finally {
    workers.forEach((worker) => worker.terminate());
  }
}
