import { useState, type FormEvent } from 'react';
import type { App } from '../app';
import { isSmartCubeEvent } from '../core/events';
import { isAddress, type DeviceKind } from '../devices/manager';
import { DialogBox } from './Controls';
import { DeviceLog } from './DeviceLog';
import { useAppState, useDevicePart, useDevices } from './useApp';
import { LiveCube } from './LiveCube';

const DEVICES: [DeviceKind, string, string][] = [
  ['smart-cube', 'Smart cube', 'Turn a face to wake it, then connect. GAN, MoYu, QiYi, Giiker and GoCube.'],
  ['gan-timer', 'GAN timer', 'Turn on Bluetooth on the timer first.'],
  ['qiyi-timer', 'Bluetooth timer', 'QiYi timers and adapters, and others that work like a QiYi or GAN timer. Turn it on first.'],
];
const NAMES = Object.fromEntries(DEVICES.map(([kind, name]) => [kind, name])) as Record<DeviceKind, string>;

export function DevicesView({ app }: { app: App }) {
  const state = useDevices(app);
  const { event } = useAppState(app);
  const cubeOn = ['on', 'reconnecting'].includes(state['smart-cube'].state);

  if (!('bluetooth' in navigator)) {
    return (
      <div className="page">
        <h1>Devices</h1>
        <div className="empty">
          <p>This browser cannot use Bluetooth.</p>
          <p className="muted">Open this page in Chrome or Edge, on a computer or an Android phone.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <h1>Devices</h1>
      <ul className="card devices">
        {DEVICES.map(([kind, label, help]) => {
          const device = state[kind];
          const detail = {
            off: device.error ?? help,
            connecting: device.progress ?? 'Choose it in the browser window',
            reconnecting: `Lost the connection to ${device.name}. Turn a face to keep it awake while it reconnects.`,
            on: [device.name, device.last, device.battery !== undefined && `${device.battery}% battery`]
              .filter(Boolean)
              .join(', '),
          }[device.state];
          return (
            <li key={kind}>
              <span className="dot" data-state={device.state} />
              <div>
                <b>{label}</b>
                <p className={device.error ? 'error' : 'muted'} role="status">
                  {detail}
                </p>
              </div>
              {device.state === 'on' || device.state === 'reconnecting' ? (
                <button onClick={() => void app.devices.disconnect(kind)}>
                  {device.state === 'on' ? 'Disconnect' : 'Stop trying'}
                </button>
              ) : (
                <>
                  {kind === 'qiyi-timer' && device.state === 'off' && (
                    <button className="quiet" onClick={() => void app.devices.connect(kind, true)}>
                      Not listed?
                    </button>
                  )}
                  <button className="primary" disabled={device.state === 'connecting'} onClick={() => void app.devices.connect(kind)}>
                    {device.state === 'connecting' ? 'Connecting…' : 'Connect'}
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {state.askingAddress && (
        <div className="card">
          <AddressForm key={state.askingAddress.deviceName} {...state.askingAddress} />
        </div>
      )}

      {cubeOn && (
        <section className="card cube-card">
          <LiveCube app={app} />
          <div>
            <h2>Does this match your cube?</h2>
            <p className="muted">
              It should copy every turn. If the colours are wrong, solve the cube in your hands and press the button.
              You only need to do this once.
            </p>
            <button onClick={() => app.devices.markCubeSolved()}>My cube is solved now</button>
            {!isSmartCubeEvent(event) && <p className="muted">Switch to 3x3 to time solves with it.</p>}
          </div>
        </section>
      )}

      <section className="card">
        <h2>How it works</h2>
        <ul className="plain">
          <li>
            <b>Smart cube:</b> do the scramble on the cube. Inspection starts by itself, your first turn starts the
            clock, and solving the cube stops it.
          </li>
          <li>
            <b>Timers:</b> solves are saved by themselves, even while you use another app. On a GAN timer, press reset
            at zero to start inspection, and again to stop it. With other timers, start it with Space.
          </li>
        </ul>
      </section>

      <DeviceLog app={app} names={NAMES} />
    </div>
  );
}

/** The same question on the other pages, where a smart cube can be connected too. */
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
