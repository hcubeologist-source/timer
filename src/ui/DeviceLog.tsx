import { useSyncExternalStore } from 'react';
import type { App } from '../app';
import { clock, describe, type LogEntry } from '../devices/deviceLog';
import type { DeviceKind } from '../devices/manager';
import { useCopy } from './useApp';

interface Props {
  app: App;
  names: Record<DeviceKind, string>;
}

/** Everything devices sent lately, to read or to send to somebody who can work out what is wrong. */
export function DeviceLog({ app, names }: Props) {
  const { log } = app.devices;
  const { entries } = useSyncExternalStore(log.subscribe, log.get);
  const [copied, copy] = useCopy();
  if (!entries.length) return null;
  const line = (entry: LogEntry) => `${clock(entry.at)} ${names[entry.device]}: ${describe(entry)}`;
  const copyAll = () => copy([navigator.userAgent, ...entries.map(line)].join('\n'));
  return (
    <details className="card">
      <summary>What your devices sent</summary>
      <p className="muted">If something is wrong, copy this straight after it happens and send it along.</p>
      <button onClick={copyAll}>{copied ? 'Copied' : 'Copy all'}</button>
      <ol className="log">
        {entries.map((entry, i) => (
          <li key={entries.length - i}>
            <time>{clock(entry.at)}</time> {names[entry.device]}: {describe(entry)}
          </li>
        ))}
      </ol>
    </details>
  );
}
