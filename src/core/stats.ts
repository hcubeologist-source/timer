import { DNF, scoreOf } from './score';
import { roundAverage } from './time';
import type { Solve } from './types';

/** Solves dropped from each end: none from a mean of 3, otherwise 5% rounded up, as csTimer does. */
export const trimOf = (size: number) => (size <= 3 ? 0 : Math.ceil(size * 0.05));

function insertAt(sorted: number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (sorted[middle] < value) low = middle + 1;
    else high = middle;
  }
  return low;
}

function trimmedMean(sorted: readonly number[]): number {
  const trim = trimOf(sorted.length);
  const end = sorted.length - trim;
  if (sorted[end - 1] === DNF) return DNF;
  let sum = 0;
  for (let i = trim; i < end; i++) sum += sorted[i];
  return roundAverage(sum / (end - trim));
}

/** The average ending at each solve, oldest first. Null until there are enough solves. */
export function rollingAverages(scores: readonly number[], size: number): (number | null)[] {
  const window: number[] = [];
  return scores.map((score, i) => {
    window.splice(insertAt(window, score), 0, score);
    if (window.length > size) window.splice(insertAt(window, scores[i - size]), 1);
    return window.length === size ? trimmedMean(window) : null;
  });
}

export interface AverageLine {
  size: number;
  current: number | null;
  best: number | null;
  /** Position of the last solve in the best average, counting from the oldest. */
  bestEnd: number;
  series: (number | null)[];
}

export interface Summary {
  /** Oldest first, matching the solves given. */
  scores: number[];
  finished: number;
  best: number | null;
  bestIndex: number;
  worst: number | null;
  mean: number | null;
  /** Standard deviation of the finished solves. */
  spread: number | null;
  averages: AverageLine[];
}

export const AVERAGES = [3, 5, 12, 50, 100, 1000];

export const averageName = (size: number) => (size <= 3 ? `mo${size}` : `ao${size}`);

function lowest(values: readonly (number | null)[]): { value: number | null; index: number } {
  let index = -1;
  values.forEach((value, i) => {
    if (value !== null && (index < 0 || value < values[index]!)) index = i;
  });
  return { value: index < 0 ? null : values[index], index };
}

export function summarize(oldestFirst: readonly Solve[], sizes: readonly number[] = AVERAGES): Summary {
  const scores = oldestFirst.map(scoreOf);
  const finished = scores.filter((score) => score !== DNF);
  const best = lowest(scores);
  const mean = finished.length > 0 ? finished.reduce((a, b) => a + b, 0) / finished.length : null;
  const variance =
    mean !== null && finished.length > 1
      ? finished.reduce((sum, score) => sum + (score - mean) ** 2, 0) / (finished.length - 1)
      : null;
  return {
    scores,
    finished: finished.length,
    best: best.value,
    bestIndex: best.index,
    worst: finished.length > 0 ? finished.reduce((a, b) => Math.max(a, b)) : null,
    mean: mean === null ? null : roundAverage(mean),
    spread: variance === null ? null : Math.sqrt(variance),
    averages: sizes.map((size) => {
      const series = rollingAverages(scores, size);
      const top = lowest(series);
      return { size, current: series.at(-1) ?? null, best: top.value, bestEnd: top.index, series };
    }),
  };
}

export interface NextAverage {
  /** The average if the next solve is as good, or as bad, as possible. */
  best: number;
  worst: number;
  /** The slowest next result that still beats the best average. Null when out of reach. */
  toBeat: number | 'any' | null;
}

/** What the next solve could make of the average of five. Null with fewer than four solves. */
export function nextAverageOf5(scores: readonly number[], best: number | null): NextAverage | null {
  const last = scores.slice(-4).sort((a, b) => a - b);
  if (last.length < 4) return null;
  const mean = (a: number, b: number, c: number) => roundAverage((a + b + c) / 3);
  const possible = {
    best: mean(last[0], last[1], last[2]),
    worst: mean(last[1], last[2], last[3]),
  };
  if (best === null || best === DNF) return { ...possible, toBeat: null };
  // Averages are rounded, so the best is only beaten by one that rounds at least 0.01 lower.
  const needed = Math.ceil(3 * (best - 5) - last[1] - last[2]) - 1;
  const cut = Math.floor(needed / 10) * 10;
  const toBeat = possible.worst < best ? 'any' : possible.best < best && cut > 0 ? cut : null;
  return { ...possible, toBeat };
}

/** Each time the best single was beaten, oldest first. */
export function bestHistory(oldestFirst: readonly Solve[], scores: readonly number[]) {
  let best = DNF;
  return oldestFirst.filter((_, i) => {
    if (scores[i] >= best) return false;
    best = scores[i];
    return true;
  });
}

export interface Bin {
  from: number;
  to: number;
  count: number;
}

const BIN_STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000, 60_000, 120_000, 300_000, 600_000];

/** Groups results into about `target` equal ranges with round edges. The slowest 2% share the last one. */
export function histogram(scores: readonly number[], target = 16): Bin[] {
  const sorted = scores.filter((score) => score !== DNF).sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const low = sorted[0];
  const high = sorted[Math.ceil(sorted.length * 0.98) - 1];
  const step = BIN_STEPS.find((s) => (high - low) / s <= target) ?? BIN_STEPS.at(-1)!;
  const start = Math.floor(low / step) * step;
  const count = Math.floor((high - start) / step) + 1;
  const bins = Array.from({ length: count }, (_, i) => ({ from: start + i * step, to: start + (i + 1) * step, count: 0 }));
  for (const score of sorted) bins[Math.min(count - 1, Math.floor((score - start) / step))].count++;
  if (sorted.at(-1)! >= bins[count - 1].to) bins[count - 1].to = Infinity;
  return bins;
}

/** Midnight at the start of the day, in the user's own time zone. */
export const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);

export function solvesPerDay(solves: readonly Solve[]): Map<number, number> {
  const days = new Map<number, number>();
  for (const { at } of solves) days.set(dayOf(at), (days.get(dayOf(at)) ?? 0) + 1);
  return days;
}

/** How many of the other results the last one beat, from 0 to 1. Null when it is a DNF or has too little company. */
export function shareBeaten(scores: readonly number[]): number | null {
  const last = scores.at(-1);
  const others = scores.slice(0, -1);
  if (last === undefined || last === DNF || others.length < 5) return null;
  return others.filter((score) => score > last).length / others.length;
}

/** The mean of the finished results among the last `size`, and of the same number before them. */
export function recentChange(scores: readonly number[], size: number): { now: number; before: number } | null {
  if (scores.length < 2 * size) return null;
  const mean = (some: readonly number[]) => {
    const finished = some.filter((score) => score !== DNF);
    return finished.length === 0 ? null : finished.reduce((a, b) => a + b, 0) / finished.length;
  };
  const [now, before] = [mean(scores.slice(-size)), mean(scores.slice(-2 * size, -size))];
  return now === null || before === null ? null : { now, before };
}
