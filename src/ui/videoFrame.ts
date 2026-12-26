import type { Stickers } from '../core/cube3';
import { writeMoves, type Move } from '../core/recording';
import { Timeline, type Pose } from '../core/replay';
import { PARTS, type Splits } from '../core/steps';
import { formatMs } from '../core/time';
import type { Solve } from '../core/types';
import { drawLayers, drawShadow, FRONT_VIEW } from './cubeCanvas';

const PART_COLOURS = ['#00a888', '#d28e05', '#9887ef', '#e24d8b', '#338ced'];
const [BACKGROUND, TEXT, MUTED, BAD] = ['#0b0d11', '#f0f3f7', '#98a3b2', '#ff6b5e'];

const MARGIN = 72;

/** Everything a video shows. Plain data, so that it can be sent to a worker. */
export interface Film {
  /** The cube before the first move. */
  start: Stickers;
  moves: readonly Move[];
  splits: Splits | null;
  penalty: Solve['penalty'];
  ms: number;
  /** How long the clock runs before the first turn. */
  pickup: number;
  /** The result as shown on the page, penalty included. */
  result: string;
  title: string;
}

const font = (size: number, weight = 600) => `${weight} ${size}px 'Archivo Variable', 'Segoe UI', sans-serif`;

/** Draws any moment of the video, `time` milliseconds into the solve. */
export function painterOf(film: Film, canvas: OffscreenCanvas, settings: CanvasRenderingContext2DSettings) {
  const { width, height } = canvas;
  const ctx = canvas.getContext('2d', settings)!;
  const tall = height > width;
  const timeline = new Timeline(film.start, film.moves);
  const [x, y, size] = [width / 2, tall ? height * 0.36 : height * 0.37, tall ? 860 : 640];
  const layer = () => new OffscreenCanvas(width, height).getContext('2d', settings)!;

  const ground = layer();
  ground.fillStyle = BACKGROUND;
  ground.fillRect(0, 0, width, height);
  drawShadow(ground, FRONT_VIEW, x, y, size);
  ground.fillStyle = MUTED;
  ground.font = font(34, 500);
  ground.fillText(film.title, MARGIN, MARGIN + 30);

  // Drawing the cube takes longer than all the rest, so it is kept for as long as it stands still.
  const stage = layer();
  let last: Pose | undefined;
  return (time: number) => {
    const pose = timeline.at(time - film.pickup);
    if (pose.stickers !== last?.stickers || pose.angles.some((angle, i) => angle !== last!.angles[i])) {
      last = pose;
      stage.drawImage(ground.canvas, 0, 0);
      drawLayers(stage, pose, FRONT_VIEW, x, y, size);
    }
    ctx.drawImage(stage.canvas, 0, 0);
    drawWords(ctx, film, timeline.movesDone(time - film.pickup), time);
  };
}

/** The clock, the latest moves and the steps. */
function drawWords(ctx: OffscreenCanvasRenderingContext2D, { moves, splits, ms, pickup, penalty, result }: Film, done: number, time: number) {
  const { width, height } = ctx.canvas;
  const tall = height > width;
  const shown = Math.max(0, Math.min(ms, time));
  const margin = MARGIN;
  const base = tall ? height * 0.735 : height - 236;
  ctx.fillStyle = TEXT;
  const big = time >= ms ? result : formatMs(shown);
  const size = tall ? 210 : 136;
  ctx.font = font(size, 640);
  // A DNF with its time behind it can be wider than the picture.
  ctx.font = font(Math.floor(size * Math.min(1, (width - 2 * margin) / ctx.measureText(big).width)), 640);
  ctx.textAlign = tall ? 'center' : 'left';
  ctx.fillText(big, tall ? width / 2 : margin - 6, base);
  const taken = tall ? 0 : margin + ctx.measureText(big).width + 24;

  // The latest moves, newest at the right and brightest.
  const words = writeMoves(moves.slice(0, done)).slice(-7).map(({ text }) => text);
  ctx.font = font(tall ? 54 : 44, 560);
  ctx.textAlign = 'right';
  let x = tall ? width / 2 + 330 : width - margin;
  const y = tall ? base + 96 : base - 6;
  words.reverse().forEach((word, i) => {
    ctx.fillStyle = TEXT;
    ctx.globalAlpha = Math.max(0.12, 1 - i * 0.15);
    const wide = ctx.measureText(word).width;
    if (x - wide < taken) return void (x = -Infinity);
    ctx.fillText(word, x, y);
    x -= wide + 24;
  });
  ctx.globalAlpha = 1;

  if (!splits) return;
  const [left, top, wide, thick] = [margin, tall ? base + 190 : height - 172, width - 2 * margin, 30];
  ctx.fillStyle = MUTED;
  ctx.globalAlpha = 0.22;
  const first = (pickup / ms) * wide;
  const last = ((pickup + splits.ms) / ms) * wide;
  if (first > 4) ctx.fillRect(left, top, first - 4, thick);
  if (wide - last > 1) ctx.fillRect(left + last, top, wide - last, thick);
  const steps = splits.steps.map((step) => ({ ...step, from: pickup + step.from, to: pickup + step.to }));
  steps.forEach(({ from, to, part, pause }) => {
    const until = Math.min(to, shown);
    const at = (t: number) => left + (t / ms) * wide;
    ctx.fillStyle = PART_COLOURS[part];
    ctx.globalAlpha = 0.16;
    ctx.fillRect(at(from), top, Math.max(0, at(to) - at(from) - 4), thick);
    if (until <= from) return;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(at(from), top, Math.max(0, Math.min(at(from + pause), at(until)) - at(from)), thick);
    ctx.globalAlpha = 1;
    if (until > from + pause) ctx.fillRect(at(from + pause), top, Math.max(0, at(until) - at(from + pause) - (until === to ? 4 : 0)), thick);
  });
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
  let free = left;
  for (const part of new Set(steps.map((step) => step.part))) {
    const own = steps.filter((step) => step.part === part);
    const [from, to] = [own[0].from, own.at(-1)!.to];
    if (shown < from || to === from) continue;
    const start = Math.max(free, left + (from / ms) * wide);
    const name = PARTS[splits.method][part].name;
    ctx.font = font(30, 500);
    ctx.fillStyle = MUTED;
    const nameWide = ctx.measureText(name).width;
    if (start + nameWide > width - margin + 20) continue;
    ctx.fillText(name, start, top + thick + 44);
    ctx.font = font(36, 620);
    ctx.fillStyle = TEXT;
    const time = formatMs(Math.min(shown, to) - from);
    ctx.fillText(time, start, top + thick + 88);
    let timeWide = ctx.measureText(time).width;
    // The step the solve ended in says what it cost.
    const cost = shown >= to && own.some(({ left }) => left) && penalty !== 0 ? (penalty === 2000 ? '+2' : 'DNF') : '';
    if (cost) {
      ctx.fillStyle = BAD;
      const wide = ctx.measureText(cost).width;
      const fits = start + timeWide + 12 + wide <= width - margin + 20;
      ctx.fillText(cost, fits ? start + timeWide + 12 : start - wide - 12, top + thick + 88);
      timeWide += wide + 12;
    }
    free = start + Math.max(nameWide, timeWide) + 26;
  }
}
