import type { ReactNode } from 'react';
import type { App } from '../app';
import { SOURCE_URL } from '../config';
import { inspectionSetting, type Mode } from '../core/modes';
import type { Settings } from '../core/settings';
import { Segments, Switch } from './Controls';
import { FourKeyPanel } from './FourKeyPanel';
import { ModeSettings } from './Mode';
import { useAppState } from './useApp';

function Row({ label, help, children }: { label: string; help?: string; children: ReactNode }) {
  return (
    <div className="setting">
      <div>
        <b>{label}</b>
        {help && <p className="muted">{help}</p>}
      </div>
      {children}
    </div>
  );
}

const BY_CUBE = 'Starts by itself when the cube is scrambled.';
const INSPECTION_HELP: Record<Mode, string | undefined> = {
  keyboard: 'Press once to inspect, then hold and let go to start.',
  typing: undefined,
  'gan-timer': 'Press reset at zero to start it, and again to stop it. Space works too.',
  'qiyi-timer': 'Press Space to start it, or touch the time.',
  'smart-cube': BY_CUBE,
  'gan-timer+cube': BY_CUBE,
  'qiyi-timer+cube': BY_CUBE,
};

export function SettingsView({ app }: { app: App }) {
  const { settings, event } = useAppState(app);
  const toggle = (key: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings], label: string) => (
    <Switch label={label} value={settings[key]} onChange={(on) => app.change({ [key]: on })} />
  );
  const choice = <K extends keyof Settings>(key: K, label: string, options: readonly (readonly [Settings[K] & (string | number), string])[]) => (
    <Segments label={label} options={options} value={settings[key] as Settings[K] & (string | number)} onChange={(value) => app.change({ [key]: value })} />
  );

  const { mode } = settings;

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <ModeSettings app={app} />

      <section className="card">
        <h2>Clock</h2>
        {mode === 'keyboard' && (
          <Row label="Hold before starting" help="WCA timers need 0.55 seconds.">
            {choice('holdMs', 'Hold before starting', [[0, 'None'], [300, '0.3 s'], [550, '0.55 s']])}
          </Row>
        )}
        <Row label="Time shown while solving">
          {choice('running', 'Time shown while solving', [['full', '0.00'], ['tenths', '0.0'], ['seconds', '0'], ['hidden', 'Hidden']])}
        </Row>
        <Row label="Hide everything else during inspection and solves">{toggle('focus', 'Hide everything else during inspection and solves')}</Row>
      </section>

      {mode !== 'typing' && (
        <section className="card">
          <h2>Inspection</h2>
          <Row label="15 seconds before each solve" help={INSPECTION_HELP[mode]}>
            {toggle(inspectionSetting(mode), 'Inspection')}
          </Row>
          <Row label="Sound at 8 and 12 seconds" help="Stops when the solve starts. The speaker at the top of the timer turns it off too.">
            {choice('calls', 'Sound at 8 and 12 seconds', [['voice', 'Voice'], ['beep', 'Beep'], ['off', 'Off']])}
          </Row>
          <Row label="Penalties" help="Adds +2 from 15 seconds and DNF from 17.">{toggle('inspectionPenalty', 'Inspection penalties')}</Row>
        </section>
      )}

      <section className="card">
        <h2>Steps</h2>
        <Row
          label="Solving method"
          help="How solves on a smart cube are split into steps. Choose ZZ yourself if you solve the cross together with the edge orientation."
        >
          {choice('method', 'Solving method', [['auto', 'Recognise it'], ['cfop', 'CFOP'], ['roux', 'Roux'], ['zz', 'ZZ'], ['lbl', 'Layer by layer']])}
        </Row>
      </section>

      {mode === 'keyboard' && (
        <section className="card">
          <h2>Four-key start</h2>
          <FourKeyPanel app={app} />
        </section>
      )}

      <section className="card">
        <h2>Look</h2>
        <Row label="Theme">
          {choice('theme', 'Theme', [['system', 'Auto'], ['light', 'Light'], ['dark', 'Dark'], ['black', 'Black'], ['contrast', 'High contrast']])}
        </Row>
        <Row label="Scramble size">
          {choice('scrambleSize', 'Scramble size', [['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']])}
        </Row>
        <Row label="Scramble picture">{toggle('showImage', 'Scramble picture')}</Row>
      </section>

      <section className="card">
        <h2>Your data</h2>
        <p className="muted">
          Everything is kept in this browser only. Clearing the browser's data deletes it, so save a backup now and
          then.
        </p>
        <div className="row">
          <label className="button">
            Import
            <input
              type="file"
              accept=".csv,.txt,.json"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = ''; // so choosing the same file again still counts
                if (file) void app.importFile(file);
              }}
            />
          </label>
          <button onClick={() => app.saveBackup()}>Save a backup</button>
          <button onClick={() => app.saveCsv()} disabled={app.session.solves.length === 0} key={event}>
            Save this session as CSV
          </button>
        </div>
        <p className="muted">
          From csTimer: open Export there and choose Export to file, then import that file here. It brings every session
          over. A CSV file of one session works too.
        </p>
      </section>

      <footer className="about muted">
        <p>
          Free and open source under the GPLv3. <a href={SOURCE_URL}>Source code</a>.{' '}
          <button className="link" onClick={() => app.open({ type: 'shortcuts' })}>
            Keyboard shortcuts
          </button>
        </p>
        <p>
          Uses code from <a href="https://github.com/cs0x7f/cstimer">csTimer</a>, scrambles and pictures by{' '}
          <a href="https://github.com/cubing/cubing.js">cubing.js</a>, scramble rules from the WCA's{' '}
          <a href="https://github.com/thewca/tnoodle-lib">TNoodle</a>, and smart cube support from{' '}
          <a href="https://github.com/poliva/smartcube-web-bluetooth">smartcube-web-bluetooth</a>.
        </p>
      </footer>
    </div>
  );
}
