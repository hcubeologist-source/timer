import { useMemo, useState, type ReactNode } from 'react';
import type { App } from '../app';
import { count } from '../core/count';
import { formatChange } from '../core/score';
import { handsOf, METHODS, PARTS, splitsOf, wholeOf, wordsForLeft, type Hands, type Step } from '../core/steps';
import { asSplits, averageCases, averageSteps, partsOf, splitAll, type CaseAverage, type SplitSolve } from '../core/stepStats';
import { formatMs } from '../core/time';
import type { Solve } from '../core/types';
import { Segments } from './Controls';
import { Sparkline } from './charts';
import { chosenMethod } from './Replay';
import { StepBar } from './StepBar';
import { useAppState, useSession } from './useApp';

/** Enough to compare with, and quick to work out even in a session with thousands of solves. */
const LATEST = 1000;

export function useSplits(app: App, solves: readonly Solve[]) {
  const { settings } = useAppState(app);
  return useMemo(() => splitAll(solves.slice(-LATEST), chosenMethod(settings.method)), [solves, settings.method]);
}

const average = (split: readonly SplitSolve[]) => split.reduce((sum, { splits }) => sum + wholeOf(splits), 0) / split.length;
/** The short name of a case, such as "OLL 27" for "OLL 27, Sune". */
const shortCase = (detail: string) => detail.split(',')[0];

const Legend = () => (
  <span className="legend">
    <span>
      <i className="key looking" /> Looking
    </span>
    <span>
      <i className="key turning" /> Turning
    </span>
  </span>
);

interface Column {
  id: string;
  name: string;
  ms: number;
  detail?: string;
  left?: Step['left'];
  turns?: number;
  /** Missing for the time without the cube in the hands. */
  part?: number;
}

/** The parts of a solve, with picking the cube up and putting it down around them. */
const withHands = (parts: readonly Column[], hands: Hands | null): Column[] =>
  hands ? [{ id: 'pickup', name: 'Pickup', ms: hands.pickup }, ...parts, { id: 'drop', name: 'Drop', ms: hands.drop }] : [...parts];

/** The latest solve step by step, above what the steps usually take. */
export function LatestSteps({ app, controls }: { app: App; controls: ReactNode }) {
  const { solves } = useSession(app);
  const all = useSplits(app, solves);
  const { settings } = useAppState(app);
  const latest = solves.at(-1);
  const splits = latest ? splitsOf(latest, chosenMethod(settings.method)) : null;
  const hands = latest ? handsOf(latest) : null;
  // Solves timed by a timer hold a little more, so they are only compared with each other.
  const before = (all?.solves ?? []).filter(({ solve, splits: { hands: other } }) => solve !== latest && (other === null) === (hands === null)).slice(-12);
  const usual = splits && all?.method === splits.method && before.length > 0 ? averageSteps(before) : null;
  const scale = Math.max(splits ? wholeOf(splits) : 0, usual ? average(before) : 0);
  const columns = (parts: { ms: number }[]) => {
    const total = parts.reduce((sum, { ms }) => sum + ms, 0);
    return `${parts.map(({ ms }) => `minmax(max-content, ${Math.max(1, Math.round(ms))}fr)`).join(' ')} minmax(0, ${Math.max(0, Math.round(scale - total))}fr)`;
  };
  const lastParts = splits ? withHands(partsOf(splits), hands) : [];
  const usualParts = usual ? withHands(usual.parts, usual.hands) : [];

  return (
    <section className="latest-steps" aria-label="Steps of the last solve">
      <header className="panel-head">
        <h2>Steps</h2>
        {splits && <span className="muted">{METHODS[splits.method]}</span>}
        {splits ? <Legend /> : <span className="spacer" />}
        {controls}
      </header>
      {!splits || !latest ? (
        <p className="muted waiting">
          {latest?.end
            ? 'No step was finished before this solve ended.'
            : latest?.turns
              ? 'This solve does not follow a method that can be recognised.'
              : 'Solve with your smart cube and each step appears here.'}
          {hands && ` Pickup ${formatMs(hands.pickup)}, drop ${formatMs(hands.drop)}.`}
        </p>
      ) : (
        <div className="compared" data-hands={hands !== null}>
          <span className="who">
            {latest.penalty === 'dnf' ? 'Last, DNF' : latest.penalty > 0 ? `Last, +${latest.penalty / 1000}` : 'Last'}
            <b>{formatMs(wholeOf(splits))}</b>
          </span>
          <button className="bars" onClick={() => app.open({ type: 'solve', id: latest.id })} aria-label="Play the last solve back">
            <span className="part-names" style={{ gridTemplateColumns: columns(lastParts) }}>
              {lastParts.map((part) => {
                const other = usualParts.find(({ id }) => id === part.id);
                const change = other && part.left !== 'more' ? part.ms - other.ms : 0;
                const left = wordsForLeft({ left: part.left, turns: part.turns ?? 0 }, latest.penalty);
                return (
                  <span key={part.id}>
                    <small>{part.detail && part.detail !== 'Skipped' ? shortCase(part.detail) : part.name}</small>
                    <b>{part.detail === 'Skipped' ? 'Skipped' : formatMs(part.ms)}</b>
                    {left && <small className="left" title={left}>{left.split(', ')[1] ?? left}</small>}
                    {!left && usual && part.part !== undefined && part.detail !== 'Skipped' && Math.abs(change) >= 10 && (
                      <small data-tone={change < 0 ? 'good' : 'bad'}>{formatChange(change, 'time')}</small>
                    )}
                  </span>
                );
              })}
            </span>
            <StepBar splits={splits} scale={scale} />
          </button>
          {usual && all && (
            <>
              <span className="who">
                {before.length === 1 ? 'Before' : `Average of ${before.length}`}<b>{formatMs(wholeOf(usual))}</b>
              </span>
              <span className="bars">
                <StepBar splits={asSplits(all.method, usual)} scale={scale} />
                <span className="part-names" style={{ gridTemplateColumns: columns(usualParts) }}>
                  {usualParts.map((part) => <span key={part.id}>{formatMs(part.ms)}</span>)}
                </span>
              </span>
            </>
          )}
        </div>
      )}
    </section>
  );
}

const Cases = ({ cases }: { cases: CaseAverage[] }) => (
  <table className="averages cases">
    <thead>
      <tr>
        <th scope="col">Case</th>
        <th scope="col">Seen</th>
        <th scope="col">Looking</th>
        <th scope="col">Time</th>
      </tr>
    </thead>
    <tbody>
      {cases.map(({ name, part, count: seen, ms, pause }) => (
        <tr key={name} data-part={part}>
          <th scope="row">{name}</th>
          <td className="muted">{seen}</td>
          <td className="muted">{formatMs(pause)}</td>
          <td>{formatMs(ms)}</td>
        </tr>
      ))}
    </tbody>
  </table>
);

/** The last layer cases that cost the most time, next to the timer. */
export function SlowCases({ app }: { app: App }) {
  const { solves } = useSession(app);
  const all = useSplits(app, solves);
  const cases = useMemo(() => averageCases(all?.solves.slice(-100) ?? []), [all]);
  if (!all || all.solves.length < 12 || cases.length < 4) return null;
  return (
    <section className="panel cases-panel">
      <header className="panel-head">
        <h2>Slowest cases</h2>
      </header>
      <Cases cases={cases.slice(0, 4)} />
    </section>
  );
}

const SPANS = [[12, '12'], [50, '50'], [100, '100'], [LATEST, 'All']] as const;

/** Where the time goes over many solves. */
export function StepStats({ app, solves }: { app: App; solves: Solve[] }) {
  const all = useSplits(app, solves);
  const [span, setSpan] = useState<number>(50);
  const recorded = useMemo(() => all?.solves.slice(-span) ?? [], [all, span]);
  const usual = useMemo(() => (recorded.length > 0 ? averageSteps(recorded) : null), [recorded]);
  const cases = useMemo(() => averageCases(recorded), [recorded]);
  if (!all || !usual) return null;
  const parts = PARTS[all.method];
  const whole = wholeOf(usual);
  const timed = recorded.flatMap(({ splits: { hands } }) => hands ?? []);
  const share = (ms: number) => `${Math.round((ms / whole) * 100)}%`;
  /** Picking the cube up and putting it down, for solves with a timer. */
  const handsRow = (key: keyof Hands, name: string) =>
    usual.hands && (
      <tr key={key} className="hands">
        <th scope="row">{name}</th>
        <td className="run">
          <Sparkline series={timed.map((hands) => hands[key])} />
        </td>
        <td>{formatMs(usual.hands[key])}</td>
        <td>{share(usual.hands[key])}</td>
        <td>–</td>
        <td>–</td>
        <td>–</td>
        <td>–</td>
        <td>{formatMs(Math.min(...timed.map((hands) => hands[key])))}</td>
      </tr>
    );
  return (
    <>
      <section className="panel wide steps-panel">
        <header className="panel-head">
          <h2>Where your time goes</h2>
          <span className="muted">{METHODS[all.method]}, average of {count(recorded.length, 'recorded solve')}</span>
          <Legend />
          <Segments label="Solves counted" options={SPANS} value={span as (typeof SPANS)[number][0]} onChange={setSpan} />
        </header>
        <StepBar splits={asSplits(all.method, usual)} />
        <table className="step-averages">
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col" className="run"><span className="hidden">Recent run</span></th>
              <th scope="col">Average</th>
              <th scope="col">Share</th>
              <th scope="col">Looking</th>
              <th scope="col">Turning</th>
              <th scope="col">Turns</th>
              <th scope="col">Turns a second</th>
              <th scope="col">Best</th>
            </tr>
          </thead>
          <tbody>
            {handsRow('pickup', 'Pickup')}
            {parts.flatMap((part, i) => {
              const own = usual.steps.filter((step) => step.part === i);
              const rows = own.length > 1 ? [{ ...usual.parts[i], sub: false }, ...own.map((step) => ({ ...step, sub: true }))] : [{ ...own[0], sub: false }];
              return rows.map((row) => (
                <tr key={`${part.id} ${row.id}`} data-part={i} data-sub={row.sub}>
                  <th scope="row">{row.name}</th>
                  <td className="run">
                    <Sparkline
                      series={recorded.map(({ splits }) => {
                        const from = row.sub || own.length === 1 ? splits.steps.filter(({ id }) => id === row.id) : splits.steps.filter((step) => step.part === i);
                        return from.reduce((sum, step) => sum + step.to - step.from, 0);
                      })}
                    />
                  </td>
                  <td>{formatMs(row.ms)}</td>
                  <td>{share(row.ms)}</td>
                  <td>{row.pause < 5 ? '–' : formatMs(row.pause)}</td>
                  <td>{formatMs(row.ms - row.pause)}</td>
                  <td>{row.turns.toFixed(1)}</td>
                  <td>{row.ms > row.pause ? (row.turns / ((row.ms - row.pause) / 1000)).toFixed(1) : '–'}</td>
                  <td>{row.best === null ? '–' : formatMs(row.best)}</td>
                </tr>
              ));
            })}
            {handsRow('drop', 'Drop')}
            <tr className="whole">
              <th scope="row">Whole solve</th>
              <td className="run">
                <Sparkline series={recorded.map(({ splits }) => wholeOf(splits))} />
              </td>
              <td>{formatMs(whole)}</td>
              <td>100%</td>
              <td>{formatMs(usual.pause)}</td>
              <td>{formatMs(usual.ms - usual.pause)}</td>
              <td>{usual.turns.toFixed(1)}</td>
              <td>{(usual.turns / ((usual.ms - usual.pause) / 1000)).toFixed(1)}</td>
              <td>{formatMs(Math.min(...recorded.map(({ splits }) => wholeOf(splits))))}</td>
            </tr>
          </tbody>
        </table>
      </section>
      <section className="panel side">
        <header className="panel-head">
          <h2>Slowest cases</h2>
        </header>
        {cases.length === 0 ? <p className="muted">OLL and PLL cases are listed here for CFOP and ZZ solves.</p> : <Cases cases={cases.slice(0, 10)} />}
      </section>
    </>
  );
}
