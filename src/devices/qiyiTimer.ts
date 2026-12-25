/*
 * Driver for the QiYi smart timer and the QiYi Bluetooth adapter.
 *
 * Adapted from csTimer, src/js/hardware/qiyitimer.js and bluetooth.js
 *   https://github.com/cs0x7f/cstimer (commit adaaf1922ad1dbd33fdb34b065fa06339a0dbd18)
 *   Copyright (C) the csTimer authors, licensed under the GNU GPL version 3.
 * Changed December 2026: rewritten in TypeScript, message handling separated from Bluetooth so it
 * can be tested, and the address is asked for by the app instead of a browser prompt.
 *
 * This file is licensed under the GNU GPL version 3. See LICENSE.
 */
import { ModeOfOperation } from 'aes-js';
import { waitForManufacturerData } from '../../vendor/smartcube-web-bluetooth/src/smartcube/attachment/address-hints';
import type { TimerEvent, TimerState } from './timerSession';

const SERVICE = '0000fd50-0000-1000-8000-00805f9b34fb';
const WRITE = '00000001-0000-1001-8001-00805f9b07d0';
const READ = '00000002-0000-1001-8001-00805f9b07d0';
const MANUFACTURER_ID = 0x0504;
const KEY = Array<number>(16).fill(0x77);

const STATES: readonly TimerState[] = [
  'idle',
  'inspection',
  'ready',
  'running',
  'finished',
  'stopped',
  'disconnected',
];

const uint32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
const readUint32 = (b: readonly number[], i: number) =>
  ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;

export function crc16modbus(data: readonly number[]): number {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >> 1) ^ 0xa001 : crc >> 1;
  }
  return crc & 0xffff;
}

/** Wraps a message in the timer's header, checksum, encryption and 16-byte packets. */
export function encodeMessage(send: number, ack: number, command: number, data: readonly number[]) {
  const message = [
    ...uint32(send),
    ...uint32(ack),
    (command >> 8) & 0xff,
    command & 0xff,
    (data.length >> 8) & 0xff,
    data.length & 0xff,
    ...data,
  ];
  const crc = crc16modbus(message);
  message.push(crc >> 8, crc & 0xff);
  const aes = new ModeOfOperation.ecb(KEY);
  const packets: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < message.length; i += 16) {
    const block = message.slice(i, i + 16);
    while (block.length < 16) block.push(1);
    const header = i === 0 ? [0x00, message.length + 2, 0x40, 0x00] : [i >> 4];
    packets.push(new Uint8Array([...header, ...aes.encrypt(block)]));
  }
  return packets;
}

export interface Message {
  send: number;
  ack: number;
  command: number;
  data: number[];
}

/** Rebuilds messages from packets. Returns null until one is complete and passes its checksum. */
export class MessageReader {
  private expected = 0;
  private length = 0;
  private payload: number[] = [];
  private readonly aes = new ModeOfOperation.ecb(KEY);

  read(packet: Uint8Array): Message | null {
    if (packet[0] !== this.expected) {
      this.clear();
      if (packet[0] !== 0) return null;
    }
    let body = packet.slice(1);
    if (packet[0] === 0) {
      this.length = packet[1] - 2;
      body = packet.slice(4);
    }
    if (body.length === 0 || body.length % 16 !== 0) {
      this.clear();
      return null;
    }
    this.payload.push(...this.aes.decrypt(body));
    if (this.payload.length < this.length) {
      this.expected++;
      return null;
    }
    const bytes = this.payload.slice(0, this.length);
    this.clear();
    const dataLength = (bytes[10] << 8) | bytes[11];
    const crc = (bytes[dataLength + 12] << 8) | bytes[dataLength + 13];
    if (crc16modbus(bytes.slice(0, dataLength + 12)) !== crc) return null;
    return {
      send: readUint32(bytes, 0),
      ack: readUint32(bytes, 4),
      command: (bytes[8] << 8) | bytes[9],
      data: bytes.slice(12, dataLength + 12),
    };
  }

  private clear() {
    this.expected = 0;
    this.payload = [];
  }
}

/** What a report means, and whether the timer wants it acknowledged. */
export function readReport(data: readonly number[]): { event: TimerEvent; acknowledge: boolean } | null {
  const [id, type] = data;
  if (id === 1 && type === 1) {
    return { event: { state: 'stopped', ms: readUint32(data, 8) }, acknowledge: true };
  }
  if (id === 4 && type === 4 && STATES[data[4]]) {
    return { event: { state: STATES[data[4]], ms: readUint32(data, 5) }, acknowledge: false };
  }
  return null;
}

/** These devices end their name with the last part of their address, which is enough to guess it. */
export function guessAddress(name: string): string | null {
  const match = /^QY-(Timer|Adapter).*-([0-9A-F]{2})([0-9A-F]{2})$/i.exec(name);
  if (!match) return null;
  const maker = match[1].toLowerCase() === 'adapter' ? 'CC:A8' : 'CC:A1';
  return `${maker}:00:00:${match[2]}:${match[3]}`.toUpperCase();
}

export function helloData(name: string, address: string): number[] {
  const v2 = /^QY-Timer-V2-/i.test(name);
  const header = v2 ? [0, 0, 0, 0, 0, 36, 5, 0, 4, 77, 20] : [0, 0, 0, 0, 0, 33, 8, 0, 1, 5, 90];
  return [...header, ...address.split(':').map((part) => parseInt(part, 16)).reverse()];
}

function addressFrom(advertised: BluetoothManufacturerData | null): string | null {
  const bytes = advertised?.get(MANUFACTURER_ID);
  if (!bytes || bytes.byteLength < 6) return null;
  return [5, 4, 3, 2, 1, 0]
    .map((i) => bytes.getUint8(i).toString(16).padStart(2, '0'))
    .join(':')
    .toUpperCase();
}

/**
 * Spots a message the timer sends again because it was not answered: the same number and the same
 * contents as the one before. Only used once the numbers are seen to change, in case a device never counts.
 */
export function repeatFilter() {
  let last: Message | null = null;
  let counts = false;
  return (message: Message): boolean => {
    const same = last?.send === message.send;
    if (last && !same) counts = true;
    const repeat = counts && same && last!.data.join() === message.data.join();
    last = message;
    return repeat;
  };
}

export interface TimerConnection {
  /** What the timer's display shows on connecting, for timers that can say. */
  display?: number;
  name: string;
  disconnect: () => Promise<void>;
}

export type AskAddress = (deviceName: string, guess: string | null) => Promise<string | null>;

const hex = (bytes: readonly number[]) => bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');

export async function connectQiyiTimer(
  onEvent: (event: TimerEvent) => void,
  askAddress: AskAddress,
  /** Hears about messages that change nothing, for the log. */
  onOther: (text: string) => void = () => {},
): Promise<TimerConnection> {
  const device = await navigator.bluetooth.requestDevice({
    filters: [{ namePrefix: 'QY-Timer' }, { namePrefix: 'QY-Adapter' }],
    optionalServices: [SERVICE],
    optionalManufacturerData: [MANUFACTURER_ID],
  });
  const name = (device.name ?? '').trim();
  const address =
    addressFrom(await waitForManufacturerData(device, 5000)) ??
    guessAddress(name) ??
    (await askAddress(name, null));
  if (!address) throw new Error('This timer needs its Bluetooth address before it can connect.');

  const server = await device.gatt!.connect();
  const service = await server.getPrimaryService(SERVICE);
  const [write, read] = await Promise.all([
    service.getCharacteristic(WRITE),
    service.getCharacteristic(READ),
  ]);

  // Bluetooth allows one write at a time, so messages wait their turn.
  let queue = Promise.resolve();
  const send = (...message: Parameters<typeof encodeMessage>) => {
    queue = queue.then(async () => {
      for (const packet of encodeMessage(...message)) await write.writeValue(packet);
    });
    return queue;
  };

  const reader = new MessageReader();
  const isRepeat = repeatFilter();
  const onPacket = () => {
    const view = read.value;
    if (!view) return;
    const message = reader.read(new Uint8Array(view.buffer, view.byteOffset, view.byteLength));
    if (!message) return;
    const raw = hex(message.data);
    const report = message.command === 0x1003 ? readReport(message.data) : null;
    if (!report) return onOther(`other message ${message.command.toString(16)}: ${raw}`);
    if (isRepeat(message)) onOther('the same message again');
    else onEvent({ ...report.event, raw });
    if (report.acknowledge) {
      send(message.ack + 1, message.send, 0x1003, [0]).catch(() => {});
    }
  };
  const onDisconnected = () => onEvent({ state: 'disconnected' });

  read.addEventListener('characteristicvaluechanged', onPacket);
  device.addEventListener('gattserverdisconnected', onDisconnected);
  try {
    await read.startNotifications();
    await send(1, 0, 1, helloData(name, address));
  } catch (error) {
    device.removeEventListener('gattserverdisconnected', onDisconnected);
    server.disconnect();
    throw error;
  }

  return {
    name,
    async disconnect() {
      read.removeEventListener('characteristicvaluechanged', onPacket);
      device.removeEventListener('gattserverdisconnected', onDisconnected);
      await read.stopNotifications().catch(() => {});
      server.disconnect();
    },
  };
}
