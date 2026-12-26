import { useState } from 'react';
import type { App } from '../app';
import { count } from '../core/count';
import { eventInfo } from '../core/events';
import { formatScore, formatShort } from '../core/score';
import { averageName } from '../core/stats';
import { splitsOf } from '../core/steps';
import { chosenMethod } from './Replay';
import { StepBar } from './StepBar';
import { useAppState, useSession } from './useApp';

const PAGE = 100;

/** Every solve in the session, newest first, with the averages as they stood after each one. */
export function SolveList({ app }: { app: App }) {
  const { solves, summary } = useSession(app);
  const { sessionId, event, settings } = useAppState(app);
  const [shown, setShown] = useState({ sessionId, rows: PAGE });
  const rows = shown.sessionId === sessionId ? shown.rows : PAGE;
  const { kind, average } = eventInfo(event);
  const columns = kind === 'multi' ? [] : summary.averages.filter(({ size }) => (average === 3 ? [3, 5] : [5, 12]).includes(size));

  if (solves.length === 0) {
    return (
      <div className="empty">
        <p>No solves yet.</p>
        <p className="muted">Your times appear here. You can also bring them over from csTimer in Settings.</p>
      </div>
    );
  }
  return (
    <section className="solve-card">
      <div
        className="solve-list"
        tabIndex={0}
        role="region"
        aria-label="Solves"
        onScroll={({ currentTarget: box }) => {
          const nearEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 600;
          if (nearEnd && rows < solves.length) setShown({ sessionId, rows: rows + PAGE });
        }}
      >
        <table>
          <colgroup>
            <col className="number" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <abbr title="Number">#</abbr>
              </th>
              <th scope="col">Time</th>
              {columns.map(({ size }) => (
                <th scope="col" key={size}>
                  {averageName(size)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {solves
              .slice(-rows)
              .map((solve, i, visible) => {
                const index = solves.length - visible.length + i;
                const splits = splitsOf(solve, chosenMethod(settings.method));
                return (
                  <tr key={solve.id}>
                    <td>{index + 1}</td>
                    <td data-best={index === summary.bestIndex}>
                      <button
                        onClick={() => app.open({ type: 'solve', id: solve.id })}
                        title={solve.comment ?? (index === summary.bestIndex ? 'Best single' : undefined)}
                      >
                        {formatShort(solve)}
                        {solve.comment && <sup aria-label="has a note">•</sup>}
                        {splits && <StepBar splits={splits} />}
                      </button>
                    </td>
                    {columns.map(({ size, series, bestEnd }) => (
                      <td key={size} data-best={index === bestEnd}>
                        {series[index] === null ? (
                          ''
                        ) : (
                          <button onClick={() => app.open({ type: 'average', size, end: index })}>
                            {formatScore(series[index], kind, true)}
                          </button>
                        )}
                      </td>
                    ))}
                  </tr>
                );
              })
              .reverse()}
          </tbody>
        </table>
      </div>
      <footer>
        <span className="muted">{count(solves.length, 'solve')}</span>
        <button className="danger" onClick={() => app.open({ type: 'clear', session: app.currentSession, keep: true })}>
          Clear session
        </button>
      </footer>
    </section>
  );
}
