import { useEffect } from 'react';
import type { App, View } from '../app';
import { APP_NAME } from '../config';
import { eventInfo, shortName } from '../core/events';
import { IconButton } from './Controls';
import { DevicesView } from './DevicesView';
import { Dialogs } from './Dialogs';
import { EventIcon, Icon, type IconName } from './Icon';
import { canPopOut, openPopOut, PopOut } from './PopOut';
import { Scramble, ScrambleImage, useCubeGuide } from './Scramble';
import { SettingsView } from './SettingsView';
import { Notice, QuickAverages, SolveBar } from './SolveBar';
import { SolveList } from './SolveList';
import { StatsPanel, StatsView } from './Stats';
import { applyTheme, onSystemTheme } from './theme';
import { TimerFace } from './TimerFace';
import { Trend } from './charts';
import { useAppState, useDevices, useSession, useTimer } from './useApp';
import { VirtualCube } from './VirtualCube';

const VIEWS: [View, IconName, string][] = [
  ['timer', 'timer', 'Timer'],
  ['solves', 'list', 'Solves'],
  ['stats', 'stats', 'Stats'],
  ['devices', 'devices', 'Devices'],
  ['settings', 'settings', 'Settings'],
];

export function Page({ app }: { app: App }) {
  const { view, problem, settings } = useAppState(app);
  const { phase } = useTimer(app);
  useEffect(() => app.keys.attach(window), [app]);
  useEffect(() => {
    applyTheme(settings.theme, document);
    return onSystemTheme(() => applyTheme(settings.theme, document));
  }, [settings.theme]);

  return (
    <div className="app" data-solving={settings.focus && phase === 'running'}>
      <Nav app={app} />
      <TopBar app={app} />
      <main>
        {problem && (
          <div className="problem" role="alert">
            <span>{problem}</span>
            <IconButton icon="close" label="Close" onClick={() => app.dismissProblem()} />
          </div>
        )}
        {view === 'timer' && <TimerView app={app} />}
        {view === 'solves' && <SolveList app={app} />}
        {view === 'stats' && <StatsView app={app} />}
        {view === 'devices' && <DevicesView app={app} />}
        {view === 'settings' && <SettingsView app={app} />}
      </main>
      <Notice app={app} />
      <Dialogs app={app} />
      <PopOut app={app} />
    </div>
  );
}

function Nav({ app }: { app: App }) {
  const { view } = useAppState(app);
  const devices = useDevices(app);
  const connected = (['smart-cube', 'gan-timer', 'qiyi-timer'] as const).some((kind) => devices[kind].state === 'on');
  return (
    <nav aria-label={APP_NAME}>
      {VIEWS.map(([id, icon, label]) => (
        <button key={id} data-view={id} aria-current={view === id ? 'page' : undefined} onClick={() => app.go(id)}>
          <Icon name={icon} />
          {label}
          {id === 'devices' && connected && <span className="connected">connected</span>}
        </button>
      ))}
    </nav>
  );
}

function TopBar({ app }: { app: App }) {
  const { event, popOut, settings, view } = useAppState(app);
  const { kind, inspection } = eventInfo(event);
  const onTimer = view === 'timer';
  return (
    <header className="top-bar">
      <button className="picker" onClick={() => app.open({ type: 'event' })} aria-label={`Event: ${eventInfo(event).name}`}>
        <EventIcon event={event} />
        <b>{shortName(event)}</b>
        <Icon name="down" />
      </button>
      <button className="picker session" onClick={() => app.open({ type: 'session' })} aria-label={`Session: ${app.currentSession.name}`}>
        <span>{app.currentSession.name}</span>
        <Icon name="down" />
      </button>
      <span className="spacer" />
      {onTimer && inspection && settings.entry === 'timer' && (
        <IconButton
          icon="eye"
          label="Inspection"
          text
          className="toggle"
          pressed={settings.inspection}
          onClick={() => app.change({ inspection: !settings.inspection })}
        />
      )}
      {onTimer && kind !== 'moves' && (
        <IconButton
          icon="type"
          label="Typing"
          text
          className="toggle"
          pressed={settings.entry === 'typing'}
          onClick={() => app.change({ entry: settings.entry === 'typing' ? 'timer' : 'typing' })}
        />
      )}
      {canPopOut() && (
        <IconButton
          icon="popout"
          label={popOut ? 'Close pop-out' : 'Pop out'}
          text
          className="primary"
          onClick={() => (popOut ? popOut.close() : void openPopOut(app))}
        />
      )}
    </header>
  );
}

function TimerView({ app }: { app: App }) {
  const { event, scramble, settings } = useAppState(app);
  const { solves, summary } = useSession(app);
  const cube = useCubeGuide(app);
  const { kind } = eventInfo(event);
  const recent = 100;
  return (
    <div className="timer-view">
      <aside className="list-side fades">
        <SolveList app={app} />
      </aside>
      <section className="centre" aria-label="Timer">
        <div className="fades">
          <Scramble app={app} />
        </div>
        <TimerFace app={app} />
        <div className="fades under">
          <QuickAverages app={app} />
          <SolveBar app={app} />
        </div>
      </section>
      <aside className="panel-side">
        {cube && (
          <section className="card cube-panel">
            <VirtualCube app={app} />
          </section>
        )}
        <div className="fades panels">
          <StatsPanel app={app} />
          {settings.showImage && kind !== 'multi' && !cube && (
            <section className="card image-panel">
              <ScrambleImage event={event} scramble={scramble} />
            </section>
          )}
          {kind !== 'multi' && solves.length >= 5 && (
            <section className="card trend-panel">
              <Trend
                solves={solves.slice(-recent)}
                summary={{
                  ...summary,
                  scores: summary.scores.slice(-recent),
                  averages: summary.averages.map((line) => ({ ...line, series: line.series.slice(-recent) })),
                }}
                sizes={[5, 12]}
                kind={kind}
                height={150}
                onPick={(solve) => app.open({ type: 'solve', id: solve.id })}
              />
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}
