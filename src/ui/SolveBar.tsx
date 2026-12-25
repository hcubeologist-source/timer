import { useEffect } from 'react';
import type { App } from '../app';
import { eventInfo } from '../core/events';
import { formatScore, formatShort } from '../core/score';
import { averageName } from '../core/stats';
import { IconButton } from './Controls';
import { useAppState, useSession } from './useApp';

/** The two averages everyone watches, under the time. */
export function QuickAverages({ app }: { app: App }) {
  const { solves, summary } = useSession(app);
  const { event } = useAppState(app);
  const { kind, average } = eventInfo(event);
  if (kind === 'multi') return null;
  const lines = summary.averages.filter(({ size }) => (average === 3 ? [3, 5] : [5, 12]).includes(size));
  return (
    <div className="quick-averages">
      {lines.map(({ size, current }) => (
        <button
          key={size}
          disabled={current === null}
          onClick={() => app.open({ type: 'average', size, end: solves.length - 1 })}
        >
          {averageName(size)} <b>{formatScore(current, kind, true)}</b>
        </button>
      ))}
    </div>
  );
}

/** What can be done to the solve that was just finished. */
export function SolveBar({ app, compact = false }: { app: App; compact?: boolean }) {
  const latest = useSession(app).solves.at(-1);
  if (!latest) return <div className="solve-bar" />;
  const toggle = (penalty: 2000 | 'dnf') => app.edit(latest, { penalty: latest.penalty === penalty ? 0 : penalty });
  const isTime = eventInfo(latest.event).kind === 'time';
  const { multi } = latest;
  return (
    <div className="solve-bar" role="group" aria-label={`Last solve, ${formatShort(latest)}`}>
      {multi && (
        <label className="multi-result">
          Solved
          <input
            type="number"
            min={0}
            max={multi.attempted}
            value={multi.solved}
            onChange={(e) => {
              const solved = Math.min(multi.attempted, Math.max(0, Math.floor(Number(e.target.value))));
              app.edit(latest, { multi: { ...multi, solved } });
            }}
          />
          of {multi.attempted}
        </label>
      )}
      {isTime && (
        <button aria-pressed={latest.penalty === 2000} onClick={() => toggle(2000)}>
          +2
        </button>
      )}
      <button aria-pressed={latest.penalty === 'dnf'} onClick={() => toggle('dnf')}>
        DNF
      </button>
      {!compact && (
        <IconButton icon="note" label="Details and note" onClick={() => app.open({ type: 'solve', id: latest.id })} />
      )}
      <IconButton icon="trash" label="Delete the last solve" onClick={() => void app.remove(latest)} />
    </div>
  );
}

/** Says what just happened, with a way to undo it. */
export function Notice({ app }: { app: App }) {
  const { notice } = useAppState(app);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => app.dismissNotice(), 12_000);
    return () => clearTimeout(timer);
  }, [app, notice]);
  if (!notice) return null;
  return (
    <div className="notice" role="status">
      <span>{notice.text}</span>
      {notice.undo && <button onClick={() => void app.undo()}>Undo</button>}
      <IconButton icon="close" label="Dismiss" onClick={() => app.dismissNotice()} />
    </div>
  );
}
