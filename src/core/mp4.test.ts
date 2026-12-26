import { describe, expect, it } from 'vitest';
import { writeMp4, type Mp4Frame, type Mp4Track } from './mp4';

const frame = (index: number, length: number, isKey = false): Mp4Frame => ({ data: new Uint8Array(length).fill(index + 1), index, isKey });
const TRACK: Mp4Track = {
  width: 1080, height: 1920, rate: 60, codec: 'avc1.42002a', description: new Uint8Array([1, 66, 0, 42, 255]),
  colours: { primaries: 1, transfer: 13, matrix: 1, isFullRange: false },
  frames: [frame(0, 50, true), frame(1, 7), frame(2, 9), frame(3, 40, true), frame(4, 3), frame(5, 5)],
};

/** Reads the file the way a player does: every box by its path, without its length and name. */
async function open(track: Mp4Track) {
  const file = new Uint8Array(await writeMp4(track).arrayBuffer());
  const boxes: Record<string, DataView> = {};
  const order: string[] = [];
  const walk = (from: number, to: number, path: string) => {
    const view = new DataView(file.buffer);
    let at = from;
    while (at < to) {
      const size = view.getUint32(at);
      const name = String.fromCharCode(...file.subarray(at + 4, at + 8));
      expect(size).toBeGreaterThanOrEqual(8);
      if (!path) order.push(name);
      boxes[path + name] = new DataView(file.buffer, at + 8, size - 8);
      if (['moov', 'trak', 'mdia', 'minf', 'dinf', 'stbl'].includes(name)) walk(at + 8, at + size, `${path}${name}/`);
      if (name === 'stsd') walk(at + 16, at + size, `${path}stsd/`);
      if (['avc1', 'vp09'].includes(name)) walk(at + 8 + 78, at + size, `${path}${name}/`);
      at += size;
    }
    expect(at).toBe(to); // every box ends exactly where the one around it does
  };
  walk(0, file.length, '');
  return { file, order, table: (name: string) => boxes[`moov/trak/mdia/minf/stbl/${name}`], boxes };
}
const words = (view: DataView, from: number) => Array.from({ length: (view.byteLength - from) / 4 }, (_, i) => view.getInt32(from + i * 4));

describe('writing an MP4 file', () => {
  it('has its index first, so it plays before all of it is there', async () => {
    expect((await open(TRACK)).order).toEqual(['ftyp', 'moov', 'mdat']);
  });

  it('says how long it is, everywhere it is asked', async () => {
    const { boxes, table } = await open(TRACK);
    expect([boxes['moov/mvhd'].getUint32(12), boxes['moov/mvhd'].getUint32(16)]).toEqual([1000, 100]);
    expect(boxes['moov/trak/tkhd'].getUint32(20)).toBe(100);
    const media = boxes['moov/trak/mdia/mdhd'];
    expect(media.getUint32(16) / media.getUint32(12)).toBeCloseTo(6 / 60);
    expect(words(table('stts'), 4)).toEqual([1, 6, 512]);
  });

  it('leads to every frame', async () => {
    const { file, table } = await open(TRACK);
    let at = table('stco').getUint32(8);
    expect(words(table('stsc'), 4)).toEqual([1, 1, 6, 1]);
    const [, count, ...sizes] = words(table('stsz'), 4);
    expect(count).toBe(6);
    sizes.forEach((size, i) => {
      expect([...file.subarray(at, at + size)]).toEqual([...TRACK.frames[i].data]);
      at += size;
    });
    expect(at).toBe(file.length);
  });

  it('marks the frames a player can jump to', async () => {
    expect(words((await open(TRACK)).table('stss'), 4)).toEqual([2, 1, 4]);
  });

  it('gives the size of the picture, its colours and what the decoder needs', async () => {
    const { boxes, table } = await open(TRACK);
    const track = boxes['moov/trak/tkhd'];
    expect([track.getUint32(76) / 65536, track.getUint32(80) / 65536]).toEqual([1080, 1920]);
    const entry = table('stsd/avc1');
    expect([entry.getUint16(24), entry.getUint16(26)]).toEqual([1080, 1920]);
    const decoder = table('stsd/avc1/avcC');
    expect(Array.from({ length: decoder.byteLength }, (_, i) => decoder.getUint8(i))).toEqual([1, 66, 0, 42, 255]);
    const colours = table('stsd/avc1/colr');
    expect([colours.getUint16(4), colours.getUint16(6), colours.getUint16(8), colours.getUint8(10)]).toEqual([1, 13, 1, 0]);
  });

  it('says when each frame is shown if the encoder stored them in another order', async () => {
    expect((await open(TRACK)).table('ctts')).toBeUndefined();
    const frames = [frame(0, 5, true), frame(2, 5), frame(1, 5)];
    expect(words((await open({ ...TRACK, frames })).table('ctts'), 4)).toEqual([3, 1, 0, 1, 512, 1, -512]);
  });

  it('describes VP9 by its name alone', async () => {
    const { table } = await open({ ...TRACK, codec: 'vp09.00.41.08', description: undefined });
    const decoder = table('stsd/vp09/vpcC');
    expect([decoder.getUint8(0), decoder.getUint8(4), decoder.getUint8(5), decoder.getUint8(6) >> 4]).toEqual([1, 0, 41, 8]);
  });
});
