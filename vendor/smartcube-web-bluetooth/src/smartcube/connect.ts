import { filter, Observable, take, TimeoutError, type Subscription } from 'rxjs';
import { buildRequestDeviceOptions } from './attachment/build-picker-options';
import { collectPrimaryServiceUuids } from './attachment/gatt-snapshot';
import { resolveProtocolByGatt } from './attachment/profile-rank';
import {
    removeCachedMacForDevice,
    setCachedMacForDevice,
    waitForManufacturerData,
} from './attachment/address-hints';
import type { ConnectSmartCubeOptions, DeviceSelectionMode } from './attachment/types';
import type { MacAddressProvider, SmartCubeConnection, SmartCubeEvent } from './types';
import { CubieCube } from './cubie-cube';
import { parse2x2Facelets } from './facelets-2x2';
import { getRegisteredProtocols } from './protocol';

/**
 * MoYu-style payloads always yield 54-char FACELETS from {U,F,R,B,L,D} even when AES decrypt is wrong;
 * event-type checks are insufficient. Validate sticker counts and geometry for the reported size.
 */
function isMacCacheProofEvent(e: SmartCubeEvent): boolean {
    if (e.type !== 'FACELETS') {
        return false;
    }
    return e.facelets.length === 24
        ? parse2x2Facelets(e.facelets) !== null
        : e.facelets.length === 54 && new CubieCube().fromFacelet(e.facelets) !== -1;
}

const MAC_VERIFY_TIMEOUT_MS = 10_000;

/**
 * Asks the cube once for everything it can say about itself, in the order csTimer does. Not waited
 * for, so a stuck write cannot block verification or leave the UI on "Verifying…" indefinitely.
 */
async function askForEverything(conn: SmartCubeConnection): Promise<void> {
    const { hardware, facelets, battery } = conn.capabilities;
    if (hardware) await conn.sendCommand({ type: 'REQUEST_HARDWARE' }).catch(() => {});
    if (facelets) await conn.sendCommand({ type: 'REQUEST_FACELETS' }).catch(() => {});
    if (battery) await conn.sendCommand({ type: 'REQUEST_BATTERY' }).catch(() => {});
}

/** Keeps what the cube says until the app starts listening, so nothing has to be asked twice. */
function heldUntilHeard(conn: SmartCubeConnection): SmartCubeConnection {
    const held: SmartCubeEvent[] = [];
    const holding = conn.events$.subscribe((event) => held.push(event));
    return {
        deviceName: conn.deviceName,
        deviceMAC: conn.deviceMAC,
        protocol: conn.protocol,
        capabilities: conn.capabilities,
        events$: new Observable((subscriber) => {
            holding.unsubscribe();
            held.splice(0).forEach((event) => subscriber.next(event));
            return conn.events$.subscribe(subscriber);
        }),
        sendCommand: (command) => conn.sendCommand(command),
        disconnect: () => conn.disconnect(),
    };
}

/**
 * Wait until we see decrypted/valid cube traffic so we do not persist a wrong MAC
 * (GAN / MoYu32 / QiYi can complete GATT setup before crypto is proven).
 */
function waitForVerifiedCubeEvent(
    conn: SmartCubeConnection,
    timeoutMs: number,
    signal?: AbortSignal
): Promise<void> {
    return new Promise((resolve, reject) => {
        let settled = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let sub: Subscription | undefined;

        const cleanup = (): void => {
            if (timer !== undefined) {
                clearTimeout(timer);
                timer = undefined;
            }
            sub?.unsubscribe();
            sub = undefined;
            if (signal) {
                signal.removeEventListener('abort', onAbort);
            }
        };

        const finish = (action: () => void): void => {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            action();
        };

        const onAbort = (): void => {
            finish(() => reject(new DOMException('Aborted', 'AbortError')));
        };

        if (signal) {
            if (signal.aborted) {
                finish(() => reject(new DOMException('Aborted', 'AbortError')));
                return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
        }

        timer = setTimeout(() => {
            finish(() =>
                reject(
                    new TimeoutError({
                        seen: 0,
                        lastValue: null,
                        meta: null,
                    })
                )
            );
        }, timeoutMs);

        sub = conn.events$.pipe(filter(isMacCacheProofEvent), take(1)).subscribe({
            next: () => {
                finish(() => resolve());
            },
            error: (err: unknown) => {
                finish(() => reject(err));
            },
            complete: () => {
                // Reached first when the connection ends before the cube has said anything.
                finish(() => reject(new DOMException('The cube ended the connection', 'NetworkError')));
            },
        });
    });
}

function isMacAddressProvider(x: unknown): x is MacAddressProvider {
    return typeof x === 'function';
}

function normalizeOptions(
    arg?: MacAddressProvider | ConnectSmartCubeOptions
): ConnectSmartCubeOptions {
    if (arg === undefined) {
        return {};
    }
    if (isMacAddressProvider(arg)) {
        return { macAddressProvider: arg };
    }
    return arg;
}

export async function connectSmartCube(
    arg?: MacAddressProvider | ConnectSmartCubeOptions
): Promise<SmartCubeConnection> {
    const opts = normalizeOptions(arg);
    const protocols = getRegisteredProtocols();

    if (protocols.length === 0) {
        throw new Error('No smartcube protocols registered');
    }

    const mode: DeviceSelectionMode = opts.deviceSelection ?? 'filtered';
    const requestOptions = buildRequestDeviceOptions(protocols, mode, {
        deviceName: opts.deviceName,
    });
    opts.onStatus?.('Select your cube…');

    const device = opts.device ?? (await navigator.bluetooth.requestDevice(requestOptions));
    opts.onDevice?.(device);

    opts.onStatus?.('Reading advertisements…');
    const advertisementManufacturerData = opts.device
        ? null // its address is known from the first time
        : await waitForManufacturerData(device, opts.enableAddressSearch ? 8000 : 2500);

    opts.onStatus?.('Connecting…');
    const serviceUuids = await collectPrimaryServiceUuids(device, opts.signal);

    const protocol = resolveProtocolByGatt(protocols, serviceUuids, device);

    if (!protocol) {
        try {
            device.gatt?.disconnect();
        } catch {
            /* ignore */
        }
        throw new Error("Selected device doesn't match any registered smartcube protocol");
    }

    const context = {
        serviceUuids,
        advertisementManufacturerData,
        enableAddressSearch: opts.enableAddressSearch === true,
        onStatus: opts.onStatus,
        signal: opts.signal,
    };

    let conn: SmartCubeConnection;
    try {
        conn = await protocol.connect(device, opts.macAddressProvider, context);
    } catch (e) {
        try {
            device.gatt?.disconnect();
        } catch {
            /* ignore */
        }
        throw e;
    }
    const connection = heldUntilHeard(conn);
    if (!conn.deviceMAC) {
        void askForEverything(conn);
    } else {
        opts.onStatus?.('Verifying connection…');
        try {
            const verifyPromise = waitForVerifiedCubeEvent(
                conn,
                MAC_VERIFY_TIMEOUT_MS,
                opts.signal
            );
            void askForEverything(conn);
            await verifyPromise;
        } catch (e) {
            const aborted = e instanceof DOMException && e.name === 'AbortError';
            // Silence can mean a wrong address. A lost connection, or an address that worked before, does not.
            if (e instanceof TimeoutError && !opts.device) {
                removeCachedMacForDevice(device);
            }
            try {
                device.gatt?.disconnect();
            } catch {
                /* ignore */
            }
            if (aborted) {
                throw e;
            }
            if (e instanceof TimeoutError) {
                throw new Error(
                    'Timed out waiting for cube data. Check the Bluetooth MAC address and try again.'
                );
            }
            throw e;
        }
        setCachedMacForDevice(device, conn.deviceMAC);
    }
    return connection;
}
