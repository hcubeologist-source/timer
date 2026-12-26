import { AES } from 'aes-js';
import { decompressFromEncodedURIComponent } from 'lz-string';
import { Subject } from 'rxjs';
import * as def from './gan-cube-definitions';
import type { GanCubeCommand, GanCubeConnection, GanCubeEvent } from './gan-cube-protocol';
import { trace } from './trace';
import { now } from './utils';

type AesBlockCipher = AES & { decrypt(block: number[]): number[] };

class GanGen1Aes {
    private readonly aes: AesBlockCipher;

    constructor(keyBytes: Uint8Array) {
        this.aes = new AES([...keyBytes]) as AesBlockCipher;
    }

    decrypt(data: Uint8Array): Uint8Array {
        if (data.length < 16) throw new Error('Invalid data length');
        const t = Array.from(data);
        if (t.length > 16) {
            const i = t.length - 16;
            const n = this.aes.decrypt(t.slice(i, i + 16));
            for (let r = 0; r < 16; r++) t[r + i] = n[r]!;
        }
        const s = this.aes.decrypt(t.slice(0, 16));
        for (let r = 0; r < 16; r++) t[r] = s[r]!;
        return new Uint8Array(t);
    }
}

function deriveGen1Key(fwVersion: number, hw: DataView): Uint8Array | null {
    const idx = (fwVersion >> 8) & 255;
    const compressed = def.GAN_GEN1_COMPRESSED_KEYS[idx] ?? def.GAN_GEN1_COMPRESSED_KEYS[0];
    if (!compressed) return null;
    const json = decompressFromEncodedURIComponent(compressed);
    if (!json) return null;
    let arr: number[];
    try {
        arr = JSON.parse(json) as number[];
    } catch {
        return null;
    }
    if (!Array.isArray(arr) || arr.length < 6) return null;
    if (hw.byteLength < 6) return null;
    for (let s = 0; s < 6; s++) {
        arr[s] = (arr[s]! + hw.getUint8(5 - s)!) & 255;
    }
    if (arr.length < 16) return null;
    return new Uint8Array(arr.slice(0, 16));
}

function parseGen1Facelets(t: Uint8Array): string {
    const out: string[] = [];
    for (let i = 0; i < t.length - 2; i += 3) {
        const n = (t[1 ^ i]! << 16) | (t[(i + 1) ^ 1]! << 8) | t[(i + 2) ^ 1]!;
        for (let r = 21; r >= 0; r -= 3) {
            out.push('URFDLB'.charAt((n >> r) & 7));
            if (r === 12) out.push('URFDLB'.charAt(i / 3));
        }
    }
    return out.join('');
}

/** Placeholder cubelets state when gen1 only supplies a facelet string. */
const GEN1_SOLVED_STATE = {
    CP: [0, 1, 2, 3, 4, 5, 6, 7],
    CO: [0, 0, 0, 0, 0, 0, 0, 0],
    EP: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    EO: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
};

/**
 * GAN 356i “API v1”: primary service `fff0` + Device Information for key derivation.
 */
export class GanGen1CubeConnection implements GanCubeConnection {
    readonly deviceMAC = '';

    readonly events$: Subject<GanCubeEvent>;

    private readonly encrypter: GanGen1Aes;
    private readonly device: BluetoothDevice;
    private readonly chrState: BluetoothRemoteGATTCharacteristic;
    private readonly chrMoves: BluetoothRemoteGATTCharacteristic;
    private readonly chrFacelets: BluetoothRemoteGATTCharacteristic;
    private readonly chrBattery: BluetoothRemoteGATTCharacteristic;

    private polling = false;
    private prevMoveCnt = -1;
    private cubeTime = 0;
    private wantsFacelets = true;
    private wantsBattery = true;
    private batteryReadAt = 0;
    private pollFailures = 0;
    private teardown = false;
    private lastBatteryLevel: number | null = null;
    private forceNextBatteryEmission = false;

    private readonly onGattDisconnected: () => void;

    private constructor(
        device: BluetoothDevice,
        encrypter: GanGen1Aes,
        events$: Subject<GanCubeEvent>,
        chrState: BluetoothRemoteGATTCharacteristic,
        chrMoves: BluetoothRemoteGATTCharacteristic,
        chrFacelets: BluetoothRemoteGATTCharacteristic,
        chrBattery: BluetoothRemoteGATTCharacteristic
    ) {
        this.device = device;
        this.encrypter = encrypter;
        this.events$ = events$;
        this.chrState = chrState;
        this.chrMoves = chrMoves;
        this.chrFacelets = chrFacelets;
        this.chrBattery = chrBattery;

        this.onGattDisconnected = () => void this.handleDisconnect();
        this.device.addEventListener('gattserverdisconnected', this.onGattDisconnected);
    }

    get deviceName(): string {
        return this.device.name || 'GAN356i v1';
    }

    static async create(device: BluetoothDevice): Promise<GanGen1CubeConnection> {
        const gatt = device.gatt;
        if (!gatt?.connected) {
            throw new Error('GATT must be connected before GAN gen1 setup');
        }

        const deviceInfo = await gatt.getPrimaryService(def.GAN_GEN1_DEVICE_INFO_SERVICE);
        const fwChar = await deviceInfo.getCharacteristic(def.GAN_GEN1_CHR_FIRMWARE);
        const hwChar = await deviceInfo.getCharacteristic(def.GAN_GEN1_CHR_HARDWARE);
        const fw = await fwChar.readValue();
        const n =
            fw.byteLength >= 3
                ? (fw.getUint8(0) << 16) | (fw.getUint8(1) << 8) | fw.getUint8(2)
                : 0;
        if (!(n > 65543 && (16776704 & n) === 65536)) {
            throw new Error(`Invalid firmware version: 0x${n.toString(16)}`);
        }
        const hwRaw = await hwChar.readValue();
        const keyArr = deriveGen1Key(n, hwRaw);
        if (!keyArr) {
            throw new Error('Invalid encryption key');
        }

        const encrypter = new GanGen1Aes(keyArr);
        const primary = await gatt.getPrimaryService(def.GAN_GEN1_PRIMARY_SERVICE);
        const chrState = await primary.getCharacteristic(def.GAN_GEN1_CHR_STATE);
        const chrMoves = await primary.getCharacteristic(def.GAN_GEN1_CHR_MOVES);
        const chrFacelets = await primary.getCharacteristic(def.GAN_GEN1_CHR_FACELETS);
        const chrBattery = await primary.getCharacteristic(def.GAN_GEN1_CHR_BATTERY);

        const events$ = new Subject<GanCubeEvent>();
        const conn = new GanGen1CubeConnection(
            device,
            encrypter,
            events$,
            chrState,
            chrMoves,
            chrFacelets,
            chrBattery
        );

        conn.polling = true;
        conn.schedulePoll(0);

        return conn;
    }

    /** Only one thing can be read at a time, so everything is read from the poll loop, one after another. */
    private async read(characteristic: BluetoothRemoteGATTCharacteristic): Promise<Uint8Array> {
        const e = await characteristic.readValue();
        return this.encrypter.decrypt(new Uint8Array(e.buffer, e.byteOffset, e.byteLength));
    }

    private emitBatteryLevel(rawLevel: number, timestamp = now()): void {
        if (!Number.isFinite(rawLevel)) {
            return;
        }
        const batteryLevel = Math.min(100, Math.max(0, Math.round(rawLevel)));
        const forceEmission = this.forceNextBatteryEmission;
        this.forceNextBatteryEmission = false;
        if (!forceEmission && this.lastBatteryLevel === batteryLevel) {
            return;
        }
        this.lastBatteryLevel = batteryLevel;
        this.events$.next({
            type: 'BATTERY',
            batteryLevel,
            timestamp,
        });
    }

    /** Reads the position, unless the cube is turned meanwhile: then it is read again on the next round. */
    private async readFacelets(moveCnt: number): Promise<void> {
        const facelets = parseGen1Facelets(await this.read(this.chrFacelets));
        if ((await this.read(this.chrState))[12] !== moveCnt) return;
        this.wantsFacelets = false;
        this.events$.next({
            timestamp: now(),
            type: 'FACELETS',
            serial: moveCnt,
            facelets,
            state: {
                CP: [...GEN1_SOLVED_STATE.CP],
                CO: [...GEN1_SOLVED_STATE.CO],
                EP: [...GEN1_SOLVED_STATE.EP],
                EO: [...GEN1_SOLVED_STATE.EO],
            },
        });
    }

    private schedulePoll(delayMs: number): void {
        if (!this.polling || this.teardown) return;
        setTimeout(() => void this.pollLoop(), delayMs);
    }

    private async pollLoop(): Promise<void> {
        if (!this.polling || this.teardown) return;
        try {
            const t = await this.read(this.chrState);
            const moveCnt = t[12]!;
            const missed = this.prevMoveCnt === -1 ? 0 : (moveCnt - this.prevMoveCnt) & 255;
            if (missed > 0) {
                // The cube repeats its last 6 moves. If more were missed, its position says the rest.
                if (missed > 6) this.wantsFacelets = true;
                const times = await this.read(this.chrMoves);
                this.emitMoves(t, times, moveCnt, Math.min(missed, 6));
            }
            this.prevMoveCnt = moveCnt;
            if (this.wantsFacelets) await this.readFacelets(moveCnt);
            if (this.wantsBattery || now() - this.batteryReadAt > 60_000) {
                this.emitBatteryLevel((await this.read(this.chrBattery))[7]!);
                this.wantsBattery = false;
                this.batteryReadAt = now();
            }
            this.pollFailures = 0;
            this.schedulePoll(30);
        } catch (error) {
            if (this.teardown) return;
            trace(`could not be read: ${error instanceof Error ? error.message : String(error)}`);
            this.pollFailures++;
            this.schedulePoll(Math.min(50 * 2 ** this.pollFailures, 2000));
        }
    }

    /** `state` holds the last 6 moves, oldest first; `times` the milliseconds before each of the last 9. */
    private emitMoves(state: Uint8Array, times: Uint8Array, moveCnt: number, count: number): void {
        const timestamp = now();
        for (let r = count - 1; r >= 0; r--) {
            const code = state[18 - r]!;
            const face = Math.floor(code / 3);
            if (face > 5) continue;
            this.cubeTime += times[17 - 2 * r]! | (times[18 - 2 * r]! << 8);
            const half = code % 3 === 1;
            const direction = code % 3 === 2 ? 1 : 0;
            const move = {
                timestamp,
                type: 'MOVE' as const,
                face,
                direction,
                move: 'URFDLB'.charAt(face) + (direction ? "'" : ''),
                cubeTimestamp: this.cubeTime,
                localTimestamp: r === 0 ? timestamp : null,
            };
            // A half turn is one move to this cube and two quarter turns to everyone else. Only the second has the number.
            if (half) this.events$.next(move as GanCubeEvent);
            this.events$.next({ ...move, serial: (moveCnt - r) & 255 });
        }
    }

    private async handleDisconnect(): Promise<void> {
        if (this.teardown) return;
        this.teardown = true;
        this.polling = false;
        this.lastBatteryLevel = null;
        this.forceNextBatteryEmission = false;
        this.device.removeEventListener('gattserverdisconnected', this.onGattDisconnected);
        this.events$.next({ timestamp: now(), type: 'DISCONNECT' });
        this.events$.complete();
    }

    async sendCubeCommand(command: GanCubeCommand): Promise<void> {
        switch (command.type) {
            case 'REQUEST_BATTERY':
                this.forceNextBatteryEmission = true;
                this.wantsBattery = true;
                break;
            case 'REQUEST_FACELETS':
                this.wantsFacelets = true;
                break;
            default:
                break;
        }
    }

    async disconnect(): Promise<void> {
        await this.handleDisconnect();
        if (this.device.gatt?.connected) {
            this.device.gatt.disconnect();
        }
    }
}
