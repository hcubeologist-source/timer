/** Writes an MP4 file with one silent video track, its index at the front so that every player can open it at once. */

export interface Mp4Frame {
  data: Uint8Array<ArrayBuffer>;
  /** Its place in the video. An encoder may hand frames over in another order, which is the order they are stored in. */
  index: number;
  isKey: boolean;
}

export interface Mp4Track {
  width: number;
  height: number;
  /** Frames a second, the same all through. */
  rate: number;
  /** As the browser names it, such as avc1.64002a or vp09.00.41.08. */
  codec: string;
  /** What a decoder needs to know first. H.264 has it, VP9 does not. */
  description?: Uint8Array;
  colours?: { primaries: number; transfer: number; matrix: number; isFullRange: boolean };
  frames: readonly Mp4Frame[];
}

type Bytes = ArrayLike<number>;

const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const letters = (text: string) => [...text].map((letter) => letter.charCodeAt(0));
const zeros = (count: number) => new Uint8Array(count);

function join(parts: readonly Bytes[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
const box = (type: string, ...parts: Bytes[]) => {
  const body = join(parts);
  return join([u32(body.length + 8), letters(type), body]);
};
/** A box that begins with its version and flags. */
const full = (type: string, version: number, flags: number, ...parts: Bytes[]) => box(type, u32(version * 2 ** 24 + flags), ...parts);

const UNROTATED = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
/** Parts of a frame, so that a player can count in whole numbers whatever the rate. */
const TICKS = 512;

function decoderBox({ codec, description, colours }: Mp4Track) {
  if (codec.startsWith('avc1')) return box('avcC', description!);
  const [, profile, level, depth] = codec.split('.').map(Number);
  const { primaries = 2, transfer = 2, matrix = 2, isFullRange = false } = colours ?? {};
  return full('vpcC', 1, 0, [profile, level, (depth << 4) | (1 << 1) | Number(isFullRange), primaries, transfer, matrix, 0, 0]);
}

function sampleEntry(track: Mp4Track) {
  const { width, height, codec, colours } = track;
  return box(
    codec.slice(0, 4),
    zeros(6), u16(1), // which data reference
    zeros(16), u16(width), u16(height),
    u32(0x480000), u32(0x480000), // 72 dots an inch
    zeros(4), u16(1), // one frame in each sample
    zeros(32), u16(24), u16(0xffff),
    decoderBox(track),
    ...(colours ? [box('colr', letters('nclx'), u16(colours.primaries), u16(colours.transfer), u16(colours.matrix), [colours.isFullRange ? 128 : 0])] : []),
  );
}

export function writeMp4(track: Mp4Track): Blob {
  const { width, height, rate, frames } = track;
  const count = frames.length;
  const [seconds, ticks] = [count / rate, count * TICKS];
  const keys = frames.flatMap(({ isKey }, i) => (isKey ? [i + 1] : []));
  const isReordered = frames.some(({ index }, i) => index !== i);

  const start = box('ftyp', letters('isom'), u32(512), letters('isomiso2mp41'), letters(track.codec.slice(0, 4)));
  const indexFor = (offset: number) => box(
    'moov',
    full('mvhd', 0, 0, zeros(8), u32(1000), u32(Math.round(seconds * 1000)), u32(0x10000), u16(0x100), zeros(10), UNROTATED, zeros(24), u32(2)),
    box(
      'trak',
      full('tkhd', 0, 3, zeros(8), u32(1), zeros(4), u32(Math.round(seconds * 1000)), zeros(16), UNROTATED, u32(width * 0x10000), u32(height * 0x10000)),
      box(
        'mdia',
        full('mdhd', 0, 0, zeros(8), u32(rate * TICKS), u32(ticks), u16(0x55c4), zeros(2)),
        full('hdlr', 0, 0, zeros(4), letters('vide'), zeros(12), letters('Video'), [0]),
        box(
          'minf',
          full('vmhd', 0, 1, zeros(8)),
          box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
          box(
            'stbl',
            full('stsd', 0, 0, u32(1), sampleEntry(track)),
            full('stts', 0, 0, u32(1), u32(count), u32(TICKS)),
            ...(isReordered ? [full('ctts', 1, 0, u32(count), frames.flatMap(({ index }, i) => [...u32(1), ...u32((index - i) * TICKS)]))] : []),
            full('stss', 0, 0, u32(keys.length), keys.flatMap(u32)),
            full('stsc', 0, 0, u32(1), u32(1), u32(count), u32(1)),
            full('stsz', 0, 0, u32(0), u32(count), frames.flatMap(({ data }) => u32(data.length))),
            full('stco', 0, 0, u32(1), u32(offset)),
          ),
        ),
      ),
    ),
  );
  // The index says where the frames begin, which depends on how long the index is.
  const offset = start.length + indexFor(0).length + 8;
  const size = frames.reduce((sum, { data }) => sum + data.length, 8);
  return new Blob([start, indexFor(offset), join([u32(size), letters('mdat')]), ...frames.map(({ data }) => data)], { type: 'video/mp4' });
}
