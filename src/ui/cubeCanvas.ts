import { SPOTS } from '../core/cube3';
import { SPOTS4 } from '../core/cube4';
import { NORMALS } from '../core/cubeNet';
import type { Pose } from '../core/replay';

/** Degrees the cube is tipped forward and turned round. */
export interface CubeAngle {
  x: number;
  y: number;
}
export const FRONT_VIEW: CubeAngle = { x: -27, y: -33 };
/** On a 4x4 there is more to see on the right. */
export const FRONT_VIEW4: CubeAngle = { x: -27, y: -38 };

export type Ink = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type Point = [number, number, number];

/** Colours for U, R, F, D, L and B. */
export const COLOURS: Point[] = [[246, 247, 249], [230, 38, 40], [14, 186, 92], [255, 211, 20], [255, 124, 8], [30, 98, 246]];
/** The core, seen in the gaps, and the inside of a layer while it turns. */
export const CORE: Point = [19, 21, 25];
export const INSIDE: Point = [47, 51, 60];

/** From the upper left, well in front. */
export const LIGHT: Point = [-0.42, -0.5, 0.76];
/** A 2x2 is drawn from the corners of the same 54 stickers, moved together. */
export type CubeSize = 2 | 3 | 4;
interface CubeShape {
  /** From the middle to each side, in small cubes. */
  half: number;
  /** Where the layers are along each axis, each with its place among the angles of a pose. */
  layers: readonly (readonly [at: number, angle: number])[];
  tiles: readonly { sticker: number; face: number; at: readonly number[] }[];
  /** How many small cubes fit across the drawing. */
  widest: number;
  /** How far away the eye is. */
  distance: number;
  /** How round the tiles are, as a part of half their width: at a corner of the cube, at its edge, and further in. */
  round: { corner: number; edge: number; inner: number };
}
const ROUND = { corner: 0.5, edge: 0.3, inner: 0.42 };
const SHAPES: Record<CubeSize, CubeShape> = {
  4: {
    half: 2,
    layers: [[-1.5, 0], [-0.5, 1], [0.5, 2], [1.5, 3]],
    tiles: SPOTS4.map(({ at }, sticker) => ({ sticker, face: Math.floor(sticker / 16), at: at.map((n) => n / 2) })),
    widest: 6.95,
    distance: 18,
    // With so many tiles, straighter ones read better.
    round: { corner: 0.42, edge: 0.24, inner: 0.28 },
  },
  3: {
    half: 1.5,
    layers: [[-1, 0], [0, 1], [1, 2]],
    tiles: SPOTS.map(({ at }, sticker) => ({ sticker, face: Math.floor(sticker / 9), at })),
    widest: 5.35,
    distance: 11,
    round: ROUND,
  },
  2: {
    half: 1,
    layers: [[-0.5, 0], [0.5, 2]],
    tiles: SPOTS.flatMap(({ at }, sticker) => (at.every((n) => n !== 0) ? [{ sticker, face: Math.floor(sticker / 9), at: at.map((n) => n / 2) }] : [])),
    widest: 3.7,
    distance: 11,
    round: ROUND,
  },
};

/** How far the tiles stand out from the core. */
const RISE = 0.035;
/** Half the width of a tile where it meets the core, and at its top. Between them is a sloping edge. */
const FOOT = 0.473;
const TOP = 0.442;

const AXES: Point[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The corners of a tile in order, each with the way on to the next one. */
const CORNERS = [[-1, -1, 1, 0], [1, -1, 0, 1], [1, 1, -1, 0], [-1, 1, 0, -1]];

export const turned = ([x, y, z]: Point, axis: number, angle: number): Point => {
  if (angle === 0) return [x, y, z];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  if (axis === 0) return [x, y * c - z * s, y * s + z * c];
  if (axis === 1) return [x * c + z * s, y, z * c - x * s];
  return [x * c - y * s, x * s + y * c, z];
};

export const mix = (colour: Point, strength: number) =>
  `rgb(${colour.map((c) => Math.round(strength <= 1 ? c * strength : c + (255 - c) * (strength - 1))).join(' ')})`;

/** Draws the cube around a point, `size` across at its widest. */
export function drawCube(ctx: Ink, pose: Pose, view: CubeAngle, cx: number, cy: number, size: number, cube: CubeSize = 3) {
  drawShadow(ctx, view, cx, cy, size, cube);
  drawLayers(ctx, pose, view, cx, cy, size, cube);
}

/** The cube without the shadow it stands in. */
export function drawLayers(
  ctx: Ink,
  { stickers, axis, angles }: Pose,
  view: CubeAngle,
  cx: number,
  cy: number,
  size: number,
  cube: CubeSize = 3,
) {
  const { half, layers, tiles, widest, distance, round: rounds } = SHAPES[cube];
  const scale = size / widest;
  /** Where the outer tiles are. A 2x2 has no others to set them apart from. */
  const outermost = cube === 2 ? 1 : half - 0.5;
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const seen = (p: Point) => turned(turned(p, 1, spin), 0, tip);

  // Layers at the same angle move as one block. A block is a plain box, so drawing the blocks from the
  // far end of the axis to the near one puts everything in the right order.
  const blocks: { from: number; to: number; angle: number }[] = [];
  for (const [layer, place] of layers) {
    const angle = angles[place];
    const last = blocks.at(-1);
    if (last && last.angle === angle) last.to = layer + 0.5;
    else blocks.push({ from: layer - 0.5, to: layer + 0.5, angle });
  }
  const along: Point = [0, 0, 0];
  along[axis] = 1;
  const eye = seen(along)[2] * distance;
  const away = ({ from, to }: { from: number; to: number }) => Math.max(0, from - eye, eye - to);
  blocks.sort((a, b) => away(b) - away(a));

  for (const { from, to, angle } of blocks) {
    // Where a step along each side of the cube leads on screen. Every point is a sum of such steps, which is
    // far quicker than turning each one by itself.
    const steps = AXES.map((step) => seen(turned(step, axis, angle)));
    NORMALS.forEach((normal, face) => {
      const across = normal.findIndex((n) => n !== 0);
      const side = normal[across];
      const isEnd = across === axis;
      const plane = isEnd ? (side > 0 ? to : -from) : half;
      const isInside = plane !== half;
      const [nx, ny, nz] = steps[across].map((n) => n * side);
      // Its front shows if the eye is above the plane it lies in.
      if (nz * distance <= plane) return;

      const [u, v] = [0, 1, 2].filter((i) => i !== across);
      const [[ux, uy, uz], [vx, vy, vz]] = [steps[u], steps[v]];
      /** Works out the place on paper of a point of this face. `rise` is its height above the tiles. */
      const aim = (a: number, b: number, rise: number) => {
        const height = plane + rise;
        const near = (scale * distance) / (distance - (a * uz + b * vz + height * nz));
        px = cx + (a * ux + b * vx + height * nx) * near;
        py = cy + (a * uy + b * vy + height * ny) * near;
      };
      let px = 0;
      let py = 0;
      const light = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const shade = 0.85 + 0.2 * Math.max(-0.3, light);

      // The core ends a little below the tiles, except where another layer goes on.
      const end = (value: number) => (Math.abs(value) === half ? value - Math.sign(value) * RISE : value);
      const [a0, a1] = u === axis ? [end(from), end(to)] : [RISE - half, half - RISE];
      const [b0, b1] = v === axis ? [end(from), end(to)] : [RISE - half, half - RISE];
      const sunk = isInside ? 0 : -RISE;
      ctx.beginPath();
      for (const [a, b] of [[a0, b0], [a1, b0], [a1, b1], [a0, b1]]) {
        aim(a, b, sunk);
        ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = mix(CORE, shade);
      ctx.fill();
      // A hair of overlap hides the seam between two faces of the same block.
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = scale * 0.05;
      ctx.lineJoin = 'round';
      ctx.stroke();

      /** Outlines one tile, `half` wide, with corners as round as their place on the cube asks for. */
      const tile = (ca: number, cb: number, half: number, rise: number) => {
        ctx.beginPath();
        for (const [a, b, da, db] of CORNERS) {
          const outer = Number(ca === a * outermost) + Number(cb === b * outermost);
          const round = (outer === 2 ? rounds.corner : outer === 1 ? rounds.edge : rounds.inner) * half;
          const [x, y] = [ca + a * half, cb + b * half];
          // Round the corner, from the side that leads to it to the side it leads to.
          aim(x - db * round, y + da * round, rise);
          ctx.lineTo(px, py);
          aim(x, y, rise);
          const [tx, ty] = [px, py];
          aim(x + da * round, y + db * round, rise);
          ctx.quadraticCurveTo(tx, ty, px, py);
        }
        ctx.closePath();
      };

      if (isInside) {
        ctx.fillStyle = mix(INSIDE, shade * 0.8);
        for (const [a] of layers) {
          for (const [b] of layers) {
            tile(a, b, TOP, 0);
            ctx.fill();
          }
        }
        return;
      }

      // Light falls across the whole face, brightest where it is nearest to the lamp.
      let [lit, unlit] = [[0, 0, Infinity], [0, 0, -Infinity]];
      for (const [a, b] of CORNERS) {
        aim(a * half, b * half, 0);
        const far = px * 0.5 + py;
        if (far < lit[2]) lit = [px, py, far];
        if (far > unlit[2]) unlit = [px, py, far];
      }
      const inks: (CanvasGradient | undefined)[] = [];
      const ink = (colour: number) => {
        const known = inks[colour];
        if (known) return known;
        const made = ctx.createLinearGradient(lit[0], lit[1], unlit[0], unlit[1]);
        made.addColorStop(0, mix(COLOURS[colour], shade + 0.08));
        made.addColorStop(0.5, mix(COLOURS[colour], shade));
        made.addColorStop(1, mix(COLOURS[colour], shade * 0.9));
        return (inks[colour] = made);
      };
      for (const { sticker, face: own, at } of tiles) {
        if (own !== face) continue;
        if (!isEnd && (at[axis] < from || at[axis] > to)) continue;
        tile(at[u], at[v], FOOT, -RISE);
        ctx.fillStyle = mix(COLOURS[stickers[sticker]], shade * 0.62);
        ctx.fill();
        tile(at[u], at[v], TOP, 0);
        ctx.fillStyle = ink(stickers[sticker]);
        ctx.fill();
      }
    });
  }
}

/** A soft shadow on the ground, so the cube does not hang in the air. It is the same however the cube is turned. */
export function drawShadow(ctx: Ink, view: CubeAngle, cx: number, cy: number, size: number, cube: CubeSize = 3) {
  if (view.x >= -8) return;
  const { half, widest, distance } = SHAPES[cube];
  const scale = size / widest;
  const tip = (view.x * Math.PI) / 180;
  const reach = 1.75 * half * scale;
  const [, y, z] = turned([0, half + 0.12, 0], 0, tip);
  ctx.save();
  ctx.translate(cx, cy + (y * scale * distance) / (distance - z));
  ctx.scale(1, Math.sin(-tip));
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  for (let part = 0; part <= 1; part += 0.125) {
    fade.addColorStop(part, `rgb(0 0 0 / ${(0.4 * (0.5 + Math.cos(part * Math.PI) / 2)).toFixed(3)})`);
  }
  ctx.fillStyle = fade;
  ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
  ctx.restore();
}

/** How far the arrow floats above the stickers. */
const HOVER = 0.1;
/** Half as long as the arrow is, in radians round the axis. */
const REACH = 1.02;
const ARROW_STEPS = 36;

/** What an arrow goes round. */
export interface Band {
  axis: 0 | 1 | 2;
  way: 1 | -1;
  /** Where its middle is along the axis, in small cubes. */
  place: number;
  /** Half as wide as the arrow is. */
  wide: number;
}

/**
 * An arrow round the layer that is to be turned, over the two sides of it that can be seen. `grown` is how
 * much of it is there already, from 0 to 1. A half turn has two heads.
 */
export function drawArrow(
  ctx: Ink,
  { axis, way, place, wide }: Band,
  isHalf: boolean,
  view: CubeAngle,
  cx: number,
  cy: number,
  size: number,
  colour: string,
  grown = 1,
  cube: CubeSize = 3,
) {
  const { half, widest, distance } = SHAPES[cube];
  const scale = size / widest;
  /** On a puzzle of more pieces, each is smaller on screen. */
  const more = Math.max(1, half / 1.5);
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const seen = (p: Point) => turned(turned(p, 1, spin), 0, tip);
  const [ex, ey, ez] = AXES.map(seen);
  const around = [0, 1, 2].filter((i) => i !== axis);
  const toEye = [ex[2], ey[2], ez[2]];
  // The side of the ring that faces the eye.
  const middle = Math.atan2(toEye[around[1]], toEye[around[0]]);
  // Going on from the first axis to the second is clockwise for x and z, seen from their positive end.
  const direction = way * (axis === 1 ? -1 : 1);

  const project = (angle: number, off: number) => {
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    // Along the sides of a square with soft corners, so it lies on the cube.
    const out = (half + HOVER) / (c ** 8 + s ** 8) ** (1 / 8);
    const p: Point = [0, 0, 0];
    p[axis] = place + off;
    p[around[0]] = c * out;
    p[around[1]] = s * out;
    const [x, y, z] = seen(p);
    const near = (scale * distance) / (distance - z);
    return [cx + x * near, cy + y * near];
  };
  const from = middle - direction * REACH;
  const length = 2 * REACH * Math.max(0.12, grown);
  const head = 0.42;
  const outline = (start: number, end: number, tail: boolean) => {
    const at = (part: number) => from + direction * (start + (end - start) * part);
    const neck = Math.max(0, 1 - head / (end - start));
    const edge = (off: number) =>
      Array.from({ length: ARROW_STEPS + 1 }, (_, i) => project(at(tail ? (neck * i) / ARROW_STEPS : neck), off));
    const points = [...edge(wide), project(at(neck), wide + 0.24 * more), project(at(1), 0), project(at(neck), -wide - 0.24 * more), ...edge(-wide).reverse()];
    points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  };
  ctx.save();
  ctx.beginPath();
  outline(0, length, true);
  if (isHalf && grown > 0.6) outline(0, length - head * 0.9, false);
  ctx.lineJoin = 'round';
  ctx.lineWidth = scale * 0.11 * more;
  ctx.strokeStyle = 'rgb(8 10 14 / 0.85)';
  ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.restore();
}
