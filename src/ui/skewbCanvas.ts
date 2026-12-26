import type { Pose } from '../core/replay';
import { CORNER_AT, isWhole, SKEWB_SPOTS, type SkewbTurn } from '../core/skewb';
import { COLOURS, CORE, drawArrow, drawShadow, FRONT_VIEW, INSIDE, LIGHT, mix, turned, type CubeAngle, type Ink, type Point } from './cubeCanvas';

/* A Skewb in space, as large and in the same light as a 2x2. Its sides are one away from its middle. */

export const SKEWB_VIEW = FRONT_VIEW;
/** As for a 2x2, so its shadow and its arrows fit. */
const WIDEST = 3.7;
const DISTANCE = 11;

const RISE = 0.03;
/** How much of its shape a tile fills where it meets the core, and at its top. */
const FOOT = 0.93;
const TOP = 0.87;
/** How round the corners of a tile are, as a part of its sides. */
const ROUND = 0.13;

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const plus = (a: Point, b: Point, times = 1): Point => [a[0] + b[0] * times, a[1] + b[1] * times, a[2] + b[2] * times];
const times = (a: Point, n: number): Point => [a[0] * n, a[1] * n, a[2] * n];
const unit = (a: Point) => times(a, 1 / Math.hypot(...a));

/** What everything turns about: the eight corners, and the three ways through the sides. */
const AXES: Point[] = [...CORNER_AT.map((at) => unit([...at])), [1, 0, 0], [0, -1, 0], [0, 0, 1]];
/** The four corners of each side in order, by the places of their stickers. */
const AROUND = [1, 2, 4, 3];
const SIDES = Array.from({ length: 6 }, (_, side) => ({
  normal: [...SKEWB_SPOTS[side * 5].normal] as Point,
  rim: AROUND.map((n) => [...SKEWB_SPOTS[side * 5 + n].at] as Point),
}));
const half = (a: Point, b: Point) => times(plus(a, b), 0.5);

const TILES = SKEWB_SPOTS.map(({ face }, sticker) => {
  const { rim, normal } = SIDES[face];
  const own = AROUND.indexOf(sticker % 5);
  // A centre goes from the middle of each edge to the next, and a corner has what is left.
  const outline = own < 0 ? rim.map((point, i) => half(point, rim[(i + 1) % 4])) : [half(rim[(own + 3) % 4], rim[own]), rim[own], half(rim[own], rim[(own + 1) % 4])];
  const middle = times(outline.reduce((sum, point) => plus(sum, point), [0, 0, 0] as Point), 1 / outline.length);
  const sized = (size: number, rise: number) => outline.map((point) => plus(plus(middle, plus(point, middle, -1), size), normal, rise));
  return { sticker, face, middle, foot: sized(FOOT, -RISE), top: sized(TOP, 0) };
});

function eyeFor(view: CubeAngle, cx: number, cy: number, size: number) {
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const scale = size / WIDEST;
  return {
    scale,
    seen: (p: Point) => turned(turned(p, 1, spin), 0, tip),
    onPaper: ([x, y, z]: Point): [number, number] => {
      const near = (scale * DISTANCE) / (DISTANCE - z);
      return [cx + x * near, cy + y * near];
    },
  };
}

/** A side as far as it belongs to one half: the points of its rim on that side of the cut, and where the cut goes through. */
function cut(rim: readonly Point[], axis: Point, isNear: boolean): Point[] {
  const height = (p: Point) => dot(p, axis) * (isNear ? 1 : -1);
  return rim.flatMap((point, i) => {
    const next = rim[(i + 1) % rim.length];
    const [a, b] = [height(point), height(next)];
    return [...(a >= 0 ? [point] : []), ...((a < 0) !== (b < 0) ? [plus(point, plus(next, point, -1), a / (a - b))] : [])];
  });
}

export function drawSkewb(ctx: Ink, { stickers, axis, angles }: Pose, view: CubeAngle, cx: number, cy: number, size: number) {
  const { seen, onPaper, scale } = eyeFor(view, cx, cy, size);
  drawShadow(ctx, view, cx, cy, size, 2);
  const about = AXES[axis];
  const isOne = angles[0] === angles[1];
  // The half on the far side of the cut comes first.
  const halves = isOne ? [null] : seen(about)[2] > 0 ? [false, true] : [true, false];
  for (const isNear of halves) {
    const angle = angles[isNear === false ? 0 : 1];
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    const place = (p: Point) => seen(angle === 0 ? p : plus(plus(times(p, c), cross(about, p), s), about, dot(about, p) * (1 - c)));
    const shape = (points: readonly Point[], colour: string) => {
      ctx.beginPath();
      points.forEach((point) => ctx.lineTo(...onPaper(place(point))));
      ctx.closePath();
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.strokeStyle = colour;
      ctx.lineWidth = scale * 0.04;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };
    /** How light a side is, or null when its back is turned. */
    const facing = (normal: Point, plane: number) => {
      const own = place(normal);
      return own[2] * DISTANCE > plane ? 0.85 + 0.2 * Math.max(-0.3, dot(own, LIGHT)) : null;
    };
    // Where it is cut through, seen while one half turns.
    if (isNear !== null) {
      const shade = facing(times(about, isNear ? -1 : 1), 0);
      if (shade !== null) {
        const points = SIDES.flatMap(({ rim }) => rim.flatMap((point, i) => {
          const next = rim[(i + 1) % 4];
          return Math.sign(dot(point, about)) === Math.sign(dot(next, about)) ? [] : [half(point, next)];
        }));
        const first = unit(points[0]);
        const second = cross(about, first);
        const at = (p: Point) => Math.atan2(dot(p, second), dot(p, first));
        shape(points.sort((a, b) => at(a) - at(b)), mix(INSIDE, shade * 0.8));
      }
    }
    SIDES.forEach(({ normal, rim }, side) => {
      const shade = facing(normal, 1);
      if (shade === null) return;
      const body = isNear === null ? rim : cut(rim, about, isNear);
      shape(body.map((point) => plus(point, normal, -RISE)), mix(CORE, shade));
      for (const { sticker, face, middle, foot, top } of TILES) {
        if (face !== side || (isNear !== null && dot(middle, about) > 0 !== isNear)) continue;
        const colour = COLOURS[stickers[sticker]];
        rounded(ctx, foot.map((point) => onPaper(place(point))));
        ctx.fillStyle = mix(colour, shade * 0.62);
        ctx.fill();
        const paper = top.map((point) => onPaper(place(point)));
        rounded(ctx, paper);
        const light = ([x, y]: [number, number]) => x * 0.5 + y;
        const ink = ctx.createLinearGradient(...paper.reduce((a, b) => (light(b) < light(a) ? b : a)), ...paper.reduce((a, b) => (light(b) > light(a) ? b : a)));
        ink.addColorStop(0, mix(colour, shade + 0.06));
        ink.addColorStop(1, mix(colour, shade * 0.93));
        ctx.fillStyle = ink;
        ctx.fill();
      }
    });
  }
}

function rounded(ctx: Ink, points: readonly [number, number][]) {
  ctx.beginPath();
  points.forEach(([x, y], i) => {
    const [before, next] = [points[(i + points.length - 1) % points.length], points[(i + 1) % points.length]];
    ctx.lineTo(x + (before[0] - x) * ROUND, y + (before[1] - y) * ROUND);
    ctx.quadraticCurveTo(x, y, x + (next[0] - x) * ROUND, y + (next[1] - y) * ROUND);
  });
  ctx.closePath();
}

const HOVER = 0.09;
/** Half as long as the arrow is at most, in radians round the corner. */
const REACH = 1.05;
const HEAD = 0.42;
const ARROW_STEPS = 60;
/** How near to its corner the middle of the arrow is, where the corner itself is 1, half its width, and how much wider its head is. */
const BANDS = { front: [0.4, 0.085, 0.085], back: [0.22, 0.1, 0.1] } as const;

/** An arrow round the corner that is to be turned, over the sides that can be seen. */
export function drawSkewbArrow(ctx: Ink, turn: SkewbTurn, isHalf: boolean, view: CubeAngle, cx: number, cy: number, size: number, colour: string, grown = 1) {
  const { axis, way } = turn;
  if (isWhole(turn)) {
    // Upwards is the other way along the axis than the drawing goes.
    drawArrow(ctx, { axis: (axis - 8) as 0 | 1 | 2, way: axis === 9 ? (-way as 1 | -1) : way, place: 0, wide: 0.42 }, isHalf, view, cx, cy, size, colour, grown, 2);
    return;
  }
  const { seen, onPaper, scale } = eyeFor(view, cx, cy, size);
  const corner = CORNER_AT[axis] as unknown as Point;
  const up = AXES[axis];
  // Two directions across, the second a quarter clockwise from the first.
  const first = unit(plus([corner[0], 0, 0], corner, -1 / 3));
  const second = cross(up, first);
  const [at, wide, head] = BANDS[seen(up)[2] > 0.25 ? 'front' : 'back'];
  /** The point of the surface at an angle, so near to the corner, and the side it is on. */
  const surface = (angle: number, near: number) => {
    const middle = times(corner, near);
    const out = plus(times(first, Math.cos(angle)), second, Math.sin(angle));
    const reaches = [0, 1, 2].map((i) => (Math.sign(out[i]) * (1 + HOVER) - middle[i]) / (out[i] || 1e-9));
    const i = reaches.indexOf(Math.min(...reaches));
    // Soft where it goes over an edge.
    const far = reaches.reduce((sum, reach) => sum + reach ** -9, 0) ** (-1 / 9);
    const normal: Point = [0, 0, 0];
    normal[i] = Math.sign(out[i]);
    return { point: plus(middle, out, far), isSeen: seen(normal)[2] * DISTANCE > 1 };
  };
  const isSeen = (angle: number) => surface(angle, at).isSeen;

  // The longest stretch that can be seen, and the middle of it or what faces the eye.
  const all = Array.from({ length: 180 }, (_, i) => (i * Math.PI) / 90);
  const spans: { from: number; to: number }[] = [];
  const begin = all.findIndex((angle) => !isSeen(angle));
  for (let i = 0; i < 180; i++) {
    const angle = all[Math.max(0, begin)] + all[i];
    if (!isSeen(angle)) continue;
    const last = spans.at(-1);
    if (last && angle - last.to < 0.04) last.to = angle;
    else spans.push({ from: angle, to: angle });
  }
  if (spans.length === 0) return;
  const span = spans.reduce((a, b) => (b.to - b.from > a.to - a.from ? b : a));
  const reach = Math.min(REACH, (span.to - span.from) / 2);
  const facing = Math.atan2(seen(second)[2], seen(first)[2]);
  const around = (angle: number) => angle + 2 * Math.PI * Math.round(((span.from + span.to) / 2 - angle) / (2 * Math.PI));
  const centre = Math.max(span.from + reach, Math.min(span.to - reach, around(facing)));

  const project = (angle: number, off: number) => onPaper(seen(surface(angle, at + off).point));
  const from = centre - way * reach;
  const length = 2 * reach * Math.max(0.12, grown);
  const neck = Math.max(0, 1 - HEAD / length);
  const edge = (off: number) => Array.from({ length: ARROW_STEPS + 1 }, (_, i) => project(from + way * length * ((neck * i) / ARROW_STEPS), off));
  const neckAt = from + way * length * neck;
  ctx.save();
  ctx.beginPath();
  [...edge(wide), project(neckAt, wide + head), project(from + way * length, 0), project(neckAt, -wide - head), ...edge(-wide).reverse()].forEach((point) => ctx.lineTo(...point));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.lineWidth = scale * 0.09;
  ctx.strokeStyle = 'rgb(8 10 14 / 0.85)';
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.restore();
}
