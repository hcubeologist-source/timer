import type { ReactNode } from 'react';
import type { App } from '../app';
import { SOURCE_URL } from '../config';
import type { Settings } from '../core/settings';
import { Segments, Switch } from './Controls';
import { FourKeyPanel } from './FourKeyPanel';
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

export function SettingsView({ app }: { app: App }) {
  const { settings, event } = useAppState(app);
  const toggle = (key: { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings], label: string) => (
    <Switch label={label} value={settings[key]} onChange={(on) => app.change({ [key]: on })} />
  );
  const choice = <K extends keyof Settings>(key: K, label: string, options: readonly (readonly [Settings[K] & (string | number), string])[]) => (
    <Segments label={label} options={options} value={settings[key] as Settings[K] & (string | number)} onChange={(value) => app.change({ [key]: value })} />
  );

  return (
    <div className="page settings">
      <h1>Settings</h1>

      <section className="card">
        <h2>Timing</h2>
        <Row label="Enter results by">
          {choice('entry', 'Enter results by', [['timer', 'Timer'], ['typing', 'Typing']])}
        </Row>
        <Row label="Hold before starting" help="WCA timers need 0.55 seconds.">
          {choice('holdMs', 'Hold before starting', [[0, 'None'], [300, '0.3 s'], [550, '0.55 s']])}
        </Row>
        <Row label="Time shown while solving">
          {choice('running', 'Time shown while solving', [['full', '0.00'], ['tenths', '0.0'], ['seconds', '0'], ['hidden', 'Hidden']])}
        </Row>
        <Row label="Fade everything else while solving">{toggle('focus', 'Fade everything else while solving')}</Row>
      </section>

      <section className="card">
        <h2>Inspection</h2>
        <Row label="15 seconds before each solve" help="Press once to inspect, then hold and let go to start.">
          {toggle('inspection', 'Inspection')}
        </Row>
        <Row label="Start when a smart cube is scrambled">{toggle('cubeInspection', 'Start inspection when a smart cube is scrambled')}</Row>
        <Row label="Start with a GAN timer's reset button" help="Press reset at zero to start, and again to stop.">
          {toggle('resetInspection', "Start inspection with a GAN timer's reset button")}
        </Row>
        <Row label="Call out 8 and 12 seconds">
          {choice('calls', 'Call out 8 and 12 seconds', [['voice', 'Voice'], ['beep', 'Beep'], ['off', 'Off']])}
        </Row>
        <Row label="Penalties" help="Adds +2 from 15 seconds and DNF from 17.">{toggle('inspectionPenalty', 'Inspection penalties')}</Row>
      </section>

      <section className="card">
        <h2>Smart cube</h2>
        <Row
          label="Solving method"
          help="How your solves are split into steps. Choose ZZ yourself if you solve the cross together with the edge orientation."
        >
          {choice('method', 'Solving method', [['auto', 'Recognise it'], ['cfop', 'CFOP'], ['roux', 'Roux'], ['zz', 'ZZ'], ['lbl', 'Layer by layer']])}
        </Row>
      </section>

      <section className="card">
        <h2>Four-key start</h2>
        <FourKeyPanel app={app} />
      </section>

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
