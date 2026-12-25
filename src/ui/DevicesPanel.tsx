import { useState, type FormEvent } from 'react';
import type { App } from '../app';
import { isAddress, type DeviceKind } from '../devices/manager';
import { useAppState, useDevices } from './useApp';

const DEVICES: [DeviceKind, string][] = [
  ['smart-cube', 'Smart cube'],
  ['gan-timer', 'GAN timer'],
  ['qiyi-timer', 'QiYi timer or adapter'],
];

export function DevicesPanel({ app }: { app: App }) {
  const state = useDevices(app);
  const { event } = useAppState(app);

  if (!('bluetooth' in navigator)) {
    return (
      <p className="muted">
        This browser cannot use Bluetooth. Open this page in Chrome or Edge on a computer or an Android phone.
      </p>
    );
  }

  const cubeHelp =
    event !== '333'
      ? 'Switch to 3x3 to time solves with the cube.'
      : {
          'waiting for scramble': 'Do the scramble on the cube. The clock starts on your next turn after it.',
          scrambled: 'Scrambled. Your next turn starts the clock.',
          solving: 'Timing. It stops when the cube is solved.',
        }[state.cubeStage];

  return (
    <>
      <ul className="devices">
        {DEVICES.map(([kind, label]) => {
          const device = state[kind];
          const detail = {
            off: device.error,
            connecting: device.progress ?? 'Choose it in the browser window',
            on: [device.name, device.last, device.battery !== undefined && `${device.battery}% battery`]
              .filter(Boolean)
              .join(' · '),
          }[device.state];
          return (
            <li key={kind}>
              <span className="dot" data-state={device.state} />
              <div>
                <b>{label}</b>
                {detail && (
                  <p className={device.state === 'off' ? 'error' : 'muted'} role="status">
                    {detail}
                  </p>
                )}
              </div>
              {device.state === 'on' ? (
                <button onClick={() => void app.devices.disconnect(kind)}>Disconnect</button>
              ) : (
                <button disabled={device.state === 'connecting'} onClick={() => void app.devices.connect(kind)}>
                  {device.state === 'connecting' ? 'Connecting…' : 'Connect'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {state.askingAddress && <AddressForm key={state.askingAddress.deviceName} {...state.askingAddress} />}
      {state['smart-cube'].state === 'on' && (
        <div className="cube-help">
          <p role="status">{cubeHelp}</p>
          {event === '333' && state.cubeStage === 'waiting for scramble' && (
            <div className="row">
              <button onClick={() => app.devices.tracker.markSolved()}>My cube is solved now</button>
              <button disabled={state.cubeSolved} onClick={() => app.devices.tracker.arm()}>
                Start on my next turn
              </button>
            </div>
          )}
        </div>
      )}
    </>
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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isAddress(address)) answer(address);
    else setTried(true);
  };
  return (
    <form className="address" onSubmit={submit}>
      <label htmlFor="address">
        Bluetooth address of {deviceName || 'this device'}
        <span className="muted">
          {' '}
          In Chrome, open <code>chrome://bluetooth-internals/#devices</code>, press Start Scan and copy the address
          next to its name.
        </span>
      </label>
      <input
        id="address"
        value={address}
        onChange={(event) => setAddress(event.target.value)}
        placeholder="AA:BB:CC:11:22:33"
        autoComplete="off"
        spellCheck={false}
        aria-invalid={tried && !isAddress(address)}
      />
      {tried && !isAddress(address) && (
        <p className="error">Enter six pairs of letters and numbers, with a colon between each pair.</p>
      )}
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
