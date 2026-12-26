import { memo, useEffect, useState, type ReactNode } from 'react';
import type { App, View } from '../app';
import { COACH_EVENTS } from '../coach/sets';
import { APP_NAME } from '../config';
import { eventInfo, shortName } from '../core/events';
import { inspectionSetting } from '../core/modes';
import { recall, remember } from '../core/settings';
import { IconButton, Segments } from './Controls';
import { Dialogs } from './Dialogs';
import { EventIcon, Icon, type IconName } from './Icon';
import { AddressDialog, ModePicker } from './Mode';
import { canPopOut, openPopOut, PopOut } from './PopOut';
import { CoachView } from './Coach';
import { ConnectCube } from './ConnectCube';
import { Scramble, ScrambleImage } from './Scramble';
import { SettingsView } from './SettingsView';
import { Metrics, Notice, SolveBar } from './SolveBar';
import { SolveList } from './SolveList';
import { Averages, StatsView } from './Stats';
import { applyTheme, onSystemTheme } from './theme';
import { TimerFace } from './TimerFace';
import { Distribution, Trend } from './charts';
import { useAppState, useCubePresence, useMode, useSession, useTimer } from './useApp';
import { CubePanel } from './CubePanel';
import { LatestSteps, SlowCases } from './Steps';

const VIEWS: [View, IconName, string][] = [
  ['timer', 'timer', 'Timer'],
  ['coach', 'coach', 'Coach'],
  ['solves', 'list', 'Solves'],
  ['stats', 'stats', 'Stats'],
  ['settings', 'settings', 'Settings'],
];

export function Page({ app }: { app: App }) {
  const { view, problem, settings } = useAppState(app);
  const { phase, inspectionAt } = useTimer(app);
  // A device can start inspection while another page is open, whose menu is still needed.
  const isInspecting = inspectionAt !== null && view === 'timer';
  const isFocused = settings.focus && (phase === 'running' || isInspecting);
  useEffect(() => app.keys.attach(window), [app]);
  useEffect(() => {
    applyTheme(settings.theme, document);
    return onSystemTheme(() => applyTheme(settings.theme, document));
  }, [settings.theme]);

  return (
    <div className="app" data-solving={isFocused}>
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
        {view === 'coach' && <CoachView app={app} />}
        {view === 'solves' && <SolveList app={app} />}
        {view === 'stats' && <StatsView app={app} />}
        {view === 'settings' && <SettingsView app={app} />}
      </main>
      {isFocused && isInspecting && (
        <button className="quiet with-icon cancel" onClick={() => app.engine.cancel()}>
          <Icon name="close" /> Cancel inspection
        </button>
      )}
      <Notice app={app} />
      <Dialogs app={app} />
      <AddressDialog app={app} />
      <PopOut app={app} />
    </div>
  );
}

const Nav = memo(({ app }: { app: App }) => {
  const { view } = useAppState(app);
  return (
    <nav aria-label={APP_NAME}>
      <img className="mark" src="/icon.svg" alt="" width={30} height={30} />
      {VIEWS.map(([id, icon, label]) => (
        <button key={id} data-view={id} aria-current={view === id ? 'page' : undefined} onClick={() => app.go(id)}>
          <Icon name={icon} />
          {label}
        </button>
      ))}
    </nav>
  );
});

const TopBar = memo(({ app }: { app: App }) => {
  const { event, popOut, settings, view } = useAppState(app);
  const { kind, inspection } = eventInfo(event);
  const { mode } = useMode(app);
  const setting = inspectionSetting(mode);
  const onTimer = view === 'timer';
  return (
    <header className="top-bar">
      {view === 'coach' ? (
        <div className="coach-events" role="group" aria-label="Event">
          {COACH_EVENTS.map((id) => (
            <button key={id} aria-pressed={id === event} title={eventInfo(id).name} onClick={() => app.setEvent(id)}>
              <EventIcon event={id} /> <span>{shortName(id).replace('3x3 ', '')}</span>
            </button>
          ))}
        </div>
      ) : (
        <>
          <button className="picker" onClick={() => app.open({ type: 'event' })} aria-label={`Event: ${eventInfo(event).name}`}>
            <EventIcon event={event} />
            <b>{shortName(event)}</b>
            <Icon name="down" />
          </button>
          <button className="picker session" onClick={() => app.open({ type: 'session' })} aria-label={`Session: ${app.currentSession.name}`}>
            <span>{app.currentSession.name}</span>
            <Icon name="down" />
          </button>
        </>
      )}
      <span className="spacer" />
      {onTimer && inspection && mode !== 'typing' && (
        <IconButton
          icon="eye"
          label="Inspection"
          text
          className="toggle"
          pressed={settings[setting]}
          onClick={() => app.change({ [setting]: !settings[setting] })}
        />
      )}
      {onTimer && inspection && mode !== 'typing' && settings[setting] && (
        <IconButton
          icon={settings.calls === 'off' ? 'silent' : 'sound'}
          label={settings.calls === 'off' ? 'Turn on the inspection sound' : 'Turn off the inspection sound'}
          onClick={() => app.toggleCalls()}
        />
      )}
      {onTimer && kind !== 'moves' && <ModePicker app={app} />}
      {canPopOut() && (view !== 'coach' || popOut) && (
        <IconButton
          icon="popout"
          label={popOut ? 'Close pop-out' : 'Pop out'}
          text
          className="pop"
          onClick={() => (popOut ? popOut.close() : void openPopOut(app))}
        />
      )}
    </header>
  );
});

const TimerView = memo(({ app }: { app: App }) => {
  const { event, scramble, settings } = useAppState(app);
  const { summary } = useSession(app);
  const cube = useCubePresence(app);
  const { kind } = eventInfo(event);
  return (
    <div className="timer-view">
      <aside className="list-side fades">
        <SolveList app={app} />
      </aside>
      <section className="centre" aria-label="Timer">
        <div className="fades">
          <Scramble app={app} />
        </div>
        <div className="hero" data-with-cube={cube !== null}>
          {cube === 'here' && <CubePanel app={app} />}
          {cube === 'missing' && <ConnectCube app={app} />}
          <TimerFace app={app} />
        </div>
        <div className="fades under">
          <SolveBar app={app} />
        </div>
        <div className="fades dock">
          <Metrics app={app} />
          {kind !== 'multi' && <Dock app={app} withCube={cube === 'here'} />}
        </div>
      </section>
      <aside className="panel-side">
        <div className="fades panels">
          {settings.showImage && kind !== 'multi' && cube !== 'here' && (
            <section className="panel image-panel">
              <ScrambleImage event={event} scramble={scramble} />
            </section>
          )}
          <section className="panel">
            <Averages app={app} solves={app.session.solves} summary={summary} kind={kind} />
          </section>
          {kind !== 'multi' && summary.finished >= 5 && (
            <section className="panel spread-panel">
              <header className="panel-head">
                <h2>Spread of times</h2>
              </header>
              <Distribution scores={summary.scores} kind={kind} />
            </section>
          )}
          <SlowCases app={app} />
        </div>
      </aside>
    </div>
  );
});

const SPANS = [[50, '50'], [100, '100'], [500, '500'], [0, 'All']] as const;

const TABS = [['steps', 'Steps'], ['progress', 'Progress']] as const;

/** Under the time: the last solve taken apart, or the session as a graph. */
function Dock({ app, withCube }: { app: App; withCube: boolean }) {
  const { solves } = useSession(app);
  const [tab, setTab] = useState<'steps' | 'progress'>(() => (recall('dock') === 'progress' ? 'progress' : 'steps'));
  if (!withCube && solves.at(-1)?.turns === undefined) return <Progress app={app} />;
  const tabs = (
    <Segments
      label="Shown here"
      options={TABS}
      value={tab}
      onChange={(next) => {
        setTab(next);
        remember('dock', next);
      }}
    />
  );
  return tab === 'steps' ? <LatestSteps app={app} controls={tabs} /> : <Progress app={app} tabs={tabs} />;
}

/** The latest solves as a graph. */
function Progress({ app, tabs }: { app: App; tabs?: ReactNode }) {
  const { event } = useAppState(app);
  const { solves, summary } = useSession(app);
  const [span, setSpan] = useState<number>(() => {
    const saved = recall('progress-span');
    return SPANS.some(([size]) => size === saved) ? (saved as number) : 100;
  });
  if (summary.finished < 5) {
    return (
      <div className="progress waiting">
        {tabs}
        <p className="muted">{solves.length === 0 ? 'Your progress is drawn here after five solves.' : `${5 - summary.finished} more to start your graph.`}</p>
      </div>
    );
  }
  const from = span === 0 ? 0 : Math.max(0, solves.length - span);
  return (
    <div className="progress">
      <Trend
        title="Progress"
        solves={solves.slice(from)}
        summary={{
          ...summary,
          scores: summary.scores.slice(from),
          averages: summary.averages.map((line) => ({ ...line, series: line.series.slice(from) })),
        }}
        sizes={eventInfo(event).average === 3 ? [3, 12] : [5, 12]}
        kind={eventInfo(event).kind}
        before={from}
        onPick={(solve) => app.open({ type: 'solve', id: solve.id })}
        controls={
          <>
            <Segments
              label="Solves shown"
              options={SPANS}
              value={span}
              onChange={(size) => {
                setSpan(size);
                remember('progress-span', size);
              }}
            />
            {tabs}
          </>
        }
      />
    </div>
  );
}
