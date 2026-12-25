import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { count as countOf } from '../core/count';
import type { Kind } from '../core/events';
import { DNF, formatScore } from '../core/score';
import { dayOf, histogram, type Summary } from '../core/stats';
import type { Solve } from '../core/types';
import { useWidth } from './useApp';

const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' };
export const formatDate = (at: number) => new Date(at).toLocaleDateString(undefined, DATE);

/** Axis values: whole seconds stay short, so 12.00 becomes 12. */
const axisLabel = (score: number, kind: Kind) => formatScore(score, kind).replace(/\.00$/, '');

const TICK_STEPS = [
  100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 20_000, 30_000, 60_000, 120_000, 300_000, 600_000, 1_200_000,
];

function ticks(low: number, high: number, about: number): number[] {
  const step = TICK_STEPS.find((s) => (high - low) / s <= about) ?? 3_600_000;
  const first = Math.ceil(low / step) * step;
  return Array.from({ length: Math.floor((high - first) / step) + 1 }, (_, i) => first + i * step);
}

interface TipProps {
  x: number;
  width: number;
  children: ReactNode;
}

/** Sits beside the pointer, on whichever side has room. */
const Tip = ({ x, width, children }: TipProps) => (
  <div className="tip" style={x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }}>
    {children}
  </div>
);

interface TrendProps {
  solves: readonly Solve[];
  summary: Summary;
  kind: Kind;
  height?: number;
  /** The two averages drawn as lines. */
  sizes?: [number, number];
  onPick?: (solve: Solve) => void;
}

/** Every single as a dot, with two averages as lines over them. */
export function Trend({ solves, summary, kind, height = 260, sizes = [12, 100], onPick }: TrendProps) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const { scores } = summary;
  const finished = scores.filter((score) => score !== DNF).sort((a, b) => a - b);
  const lines = sizes.map((size) => summary.averages.find((line) => line.size === size)!);

  const count = scores.length;
  // A few very slow solves would squash everything else flat, so the top stops at the slowest 3%.
  const slowest = finished[Math.ceil(finished.length * 0.97) - 1] ?? 0;
  const room = Math.max((slowest - finished[0]) * 0.08, 200);
  const low = Math.max(0, finished[0] - room);
  const high = slowest + room;
  const above = finished.filter((score) => score > high).length;

  const left = 48;
  const [top, bottom] = [8, height - 22];
  const x = (i: number) => left + (count === 1 ? 0.5 : i / (count - 1)) * (width - left - 8);
  const y = (score: number) => bottom - (Math.min(score, high) - low) / (high - low) * (bottom - top);

  const path = (series: readonly (number | null)[]) => {
    let pen = 'M';
    return series
      .map((value, i) => {
        if (value === null || value === DNF) {
          pen = 'M';
          return '';
        }
        const point = `${pen}${x(i).toFixed(1)} ${y(value).toFixed(1)}`;
        pen = 'L';
        return point;
      })
      .join('');
  };
  const dots = scores.map((s, i) => (s === DNF ? '' : `M${x(i).toFixed(1)} ${y(s).toFixed(1)}h0`)).join('');

  const nearest = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const share = (event.clientX - box.left - left) / (width - left - 8);
    setAt(Math.max(0, Math.min(count - 1, Math.round(share * (count - 1)))));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10 }[event.key];
    if (step) {
      event.preventDefault();
      setAt((now) => Math.max(0, Math.min(count - 1, (now ?? count - 1) + step)));
    } else if (event.key === 'Enter' && at !== null) onPick?.(solves[at]);
  };

  return (
    <figure className="chart">
      <div
        ref={ref}
        className="plot"
        style={{ height }}
        tabIndex={0}
        role="group"
        aria-label={`${count} results over time. Use the arrow keys to read them one by one.`}
        onPointerMove={nearest}
        onPointerLeave={() => setAt(null)}
        onClick={() => at !== null && onPick?.(solves[at])}
        onKeyDown={onKeyDown}
        onBlur={() => setAt(null)}
      >
        {width > 0 && finished.length > 0 && (
          <svg width={width} height={height} aria-hidden="true">
            {ticks(low, high, height > 180 ? 6 : 3).map((tick) => (
              <g key={tick}>
                <line className="grid" x1={left} x2={width - 8} y1={y(tick)} y2={y(tick)} />
                <text className="axis" x={left - 8} y={y(tick)} textAnchor="end" dominantBaseline="middle">
                  {axisLabel(tick, kind)}
                </text>
              </g>
            ))}
            <text className="axis" x={left} y={height - 4}>
              1
            </text>
            <text className="axis" x={width - 8} y={height - 4} textAnchor="end">
              {count.toLocaleString()}
            </text>
            <path className="dots" d={dots} style={{ strokeWidth: count > 1500 ? 2 : count > 300 ? 3 : 5 }} />
            {lines.map((line, i) => (
              <path key={line.size} className={`line series-${i + 1}`} d={path(line.series)} />
            ))}
            {at !== null && at < count && (
              <>
                <line className="crosshair" x1={x(at)} x2={x(at)} y1={top} y2={bottom} />
                {scores[at] !== DNF && <circle className="focus-dot" cx={x(at)} cy={y(scores[at])} r={5} />}
              </>
            )}
          </svg>
        )}
        {at !== null && at < count && (
          <Tip x={x(at)} width={width}>
            <b>{formatScore(scores[at], kind)}</b>
            {lines.map((line, i) => (
              <span key={line.size}>
                <i className={`key series-${i + 1}`} /> ao{line.size} {formatScore(line.series[at], kind, true)}
              </span>
            ))}
            <span className="muted">
              Solve {(at + 1).toLocaleString()}, {formatDate(solves[at].at)}
            </span>
          </Tip>
        )}
      </div>
      <figcaption>
        <span>
          <i className="key dot" /> Single
        </span>
        {lines.map((line, i) => (
          <span key={line.size}>
            <i className={`key series-${i + 1}`} /> ao{line.size}
          </span>
        ))}
        {above > 0 && (
          <span className="muted">
            {above} slower {above === 1 ? 'solve is' : 'solves are'} drawn at the top edge
          </span>
        )}
      </figcaption>
    </figure>
  );
}

export function Distribution({ scores, kind }: { scores: readonly number[]; kind: Kind }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const height = 220;
  const bins = histogram(scores, width < 420 ? 10 : 16);
  const total = bins.reduce((sum, bin) => sum + bin.count, 0);
  const most = Math.max(1, ...bins.map((bin) => bin.count));
  const [left, top, bottom] = [36, 8, height - 22];
  const slot = (width - left - 8) / bins.length;
  const bar = Math.min(24, slot - 2);
  const y = (n: number) => bottom - (n / most) * (bottom - top);
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => most / s <= 4) ?? 10_000;
  const everyNth = Math.ceil(56 / slot);
  const range = (i: number) =>
    bins[i].to === Infinity
      ? `${axisLabel(bins[i].from, kind)} or more`
      : `${axisLabel(bins[i].from, kind)} to ${axisLabel(bins[i].to, kind)}`;

  return (
    <figure className="chart">
      <div className="plot" ref={ref} style={{ height }} onPointerLeave={() => setAt(null)}>
        {width > 0 && bins.length > 0 && (
          <svg width={width} height={height}>
            {Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => i * step).map((n) => (
              <g key={n}>
                <line className="grid" x1={left} x2={width - 8} y1={y(n)} y2={y(n)} />
                <text className="axis" x={left - 8} y={y(n)} textAnchor="end" dominantBaseline="middle">
                  {n}
                </text>
              </g>
            ))}
            {bins.map(({ from, count }, i) => {
              const x = left + i * slot + (slot - bar) / 2;
              const tall = bottom - y(count);
              const r = Math.min(4, tall, bar / 2);
              return (
                <g
                  key={from}
                  tabIndex={0}
                  role="img"
                  aria-label={`${range(i)}: ${count}`}
                  onPointerEnter={() => setAt(i)}
                  onFocus={() => setAt(i)}
                  onBlur={() => setAt(null)}
                >
                  <rect className="hit" x={left + i * slot} y={top} width={slot} height={bottom - top} />
                  {count > 0 && (
                    <path
                      className="bar"
                      data-on={at === i}
                      d={`M${x} ${bottom}v${-(tall - r)}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}v${tall - r}z`}
                    />
                  )}
                  {i % everyNth === 0 && (
                    <text className="axis" x={left + i * slot} y={height - 4} textAnchor="middle">
                      {axisLabel(from, kind)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        )}
        {at !== null && bins[at] && (
          <Tip x={left + (at + 0.5) * slot} width={width}>
            <b>{range(at)}</b>
            <span>
              {bins[at].count} of {total} solves, {Math.round((bins[at].count / total) * 100)}%
            </span>
          </Tip>
        )}
      </div>
    </figure>
  );
}

/** Solves per day, one column per week, for as many weeks as fit. */
export function Calendar({ days }: { days: Map<number, number> }) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<{ day: number; count: number; x: number } | null>(null);
  const [cell, top] = [15, 18];
  const weeks = Math.min(53, Math.max(0, Math.floor((width - 34) / cell)));
  const today = new Date(dayOf(Date.now()));
  const sinceMonday = (today.getDay() + 6) % 7;
  const dayAt = (week: number, weekday: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - sinceMonday - (weeks - 1 - week) * 7 + weekday);
  const most = Math.max(1, ...days.values());
  const level = (count: number) => (count === 0 ? 0 : Math.min(4, Math.ceil((count / most) * 4)));

  return (
    <figure className="chart">
      <div className="plot" ref={ref} style={{ height: top + 7 * cell }} onPointerLeave={() => setAt(null)}>
        {weeks > 0 && (
          <svg width={width} height={top + 7 * cell} role="img" aria-label="Solves on each day">
            {['Mon', '', 'Wed', '', 'Fri', '', ''].map((name, i) => (
              <text key={i} className="axis" x={0} y={top + i * cell + 10}>
                {name}
              </text>
            ))}
            {Array.from({ length: weeks }, (_, week) => {
              const x = 34 + week * cell;
              const first = dayAt(week, 0);
              const newMonth = first.getDate() <= 7 && week < weeks - 1;
              return (
                <g key={week}>
                  {newMonth && (
                    <text className="axis" x={x} y={10}>
                      {first.toLocaleDateString(undefined, { month: 'short' })}
                    </text>
                  )}
                  {Array.from({ length: 7 }, (_, weekday) => {
                    const day = dayAt(week, weekday).getTime();
                    if (day > today.getTime()) return null;
                    const count = days.get(day) ?? 0;
                    return (
                      <rect
                        key={weekday}
                        className="day"
                        data-level={level(count)}
                        x={x}
                        y={top + weekday * cell}
                        width={cell - 2}
                        height={cell - 2}
                        rx={3}
                        onPointerEnter={() => setAt({ day, count, x })}
                      />
                    );
                  })}
                </g>
              );
            })}
          </svg>
        )}
        {at && (
          <Tip x={at.x} width={width}>
            <b>
              {countOf(at.count, 'solve')}
            </b>
            <span className="muted">{formatDate(at.day)}</span>
          </Tip>
        )}
      </div>
    </figure>
  );
}
