import archivo from '@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2?url';
import type { Mp4Frame, Mp4Track } from '../core/mp4';
import { painterOf, type Film } from './videoFrame';

/** A stretch of the video to make, from one frame up to another. */
export interface Order {
  film: Film;
  config: VideoEncoderConfig;
  from: number;
  to: number;
  /** What the first frame shows, in milliseconds into the solve. */
  begin: number;
}
export type Reply = { frame: Mp4Frame } | { track: Pick<Mp4Track, 'description' | 'colours'> } | { isDone: true } | { problem: string };

/** Frames given to the encoder ahead of time. More would only fill the memory. */
const AHEAD = 6;

/** The numbers a video file uses for the names the browser gives. */
const PRIMARIES: Record<string, number> = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFERS: Record<string, number> = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 };
const MATRICES: Record<string, number> = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

function coloursOf(space: VideoColorSpaceInit | undefined): Mp4Track['colours'] {
  const [primaries, transfer, matrix] = [PRIMARIES[space?.primaries ?? ''], TRANSFERS[space?.transfer ?? ''], MATRICES[space?.matrix ?? '']];
  if (primaries === undefined || transfer === undefined || matrix === undefined) return undefined;
  return { primaries, transfer, matrix, isFullRange: space!.fullRange ?? false };
}
const bytesOf = (data: AllowSharedBufferSource) =>
  ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice() : new Uint8Array(data).slice();

const reply = (message: Reply, transfer: Transferable[] = []) => postMessage(message, { transfer });

async function setUp({ film, config }: Order) {
  const { fonts } = self as unknown as { fonts: FontFaceSet };
  const font = new FontFace('Archivo Variable', `url(${archivo})`, { weight: '100 900', stretch: '62% 125%' });
  await font.load().then(() => fonts.add(font)).catch(() => {}); // Another font will do.

  const canvas = new OffscreenCanvas(config.width, config.height);
  // The program encodes from ordinary memory, so drawing there saves fetching every frame from the graphics card.
  const paint = painterOf(film, canvas, { alpha: false, willReadFrequently: config.hardwareAcceleration === 'prefer-software' });
  const work = { canvas, paint, made: 0, problem: undefined as DOMException | undefined, wake: () => {} };
  const encoder = new VideoEncoder({
    output(chunk, about) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const decoder = about?.decoderConfig;
      if (decoder) reply({ track: { description: decoder.description && bytesOf(decoder.description), colours: coloursOf(decoder.colorSpace) } });
      reply({ frame: { data, index: Math.round((chunk.timestamp / 1e6) * config.framerate!), isKey: chunk.type === 'key' } }, [data.buffer]);
      work.made++;
      work.wake();
    },
    error(error) {
      work.problem = error;
      work.wake();
    },
  });
  encoder.configure(config);
  return Object.assign(work, { encoder });
}
let ready: ReturnType<typeof setUp> | undefined;

async function make(order: Order) {
  const work = await (ready ??= setUp(order));
  const { encoder, canvas, paint } = work;
  const { from, to, begin } = order;
  const length = 1e6 / order.config.framerate!;
  work.made = 0;
  for (let i = from; i < to; i++) {
    paint(begin + ((i - from) * length) / 1000);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * length), duration: Math.round(length) });
    encoder.encode(frame, { keyFrame: i === from });
    frame.close();
    while (!work.problem && encoder.encodeQueueSize > AHEAD) await new Promise<void>((resolve) => (work.wake = resolve));
    if (work.problem) throw work.problem;
  }
  await encoder.flush();
  if (work.made !== to - from) throw new Error(`The browser wrote ${work.made} of ${to - from} frames.`);
}

onmessage = ({ data }: MessageEvent<Order>) =>
  make(data).then(
    () => reply({ isDone: true }),
    (error) => reply({ problem: String(error) }),
  );
