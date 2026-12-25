import { useMemo, useState } from 'react';
import type { App } from '../app';
import { count } from '../core/count';
import { eventInfo, type Kind } from '../core/events';
import { formatScore, formatShort, scoreOf } from '../core/score';
import { averageName, bestHistory, dayOf, nextAverageOf5, solvesPerDay, summarize, type Summary } from '../core/stats';
import type { Solve } from '../core/types';
import { Segments } from './Controls';
import { Calendar, Distribution, formatDate, Trend } from './charts';
import { useAppState, useSession } from './useApp';

/** Current and best, for the single and each average the session is long enough for. */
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
          <td />
          <th scope="col">Now</th>
          <th scope="col">Best</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Single</th>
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
        {lines.map(({ size, current, best, bestEnd }) => (
          <tr key={size}>
            <th scope="row">{averageName(size)}</th>
            <td>{cell(current, size, solves.length - 1)}</td>
            <td>{cell(best, size, bestEnd)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function StatsPanel({ app }: { app: App }) {
  const { solves, summary } = useSession(app);
  const { event } = useAppState(app);
  const { kind, average } = eventInfo(event);
  const next = kind === 'time' && average === 5 ? nextAverageOf5(summary.scores, summary.averages[1].best) : null;
  return (
    <section className="card">
      <Averages app={app} solves={solves} summary={summary} kind={kind} />
      <p className="facts muted">
        {count(solves.length, 'solve')}
        {kind !== 'multi' && summary.mean !== null && `, mean ${formatScore(summary.mean, kind, true)}`}
      </p>
      {next && (
        <p className="facts muted">
          Next ao5: {formatScore(next.best, kind, true)} to {formatScore(next.worst, kind, true)}
          {typeof next.toBeat === 'number' && <>. {formatScore(next.toBeat, kind)} or faster is a new best.</>}
          {next.toBeat === 'any' && '. Any finish is a new best.'}
        </p>
      )}
    </section>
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

  const tiles: [string, string][] = [
    ['Best', formatScore(summary.best, kind)],
    ...(kind === 'multi'
      ? []
      : ([
          ['Mean', formatScore(summary.mean, kind, true)],
          ['Standard deviation', summary.spread === null ? '–' : (summary.spread / 1000).toFixed(2)],
        ] as [string, string][])),
    ['Solves', solves.length.toLocaleString()],
    ['Finished', solves.length === 0 ? '–' : `${Math.round((summary.finished / solves.length) * 100)}%`],
    ...(kind === 'moves' ? [] : ([['Time solving', formatLength(solves.reduce((sum, s) => sum + s.ms, 0))]] as [string, string][])),
  ];

  return (
    <div className="page stats">
      <h1>{name}</h1>
      <div className="filters">
        <Segments label="Time range" options={RANGES} value={days} onChange={setDays} />
        <Segments
          label="Which solves"
          options={[['session', app.currentSession.name], ['event', 'All sessions']] as const}
          value={scope}
          onChange={setScope}
        />
      </div>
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
            {tiles.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          <div className="stats-grid">
            {kind !== 'multi' && (
              <section className="card wide">
                <h2>Progress</h2>
                <Trend
                  solves={solves}
                  summary={summary}
                  kind={kind}
                  height={300}
                  onPick={(solve) => app.open({ type: 'solve', id: solve.id })}
                />
              </section>
            )}
            <section className="card">
              <h2>Averages</h2>
              <Averages app={app} solves={solves} summary={summary} kind={kind} />
            </section>
            {kind !== 'multi' && (
              <section className="card">
                <h2>Spread of times</h2>
                <Distribution scores={summary.scores} kind={kind} />
              </section>
            )}
            <section className="card">
              <h2>Best singles over time</h2>
              <Bests app={app} bests={bests} kind={kind} />
            </section>
            <section className="card">
              <h2>Practice days</h2>
              <Calendar days={solvesPerDay(inScope)} />
            </section>
          </div>
        </>
      )}
    </div>
  );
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
