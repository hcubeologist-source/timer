import { useEffect } from 'react';
import type { App } from '../app';
import { isCoachEvent } from '../coach/sets';
import { eventInfo } from '../core/events';
import { DNF, formatChange, formatScore, formatShort } from '../core/score';
import { averageName, nextAverageOf5, shareBeaten } from '../core/stats';
import { IconButton } from './Controls';
import { Icon } from './Icon';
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

interface MetricProps {
  label: string;
  value: string;
  note?: string;
  tone?: 'good' | 'bad';
  onClick?: () => void;
}

const Metric = ({ label, value, note, tone, onClick }: MetricProps) => (
  <button className="metric" disabled={!onClick} onClick={onClick}>
    <span>{label}</span>
    <b>{value}</b>
    <small data-tone={tone}>{note}</small>
  </button>
);

/** Where the session stands, and what the last solve did to it. */
export function Metrics({ app }: { app: App }) {
  const { solves, summary } = useSession(app);
  const { event } = useAppState(app);
  const { kind, average } = eventInfo(event);
  if (kind === 'multi') return null;
  const lines = summary.averages.filter(({ size }) => (average === 3 ? [3, 5] : [5, 12]).includes(size));
  const best = summary.averages.find(({ size }) => size === 5)!.best;
  const next = average === 5 && kind === 'time' ? nextAverageOf5(summary.scores, best) : null;
  const target =
    typeof next?.toBeat === 'number' ? `, ${formatScore(next.toBeat, kind)} for a best` : next?.toBeat === 'any' ? ', any time is a best' : '';
  return (
    <div className="metrics">
      {lines.map(({ size, current, series }) => {
        const before = series.at(-2);
        const comparable = typeof current === 'number' && typeof before === 'number' && current !== DNF && before !== DNF;
        const change = comparable ? current - before : 0;
        return (
          <Metric
            key={size}
            label={averageName(size)}
            value={formatScore(current, kind, true)}
            note={comparable ? formatChange(change, kind) : undefined}
            tone={change < 0 ? 'good' : change > 0 ? 'bad' : undefined}
            onClick={current === null ? undefined : () => app.open({ type: 'average', size, end: solves.length - 1 })}
          />
        );
      })}
      <Metric
        label="Mean"
        value={formatScore(summary.mean, kind, true)}
        note={summary.spread === null ? undefined : `±${formatScore(summary.spread, kind, true)}`}
        onClick={summary.mean === null ? undefined : () => app.go('stats')}
      />
      {average === 5 && kind === 'time' && (
        <Metric
          label={`Next ao5${target}`}
          value={next ? `${formatScore(next.best, kind, true)} to ${formatScore(next.worst, kind, true)}` : '–'}
        />
      )}
    </div>
  );
}

/** One line on how the solve just finished compares with the ones before it. */
export function Insight({ app }: { app: App }) {
  const { event } = useAppState(app);
  const { solves, summary } = useSession(app);
  const { kind, average } = eventInfo(event);
  const last = solves.length - 1;
  const score = summary.scores[last];
  if (kind === 'multi' || last < 1 || score === DNF) return null;
  if (summary.bestIndex === last) {
    const before = Math.min(...summary.scores.slice(0, last));
    if (before === DNF) return null;
    return <span className="good">New best single, {formatScore(before - score, kind)} better than the last one</span>;
  }
  const size = average === 3 ? 3 : 12;
  const usual = summary.averages.find((line) => line.size === size)!.series[last - 1];
  const beaten = shareBeaten(summary.scores);
  const gap = typeof usual === 'number' && usual !== DNF ? score - usual : null;
  return (
    <>
      {gap !== null && (
        <span className={gap <= 0 ? 'good' : undefined}>
          {formatChange(gap, kind).replace(/^[+−]/, '')} {gap <= 0 ? 'under' : 'over'} your {averageName(size)}
        </span>
      )}
      {beaten !== null && <span>better than {Math.round(beaten * 100)}% of this session</span>}
    </>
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
      {!compact && latest.turns !== undefined && (
        <button className="primary with-icon" onClick={() => app.open({ type: 'solve', id: latest.id, play: true })}>
          <Icon name="play" /> Replay
        </button>
      )}
      {!compact && latest.scramble && isCoachEvent(latest.event) && (
        <IconButton icon="coach" label="Go over this solve with the coach" className="ask-coach" onClick={() => app.coach(latest)} />
      )}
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
    if (!notice || notice.isUpdate) return;
    const timer = setTimeout(() => app.dismissNotice(), 12_000);
    return () => clearTimeout(timer);
  }, [app, notice]);
  if (!notice) return null;
  return (
    <div className="notice" role="status">
      <span>{notice.text}</span>
      {notice.undo && <button onClick={() => void app.undo()}>Undo</button>}
      {notice.isUpdate && <button onClick={() => location.reload()}>Reload</button>}
      <IconButton icon="close" label="Dismiss" onClick={() => app.dismissNotice()} />
    </div>
  );
}
