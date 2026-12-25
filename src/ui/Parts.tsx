import type { App } from '../app';
import { averageOf, bestAverage, formatAverage, formatMs, formatSolve, resultMs } from '../core/time';
import type { Penalty } from '../core/types';
import { useAppState, useEventSolves } from './useApp';

export function Scramble({ app }: { app: App }) {
  const { scramble, scrambleFailed } = useAppState(app);
  if (scrambleFailed) {
    return (
      <p className="scramble">
        No scramble could be made.{' '}
        <button className="link" onClick={() => void app.nextScramble()}>
          Try again
        </button>
      </p>
    );
  }
  // Moves are kept whole when the line wraps.
  return (
    <p className="scramble" aria-busy={scramble === null}>
      {scramble === null
        ? 'Making a scramble…'
        : scramble.split(' ').map((move, i) => (
            <span key={i}>
              <span className="move">{move}</span>{' '}
            </span>
          ))}
    </p>
  );
}

export function LastSolve({ app }: { app: App }) {
  const { notice } = useAppState(app);
  const latest = useEventSolves(app).at(0);
  if (notice) {
    return (
      <div className="last" role="status">
        <span>{notice.text}</span>
        {notice.undo && <button onClick={() => void app.undo()}>Undo</button>}
        <button onClick={() => app.dismissNotice()}>OK</button>
      </div>
    );
  }
  if (!latest) return <div className="last muted">Your last solve appears here.</div>;
  const penalties: [Penalty, string][] = [
    [0, 'OK'],
    [2000, '+2'],
    ['dnf', 'DNF'],
  ];
  return (
    <div className="last">
      <span className="segments" role="group" aria-label={`Penalty for ${formatSolve(latest)}`}>
        {penalties.map(([penalty, label]) => (
          <button
            key={label}
            aria-pressed={latest.penalty === penalty}
            onClick={() => app.setPenalty(latest, penalty)}
          >
            {label}
          </button>
        ))}
      </span>
      <button onClick={() => void app.remove(latest)}>Delete</button>
    </div>
  );
}

/** Current and best figures. `compact` keeps only what fits in the pop-out. */
export function Averages({ app, compact = false }: { app: App; compact?: boolean }) {
  const solves = useEventSolves(app);
  const best = solves.reduce((low, solve) => Math.min(low, resultMs(solve) ?? Infinity), Infinity);
  if (compact) {
    return (
      <p className="compact-averages">
        {[5, 12].map((size) => (
          <span key={size}>
            ao{size} <b>{formatAverage(averageOf(solves, size))}</b>
          </span>
        ))}
      </p>
    );
  }
  return (
    <table className="averages">
      <thead>
        <tr>
          <td />
          <th scope="col">Single</th>
          {[5, 12, 100].map((size) => (
            <th scope="col" key={size}>
              ao{size}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr>
          <th scope="row">Now</th>
          <td>{solves[0] ? formatSolve(solves[0]).replace(/ \(.+/, '') : '–'}</td>
          {[5, 12, 100].map((size) => (
            <td key={size}>{formatAverage(averageOf(solves, size))}</td>
          ))}
        </tr>
        <tr>
          <th scope="row">Best</th>
          <td>{best === Infinity ? '–' : formatMs(best)}</td>
          {[5, 12, 100].map((size) => (
            <td key={size}>{formatAverage(bestAverage(solves, size))}</td>
          ))}
        </tr>
      </tbody>
    </table>
  );
}
