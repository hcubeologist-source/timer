import { useState, type FormEvent } from 'react';
import type { App } from '../app';
import { isSmartCubeEvent } from '../core/events';
import { isAddress, type DeviceKind } from '../devices/manager';
import { useAppState, useDevices } from './useApp';
import { VirtualCube } from './VirtualCube';

const DEVICES: [DeviceKind, string, string][] = [
  ['smart-cube', 'Smart cube', 'Turn a face to wake it, then connect. GAN, MoYu, QiYi, Giiker and GoCube.'],
  ['gan-timer', 'GAN timer', 'Turn on Bluetooth on the timer first.'],
  ['qiyi-timer', 'QiYi timer or adapter', 'Turn it on first.'],
];
const NAMES = Object.fromEntries(DEVICES.map(([kind, name]) => [kind, name]));

export function DevicesView({ app }: { app: App }) {
  const state = useDevices(app);
  const { event } = useAppState(app);
  const cubeOn = state['smart-cube'].state === 'on';

  if (!('bluetooth' in navigator)) {
    return (
      <div className="page narrow">
        <h1>Devices</h1>
        <div className="empty">
          <p>This browser cannot use Bluetooth.</p>
          <p className="muted">Open this page in Chrome or Edge, on a computer or an Android phone.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page narrow">
      <h1>Devices</h1>
      <ul className="card devices">
        {DEVICES.map(([kind, label, help]) => {
          const device = state[kind];
          const detail = {
            off: device.error ?? help,
            connecting: device.progress ?? 'Choose it in the browser window',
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
              {device.state === 'on' ? (
                <button onClick={() => void app.devices.disconnect(kind)}>Disconnect</button>
              ) : (
                <button className="primary" disabled={device.state === 'connecting'} onClick={() => void app.devices.connect(kind)}>
                  {device.state === 'connecting' ? 'Connecting…' : 'Connect'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {state.askingAddress && <AddressForm key={state.askingAddress.deviceName} {...state.askingAddress} />}

      {cubeOn && (
        <section className="card cube-card">
          <VirtualCube app={app} />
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
            <b>Timers:</b> press reset at zero to start inspection, and again to stop it. Solves are saved by
            themselves, even while you use another app.
          </li>
          <li>
            <b>QiYi:</b> its reset button starts inspection once it has been at zero for 10 seconds. It sometimes
            reports a reset nobody pressed, and the wait tells the two apart.
          </li>
        </ul>
      </section>

      {state.log.length > 0 && (
        <details className="card">
          <summary>What your devices sent</summary>
          <ol className="log">
            {state.log.map(({ at, device, text }, i) => (
              <li key={state.log.length - i}>
                <time>{new Date(at).toLocaleTimeString()}</time> {NAMES[device]}: {text}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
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
    <form className="card address" onSubmit={submit}>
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
