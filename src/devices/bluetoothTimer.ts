import { waitForManufacturerData } from '../../vendor/smartcube-web-bluetooth/src/smartcube/attachment/address-hints';
import { connectGanTimer, GAN_TIMER_SERVICE, isGanTimer } from './ganTimer';
import { connectQiyiTimer, isQiyiTimer, QIYI_MANUFACTURER, QIYI_SERVICE, type AskAddress, type TimerConnection } from './qiyiTimer';
import type { TimerEvent } from './timerSession';

/** Beginnings of names, as makers spell them. */
const NAMES = ['QY-', 'QiYi', 'QIYI', 'GAN', 'Gan', 'gan', 'MoYu', 'MOYU', 'WCU', 'YJ', 'Timer', 'TIMER', 'timer', 'Smart', 'Cube'];

export interface PickedTimer extends TimerConnection {
  /** Whether it says "idle" only when its reset button is pressed. */
  idleIsReset: boolean;
}

/**
 * Connects the timer the user picks. There are two known ways timers talk, GAN's and QiYi's, and other
 * timers and adapters copy one of them, so what a timer offers decides how to talk to it, not its name.
 */
export async function connectBluetoothTimer(
  onEvent: (event: TimerEvent) => void,
  askAddress: AskAddress,
  onOther: (text: string) => void,
  /** Lets the user pick from everything nearby, for a timer with an unusual name. */
  showAll: boolean,
): Promise<PickedTimer> {
  const services = [QIYI_SERVICE, GAN_TIMER_SERVICE];
  const device = await navigator.bluetooth.requestDevice({
    ...(showAll
      ? { acceptAllDevices: true }
      : { filters: [...NAMES.map((namePrefix) => ({ namePrefix })), ...services.map((service) => ({ services: [service] }))] }),
    optionalServices: services,
    optionalManufacturerData: [QIYI_MANUFACTURER],
  });
  // Only sent out until it is connected.
  const advertised = /^gan/i.test(device.name ?? '') ? null : await waitForManufacturerData(device, 5000);
  const server = await device.gatt!.connect();
  // Fails when there are none, just like a picker that was closed, so that has to be told apart here.
  const found = (await server.getPrimaryServices().catch(() => [])).map(({ uuid }) => uuid);
  onOther(`${device.name ?? 'a device without a name'} offers ${found.join(', ') || 'nothing the app knows'}`);
  if (isQiyiTimer(found)) return { ...(await connectQiyiTimer(device, advertised, onEvent, askAddress, onOther)), idleIsReset: false };
  if (isGanTimer(found)) return { ...(await connectGanTimer(onEvent, device)), idleIsReset: true };
  server.disconnect();
  throw new Error(`${device.name || 'That device'} does not talk like a GAN or QiYi timer, so the app cannot read its times.`);
}
