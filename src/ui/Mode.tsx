import { useState, type FormEvent } from 'react';
import type { App } from '../app';
import { eventInfo } from '../core/events';
import { MODES, type Mode } from '../core/modes';
import { isAddress, type DeviceKind, type DevicesState } from '../devices/manager';
import { DialogBox } from './Controls';
import { DeviceLog } from './DeviceLog';
import { DEVICE_NAMES } from './deviceNames';
import { Icon } from './Icon';
import { LiveCube } from './LiveCube';
import { useAppState, useDevicePart, useMode } from './useApp';

const GROUPS: [string, Mode[]][] = [
  ['Without Bluetooth', ['keyboard', 'typing']],
  ['One device', ['gan-timer', 'qiyi-timer', 'smart-cube']],
  ['Timer and cube together', ['gan-timer+cube', 'qiyi-timer+cube']],
];
const HAS_BLUETOOTH = 'bluetooth' in navigator;

export const devicesOf = (mode: Mode): DeviceKind[] => {
  const { timer, cube } = MODES[mode];
  return [...(timer ? [timer] : []), ...(cube ? (['smart-cube'] as const) : [])];
};

/** The one place where the way of timing is chosen. Shown in Settings and above the timer. */
function ModeSelect({ app, id }: { app: App; id?: string }) {
  const { settings } = useAppState(app);
  return (
    <select
      id={id}
      aria-label="Timer mode"
      value={settings.mode}
      onChange={(event) => {
        app.change({ mode: event.target.value as Mode });
        event.target.blur(); // so Space goes back to the timer
      }}
    >
      {GROUPS.map(([label, modes]) => (
        <optgroup key={label} label={label}>
          {modes.map((mode) => (
            <option key={mode} value={mode} disabled={!HAS_BLUETOOTH && devicesOf(mode).length > 0}>
              {MODES[mode].name}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** One state for all the devices of a mode, to show as a dot. */
function stateOf(devices: DevicesState, mode: Mode) {
  const states = devicesOf(mode).map((kind) => devices[kind].state);
  if (states.length === 0) return null;
  if (states.every((state) => state === 'on')) return 'on';
  return states.some((state) => state === 'connecting' || state === 'reconnecting') ? 'connecting' : 'off';
}

/** The same choice above the timer, showing what is used right now. */
export function ModePicker({ app }: { app: App }) {
  const { mode, name } = useMode(app);
  const state = useDevicePart(app, (devices) => stateOf(devices, mode));
  return (
    <span className="picker mode-picker">
      {state && <span className="dot" data-state={state} />}
      <Icon name={state ? 'devices' : mode === 'typing' ? 'type' : 'timer'} />
      <span>{name}</span>
      {state === 'on' && <span className="hidden">connected</span>}
      <Icon name="down" />
      <ModeSelect app={app} />
    </span>
  );
}

const WAKE: Record<DeviceKind, string> = {
  'smart-cube': 'Turn a face to wake it, then connect. GAN, MoYu, QiYi, Giiker and GoCube.',
  'gan-timer': 'Turn on Bluetooth on the timer, then connect.',
  'qiyi-timer': 'Turn it on, then connect.',
};

export function ConnectButton({ app, kind, children }: { app: App; kind: DeviceKind; children?: string }) {
  const connecting = useDevicePart(app, (devices) => devices[kind].state === 'connecting');
  return (
    <button className="primary" disabled={connecting} onClick={() => void app.devices.connect(kind)}>
      <Icon name="devices" /> {connecting ? 'Connecting…' : (children ?? 'Connect')}
    </button>
  );
}

function DeviceRow({ app, kind }: { app: App; kind: DeviceKind }) {
  const device = useDevicePart(app, (devices) => devices[kind]);
  const detail = {
    off: device.error ?? WAKE[kind],
    connecting: device.progress ?? 'Choose it in the browser window',
    reconnecting: `Lost the connection to ${device.name}. Turn a face to keep it awake while it reconnects.`,
    on: [device.name, device.last, device.battery !== undefined && `${device.battery}% battery`].filter(Boolean).join(', '),
  }[device.state];
  return (
    <div className="setting device">
      <div>
        <b>
          <span className="dot" data-state={device.state} /> {DEVICE_NAMES[kind]}
        </b>
        <p className={device.error ? 'error' : 'muted'} role="status">
          {detail}
        </p>
      </div>
      {device.state === 'on' || device.state === 'reconnecting' ? (
        <button onClick={() => void app.devices.disconnect(kind)}>{device.state === 'on' ? 'Disconnect' : 'Stop trying'}</button>
      ) : (
        <>
          {kind === 'qiyi-timer' && device.state === 'off' && (
            <button className="quiet" onClick={() => void app.devices.connect(kind, true)}>
              Not listed?
            </button>
          )}
          <ConnectButton app={app} kind={kind} />
        </>
      )}
    </div>
  );
}

/** For a cube that has lost count of its own turns. */
function CubeCheck({ app }: { app: App }) {
  const isHere = useDevicePart(app, ({ 'smart-cube': { state } }) => state === 'on' || state === 'reconnecting');
  if (!isHere) return null;
  return (
    <div className="setting cube-check">
      <LiveCube app={app} />
      <div>
        <b>Does this match your cube?</b>
        <p className="muted">
          It should copy every turn. If the colours are wrong, solve the cube in your hands and press the button. You only
          need to do this once.
        </p>
        <button onClick={() => app.devices.markCubeSolved()}>My cube is solved now</button>
      </div>
    </div>
  );
}

/** How solves are timed, and the devices for it. */
export function ModeSettings({ app }: { app: App }) {
  const { settings, event } = useAppState(app);
  const chosen = MODES[settings.mode];
  const { mode, name } = useMode(app);
  return (
    <section className="card">
      <h2>Timer mode</h2>
      <div className="setting">
        <div>
          <label htmlFor="mode">
            <b>How you time your solves</b>
          </label>
          <p className="muted">{chosen.help}</p>
          {mode !== settings.mode && mode !== 'typing' && (
            <p className="muted">
              {eventInfo(event).name} is open now, which uses this instead: {name}.
            </p>
          )}
          {!HAS_BLUETOOTH && (
            <p className="muted">
              This browser cannot use Bluetooth. For smart cubes and timers, open this page in Chrome or Edge, on a computer
              or an Android phone.
            </p>
          )}
        </div>
        <ModeSelect app={app} id="mode" />
      </div>
      {devicesOf(settings.mode).map((kind) => (
        <DeviceRow key={kind} app={app} kind={kind} />
      ))}
      {chosen.cube && <CubeCheck app={app} />}
      <DeviceLog app={app} />
    </section>
  );
}

/** Asks for the address of a device that does not say it itself. */
export function AddressDialog({ app }: { app: App }) {
  const asking = useDevicePart(app, (devices) => devices.askingAddress);
  if (!asking) return null;
  return (
    <DialogBox title="One more thing" onClose={() => asking.answer(null)}>
      <AddressForm {...asking} />
    </DialogBox>
  );
}

interface AddressFormProps {
  deviceName: string;
  guess: string;
  answer: (address: string | null) => void;
}

function AddressForm({ deviceName, guess, answer }: AddressFormProps) {
  const [address, setAddress] = useState(guess);
  const [tried, setTried] = useState(false);
  const wrong = tried && !isAddress(address);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isAddress(address)) answer(address);
    else setTried(true);
  };
  return (
    <form className="address" onSubmit={submit}>
      <label htmlFor="address">Bluetooth address of {deviceName || 'this device'}</label>
      <p className="muted">
        In Chrome, open <code>chrome://bluetooth-internals/#devices</code>, press Start Scan and copy the address next
        to its name. You only need to do this once.
      </p>
      <input
        id="address"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        placeholder="AA:BB:CC:11:22:33"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={wrong}
      />
      {wrong && <p className="error">Enter six pairs of letters and numbers, with a colon between each pair.</p>}
      <div className="row">
        <button type="submit" className="primary">
          Connect
        </button>
        <button type="button" onClick={() => answer(null)}>
          Cancel
        </button>
      </div>
    </form>
  );
}
