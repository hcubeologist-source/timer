import { AROUND, PYRAMINX_SPOTS, type PyraminxTurn } from '../core/pyraminx';
import type { Pose } from '../core/replay';
import { COLOURS, CORE, INSIDE, LIGHT, mix, turned, type CubeAngle, type Ink, type Point } from './cubeCanvas';

/* A Pyraminx in space, in the same light as the cubes. Its corners are one away from its middle. */

export const PYRAMINX_VIEW: CubeAngle = { x: -23, y: -51 };

const FAR = Math.sqrt(8) / 3;
/** U, L, R and B, with x to the right, y down and z towards the viewer. */
const CORNERS: Point[] = [[0, -1, 0], ...[-60, 60, 180].map((degrees): Point => {
  const angle = (degrees * Math.PI) / 180;
  return [FAR * Math.sin(angle), 1 / 3, FAR * Math.cos(angle)];
})];
/** How far away the eye is. */
const DISTANCE = 5.4;
/** How wide the drawing is, and how far down the middle has to be for it to stand in the centre. */
const WIDEST = 1.98;
const LOWER = 0.24;

const RISE = 0.016;
/** How much of its triangle a tile fills where it meets the core, and at its top. The core goes a little past it. */
const BASE = 1.05;
const BLUNT = 0.86;
const FOOT = 0.9;
const TOP = 0.84;
/** How round the corners of a tile are, as a part of its sides, and at a tip of the puzzle. */
const ROUND = { inner: 0.15, tip: 0.2 };

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const plus = (a: Point, b: Point, times = 1): Point => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times];
const away = (a: Point): Point => [-a[0], -a[1], -a[2]];

/** Turns a point about a corner. A positive angle is clockwise for somebody looking at the corner. */
function spun(p: Point, corner: number, angle: number): Point {
  if (angle === 0) return p;
  const axis = CORNERS[corner];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  return plus(plus([p[0] * c, p[1] * c, p[2] * c], cross(axis, p), s), axis, dot(axis, p) * (1 - c));
}
/** Where something is that is so near to each corner, 3 in all. */
const placeOf = (near: readonly number[]): Point =>
  near.reduce<Point>((sum, n, corner) => plus(sum, CORNERS[corner], n / 3), [0, 0, 0]);
/** How far along the way to a corner everything lies that is so near to it. */
const heightOf = (near: number) => (4 * near) / 9 - 1 / 3;

const TILES = PYRAMINX_SPOTS.map(({ side, near, outline }, sticker) => {
  const middle = placeOf(near);
  const points = outline.map(placeOf);
  const sized = (size: number, height: number) =>
    points.map((point) => plus(plus(middle, plus(point, middle, -1), size), CORNERS[side], -height));
  return { side, near, sticker, base: sized(BASE, -RISE), foot: sized(FOOT, -RISE), top: sized(TOP, 0), tips: outline.map((point) => Math.max(...point) === 3) };
});

interface Eye {
  seen: (p: Point) => Point;
  /** From a point as it is seen to one on paper. */
  onPaper: (p: Point) => [number, number];
  scale: number;
}
function eyeFor(view: CubeAngle, cx: number, cy: number, size: number): Eye {
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const scale = size / WIDEST;
  return {
    scale,
    seen: (p) => turned(turned(p, 1, spin), 0, tip),
    onPaper: ([x, y, z]) => {
      const near = (scale * DISTANCE) / (DISTANCE - z);
      return [cx + x * near, cy + LOWER * scale + y * near];
    },
  };
}

export function drawPyraminx(ctx: Ink, { stickers, axis, angles }: Pose, view: CubeAngle, cx: number, cy: number, size: number) {
  const { seen, onPaper, scale } = eyeFor(view, cx, cy, size);
  drawGround(ctx, view, cx, cy, size);

  // Layers at the same angle move as one block, and the blocks are drawn from the far end to the near one.
  const blocks: { from: number; to: number; angle: number }[] = [];
  for (const layer of [0, 1, 2]) {
    const last = blocks.at(-1);
    if (last && last.angle === angles[layer]) last.to = layer + 1;
    else blocks.push({ from: layer, to: layer + 1, angle: angles[layer] });
  }
  const eye = seen(CORNERS[axis])[2] * DISTANCE;
  const distance = ({ from, to }: { from: number; to: number }) => Math.max(0, heightOf(from) - eye, eye - heightOf(to));
  blocks.sort((a, b) => distance(b) - distance(a));

  const others = [0, 1, 2, 3].filter((corner) => corner !== axis);
  for (const { from, to, angle } of blocks) {
    const place = (p: Point) => seen(spun(p, axis, angle));
    const shape = (points: Point[], colour: string) => {
      ctx.beginPath();
      points.forEach((point) => ctx.lineTo(...onPaper(place(point))));
      ctx.closePath();
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.strokeStyle = colour;
      ctx.lineWidth = scale * 0.022;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };
    const facing = (normal: Point, plane: number) => {
      const own = place(normal);
      return own[2] * DISTANCE > plane ? 0.85 + 0.2 * Math.max(-0.3, dot(own, LIGHT)) : null;
    };
    const at = (near: number, corner: number) => {
      const place = [0, 0, 0, 0];
      place[axis] = near;
      place[corner] += 3 - near;
      const point = placeOf(place);
      // The core stays under the tiles where a tip of the puzzle is.
      return Math.max(...place) === 3 ? [point[0] * BLUNT, point[1] * BLUNT, point[2] * BLUNT] as Point : point;
    };

    // Where it is cut through, seen while a layer turns.
    for (const [near, way] of [[from, -1], [to, 1]] as const) {
      if (near === 0 || near === 3) continue;
      const shade = facing(way === 1 ? CORNERS[axis] : away(CORNERS[axis]), way * heightOf(near));
      if (shade !== null) shape(others.map((corner) => at(near, corner)), mix(INSIDE, shade * 0.8));
    }
    for (const side of [0, 1, 2, 3]) {
      const shade = facing(away(CORNERS[side]), 1 / 3);
      if (shade === null || (side === axis && from > 0)) continue;
      const ends = others.filter((corner) => corner !== side);
      const body = side === axis ? others.map((corner) => at(0, corner)) : [at(from, ends[0]), at(from, ends[1]), at(to, ends[1]), at(to, ends[0])];
      const own = TILES.filter((tile) => tile.side === side && tile.near[axis] >= from && tile.near[axis] <= to);
      const isWhole = own.length === 9;
      // The core is as round at the tips as what lies on it.
      ctx.fillStyle = mix(CORE, shade);
      if (!isWhole) shape(body.map((point) => plus(point, CORNERS[side], RISE)), ctx.fillStyle);
      for (const { base, tips } of own) {
        rounded(ctx, base.map((point) => onPaper(place(point))), tips, 0);
        ctx.fill();
      }
      for (const { sticker, foot, top, tips } of own) {
        const colour = COLOURS[stickers[sticker]];
        rounded(ctx, foot.map((point) => onPaper(place(point))), tips);
        ctx.fillStyle = mix(colour, shade * 0.62);
        ctx.fill();
        const paper = top.map((point) => onPaper(place(point)));
        rounded(ctx, paper, tips);
        const lit = paper.reduce((a, b) => (b[0] * 0.5 + b[1] < a[0] * 0.5 + a[1] ? b : a));
        const unlit = paper.reduce((a, b) => (b[0] * 0.5 + b[1] > a[0] * 0.5 + a[1] ? b : a));
        const ink = ctx.createLinearGradient(...lit, ...unlit);
        ink.addColorStop(0, mix(colour, shade + 0.06));
        ink.addColorStop(1, mix(colour, shade * 0.95));
        ctx.fillStyle = ink;
        ctx.fill();
      }
    }
  }
}

function rounded(ctx: Ink, points: [number, number][], tips: readonly boolean[], inner = ROUND.inner) {
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    const round = tips[i] ? ROUND.tip : inner;
    const [before, next] = [points[(i + 2) % 3], points[(i + 1) % 3]];
    ctx.lineTo(x + (before[0] - x) * round, y + (before[1] - y) * round);
    ctx.quadraticCurveTo(x, y, x + (next[0] - x) * round, y + (next[1] - y) * round);
  });
  ctx.closePath();
}

/** A soft shadow on the ground it stands on. */
function drawGround(ctx: Ink, view: CubeAngle, cx: number, cy: number, size: number) {
  if (view.x >= -8) return;
  const scale = size / WIDEST;
  const tip = (view.x * Math.PI) / 180;
  const reach = 1.2 * scale;
  const [, y, z] = turned([0, 1 / 3 + 0.05, 0], 0, tip);
  ctx.save();
  ctx.translate(cx, cy + LOWER * scale + (y * scale * DISTANCE) / (DISTANCE - z));
  ctx.scale(1, Math.sin(-tip));
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  for (let part = 0; part <= 1; part += 0.125) fade.addColorStop(part, `rgb(0 0 0 / ${(0.4 * (0.5 + Math.cos(part * Math.PI) / 2)).toFixed(3)})`);
  ctx.fillStyle = fade;
  ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
  ctx.restore();
}

/** How far the arrow floats above the stickers. */
const HOVER = 0.045;
/** Half as long as the arrow is at most, in radians round the corner. */
const REACH = 1.12;
const ARROW_STEPS = 48;
/** How long its head is, in radians. */
const HEAD = 0.42;
/** How near to its corner the arrow lies, half its width, and how much wider its head is. */
const BANDS = { tip: [2.42, 0.13, 0.15], two: [1.5, 0.17, 0.2], all: [0.86, 0.24, 0.24] } as const;

/** An arrow round the corner that is to be turned, over the sides that can be seen. */
export function drawPyraminxArrow(
  ctx: Ink, { axis, layer, way }: PyraminxTurn, view: CubeAngle, cx: number, cy: number, size: number, colour: string, grown = 1,
) {
  const { seen, onPaper, scale } = eyeFor(view, cx, cy, size);
  const up = CORNERS[axis];
  // Two directions across, the second a quarter clockwise from the first.
  const [ring] = AROUND[axis];
  const first = plus(CORNERS[ring], up, 1 / 3).map((n) => n / FAR) as Point;
  const second = cross(up, first);
  const [at, wide, head] = BANDS[layer ?? 'all'];
  const sides = [0, 1, 2, 3].filter((corner) => corner !== axis).map((corner) => ({
    middle: Math.atan2(-dot(CORNERS[corner], second), -dot(CORNERS[corner], first)),
    isSeen: -seen(CORNERS[corner])[2] * DISTANCE > 1 / 3,
  }));
  const isSeen = (angle: number) => sides.reduce((a, b) => (Math.cos(angle - b.middle) > Math.cos(angle - a.middle) ? b : a)).isSeen;
  /** Along the sides of a triangle with soft corners, so it lies on the puzzle. */
  const outAt = (angle: number) => 1 / sides.reduce((sum, { middle }) => sum + Math.max(0, Math.cos(angle - middle)) ** 14, 0) ** (1 / 14);

  // From where it faces the eye, as far as there is something to see.
  const facing = Math.atan2(seen(second)[2], seen(first)[2]);
  const until = (step: number) => {
    let far = 0;
    while (Math.abs(far) < 2 * REACH && isSeen(facing + far + step)) far += step;
    return far;
  };
  const [low, high] = [until(-0.04), until(0.04)];
  const middle = facing + Math.max(low + REACH, Math.min(high - REACH, 0));
  const reach = Math.min(REACH, (high - low) / 2);
  const centre = high - low < 2 * REACH ? facing + (low + high) / 2 : middle;

  const project = (angle: number, off: number) => {
    const near = at + off;
    const out = ((1 - near / 3) * (FAR / 2) + HOVER) * outAt(angle);
    const height = heightOf(near);
    return onPaper(seen(plus(plus([up[0] * height, up[1] * height, up[2] * height], first, Math.cos(angle) * out), second, Math.sin(angle) * out)));
  };
  const from = centre - way * reach;
  const length = 2 * reach * Math.max(0.12, grown);
  const neck = Math.max(0, 1 - HEAD / length);
  const edge = (off: number) => Array.from({ length: ARROW_STEPS + 1 }, (_, i) => project(from + way * length * ((neck * i) / ARROW_STEPS), off));
  const tipAt = from + way * length;
  const neckAt = from + way * length * neck;
  ctx.save();
  ctx.beginPath();
  [...edge(wide), project(neckAt, wide + head), project(tipAt, 0), project(neckAt, -wide - head), ...edge(-wide).reverse()].forEach((point) => ctx.lineTo(...point));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = scale * 0.05;
  ctx.strokeStyle = 'rgb(8 10 14 / 0.85)';
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.restore();
}
