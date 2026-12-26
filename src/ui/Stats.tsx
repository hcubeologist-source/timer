import { useMemo, useState } from 'react';
import type { App } from '../app';
import { count } from '../core/count';
import { eventInfo, type Kind } from '../core/events';
import { formatChange, formatScore, formatShort, scoreOf } from '../core/score';
import { averageName, bestHistory, dayOf, recentChange, solvesPerDay, summarize, type Summary } from '../core/stats';
import type { Solve } from '../core/types';
import { Segments } from './Controls';
import { Calendar, Distribution, formatDate, Sparkline, Trend } from './charts';
import { StepStats } from './Steps';
import { useAppState } from './useApp';

/** Current and best, for the single and each average the session is long enough for, with the recent run between. */
export function Averages({ app, solves, summary, kind }: { app: App; solves: Solve[]; summary: Summary; kind: Kind }) {
  const { sessionId } = useAppState(app);
  // The average window looks its solves up in the open session, so it only works for that one.
  const canOpen = app.session.solves.length === solves.length && solves.every((s) => s.session === sessionId);
  const lines = kind === 'multi' ? [] : summary.averages.filter(({ size }) => size <= 12 || solves.length >= size);
  const cell = (score: number | null, size: number, end: number) => {
    const text = formatScore(score, kind, true);
    return score === null || !canOpen ? (
      text
    ) : (
      <button onClick={() => app.open({ type: 'average', size, end })}>{text}</button>
    );
  };
  return (
    <table className="averages">
      <thead>
        <tr>
          <th scope="col">
            <span className="hidden">Average</span>
          </th>
          <th scope="col">
            <span className="hidden">Recent run</span>
          </th>
          <th scope="col">Now</th>
          <th scope="col">Best</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Single</th>
          <td className="run">{kind !== 'multi' && <Sparkline series={summary.scores} />}</td>
          <td>{solves.length > 0 ? formatShort(solves.at(-1)!) : '–'}</td>
          <td>
            {summary.bestIndex < 0 ? (
              '–'
            ) : (
              <button onClick={() => app.open({ type: 'solve', id: solves[summary.bestIndex].id })}>
                {formatScore(summary.best, kind)}
              </button>
            )}
          </td>
        </tr>
        {lines.map(({ size, current, best, bestEnd, series }) => (
          <tr key={size}>
            <th scope="row">{averageName(size)}</th>
            <td className="run">
              <Sparkline series={series} />
            </td>
            <td data-best={current !== null && current === best && solves.length > size}>{cell(current, size, solves.length - 1)}</td>
            <td>{cell(best, size, bestEnd)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const RANGES = [
  [0, 'All time'],
  [365, 'Year'],
  [30, '30 days'],
  [7, '7 days'],
  [1, 'Today'],
] as const;

function formatLength(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

export function StatsView({ app }: { app: App }) {
  const { event, solves: everything, sessionId } = useAppState(app);
  const [days, setDays] = useState<number>(0);
  const [scope, setScope] = useState<'session' | 'event'>('session');
  const { kind, name } = eventInfo(event);

  const inScope = useMemo(
    () => everything.filter((s) => (scope === 'session' ? s.session === sessionId : s.event === event)).reverse(),
    [everything, scope, sessionId, event],
  );
  const solves = useMemo(() => {
    if (days === 0) return inScope;
    const now = new Date();
    const from = dayOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1).getTime());
    return inScope.filter((solve) => solve.at >= from);
  }, [inScope, days]);
  const summary = useMemo(() => summarize(solves), [solves]);
  const bests = useMemo(() => bestHistory(solves, summary.scores).reverse(), [solves, summary]);

  const practised = solvesPerDay(solves).size;
  const solving = solves.reduce((sum, s) => sum + s.ms, 0);
  const change = recentChange(summary.scores, 50) ?? recentChange(summary.scores, 12);
  const window = solves.length >= 100 ? 50 : 12;
  const missed = solves.length - summary.finished;
  const tiles: Tile[] = [
    {
      label: 'Best single',
      value: formatScore(summary.best, kind),
      note: summary.bestIndex < 0 ? undefined : formatDate(solves[summary.bestIndex].at),
    },
    ...(kind === 'multi'
      ? []
      : [
          {
            label: 'Mean',
            value: formatScore(summary.mean, kind, true),
            note: summary.spread === null ? undefined : `±${formatScore(summary.spread, kind, true)} standard deviation`,
          },
          {
            label: `Last ${window} solves`,
            value: change ? formatScore(change.now, kind, true) : '–',
            note: change ? `${formatChange(change.now - change.before, kind)} on the ${window} before` : `after ${2 * window} solves`,
            tone: !change || change.now === change.before ? undefined : change.now < change.before ? ('good' as const) : ('bad' as const),
          },
        ]),
    {
      label: 'Solves',
      value: solves.length.toLocaleString(),
      note: `on ${count(practised, 'day')}`,
    },
    ...(kind === 'moves'
      ? []
      : [{ label: 'Time solving', value: formatLength(solving), note: practised > 0 ? `${formatLength(solving / practised)} a day` : undefined }]),
    {
      label: 'Finished',
      value: solves.length === 0 ? '–' : `${Math.round((summary.finished / solves.length) * 100)}%`,
      note: missed === 0 ? 'no DNFs' : count(missed, 'DNF'),
    },
  ];

  return (
    <div className="stats">
      <header className="page-head">
        <h1>{name}</h1>
        <Segments
          label="Which solves"
          options={[['session', app.currentSession.name], ['event', 'All sessions']] as const}
          value={scope}
          onChange={setScope}
        />
        <Segments label="Time range" options={RANGES} value={days} onChange={setDays} />
      </header>
      {solves.length === 0 ? (
        <div className="empty">
          <p>{inScope.length === 0 ? 'No solves yet.' : 'No solves in this time range.'}</p>
          <p className="muted">
            {inScope.length === 0 ? 'Graphs appear here after your first solves.' : 'Choose a longer one to see more.'}
          </p>
        </div>
      ) : (
        <>
          <dl className="tiles">
            {tiles.map(({ label, value, note, tone }) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
                <dd className="note" data-tone={tone}>
                  {note}
                </dd>
              </div>
            ))}
          </dl>
          <div className="stats-grid">
            {kind !== 'multi' && (
              <section className="panel wide">
                <Trend
                  title="Progress"
                  solves={solves}
                  summary={summary}
                  kind={kind}
                  height={300}
                  onPick={(solve) => app.open({ type: 'solve', id: solve.id })}
                />
              </section>
            )}
            <section className="panel side">
              <header className="panel-head">
                <h2>Averages</h2>
              </header>
              <Averages app={app} solves={solves} summary={summary} kind={kind} />
            </section>
            <StepStats app={app} solves={solves} />
            {kind !== 'multi' && (
              <section className="panel third">
                <header className="panel-head">
                  <h2>Spread of times</h2>
                </header>
                <Distribution scores={summary.scores} kind={kind} height={210} />
              </section>
            )}
            <section className="panel third">
              <header className="panel-head">
                <h2>Best singles over time</h2>
              </header>
              <Bests app={app} bests={bests} kind={kind} />
            </section>
            <section className="panel third">
              <header className="panel-head">
                <h2>Practice days</h2>
              </header>
              <Calendar days={solvesPerDay(inScope)} />
            </section>
          </div>
        </>
      )}
    </div>
  );
}

interface Tile {
  label: string;
  value: string;
  note?: string;
  tone?: 'good' | 'bad';
}

function Bests({ app, bests, kind }: { app: App; bests: Solve[]; kind: Kind }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <table className="averages bests">
        <tbody>
          {(all ? bests : bests.slice(0, 6)).map((solve, i) => {
            const before = bests[i + 1];
            return (
              <tr key={solve.id}>
                <th scope="row">{formatDate(solve.at)}</th>
                <td>
                  <button onClick={() => app.open({ type: 'solve', id: solve.id })}>{formatShort(solve)}</button>
                </td>
                <td className="muted">
                  {before && kind !== 'multi' ? `−${formatScore(scoreOf(before) - scoreOf(solve), kind)}` : ''}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {bests.length > 6 && !all && (
        <button className="link" onClick={() => setAll(true)}>
          Show all {bests.length}
        </button>
      )}
    </>
  );
}
