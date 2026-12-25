import { useEffect, useState } from 'react';
import type { App } from '../app';
import { APP_NAME, SOURCE_URL } from '../config';
import { formatSolve } from '../core/time';
import type { EventId, Solve } from '../core/types';
import { DevicesPanel } from './DevicesPanel';
import { FourKeyPanel } from './FourKeyPanel';
import { Averages, LastSolve, Scramble } from './Parts';
import { canPopOut, openPopOut, PopOut } from './PopOut';
import { TimerFace } from './TimerFace';
import { useAppState, useEventSolves, useTimer } from './useApp';

const EVENTS: [EventId, string][] = [
  ['333', '3x3'],
  ['fto', 'FTO'],
];

const SOURCES: Record<Solve['source'], string> = {
  keyboard: 'Keyboard',
  touch: 'Touch',
  'four-key': 'Four keys',
  'smart-cube': 'Smart cube',
  'gan-timer': 'GAN timer',
  'qiyi-timer': 'QiYi timer',
  csTimer: 'csTimer',
};

export function Page({ app }: { app: App }) {
  const { event, popOut, problem } = useAppState(app);
  const { phase } = useTimer(app);
  useEffect(() => app.keys.attach(window), [app]);

  return (
    <div className="page" data-running={phase === 'running'}>
      <header>
        <h1>{APP_NAME}</h1>
        <div className="segments" role="group" aria-label="Puzzle">
          {EVENTS.map(([id, name]) => (
            <button key={id} aria-pressed={event === id} onClick={() => app.setEvent(id)}>
              {name}
            </button>
          ))}
        </div>
        {canPopOut() ? (
          <button className="primary" onClick={() => (popOut ? popOut.close() : void openPopOut(app))}>
            {popOut ? 'Close pop-out' : 'Pop out'}
          </button>
        ) : (
          <span className="muted no-pop-out">The pop-out needs Chrome, Edge or Firefox on a computer.</span>
        )}
      </header>

      {problem && (
        <div className="problem" role="alert">
          <span>{problem}</span>
          <button onClick={() => app.dismissProblem()}>Close</button>
        </div>
      )}

      <main>
        <section className="timer" aria-label="Timer">
          <Scramble app={app} />
          <TimerFace app={app} />
          <LastSolve app={app} />
          <Averages app={app} />
        </section>
        <aside>
          <section className="card">
            <h2>Devices</h2>
            <DevicesPanel app={app} />
          </section>
          <section className="card">
            <h2>Four-key start</h2>
            <FourKeyPanel app={app} />
          </section>
          <section className="card solves">
            <Solves app={app} />
          </section>
        </aside>
      </main>

      <footer>
        Free and open source under the GPLv3. <a href={SOURCE_URL}>Source code</a>. Uses code from{' '}
        <a href="https://github.com/cs0x7f/cstimer">csTimer</a>, scrambles by{' '}
        <a href="https://github.com/cubing/cubing.js">cubing.js</a> and smart cube support from{' '}
        <a href="https://github.com/poliva/smartcube-web-bluetooth">smartcube-web-bluetooth</a>.
      </footer>
      <PopOut app={app} />
    </div>
  );
}

function Solves({ app }: { app: App }) {
  const solves = useEventSolves(app);
  const [shown, setShown] = useState(50);
  return (
    <>
      <div className="card-head">
        <h2>Solves {solves.length > 0 && <span className="muted">{solves.length}</span>}</h2>
        <label className="file">
          Import csTimer CSV
          <input
            type="file"
            accept=".csv,text/csv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = ''; // so choosing the same file again still counts
              event.target.blur(); // so Space goes back to the timer
              if (file) void app.importFile(file);
            }}
          />
        </label>
      </div>
      {solves.length === 0 ? (
        <p className="muted">
          Nothing here yet. In csTimer, click the number of solves, then Export CSV, to bring your session over.
        </p>
      ) : (
        <div className="solve-list" tabIndex={0} role="region" aria-label="Solve list">
          <table>
            <thead>
              <tr>
                <th scope="col">No.</th>
                <th scope="col">Time</th>
                <th scope="col">Timed by</th>
                <th scope="col">You were in</th>
              </tr>
            </thead>
            <tbody>
              {solves.slice(0, shown).map((solve, i) => (
                <tr key={solve.id} title={solve.scramble}>
                  <td>{solves.length - i}</td>
                  <td>{formatSolve(solve)}</td>
                  <td>{SOURCES[solve.source]}</td>
                  <td>{solve.where ?? '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {solves.length > shown && (
            <button className="link" onClick={() => setShown(shown + 200)}>
              Show older solves
            </button>
          )}
        </div>
      )}
    </>
  );
}
