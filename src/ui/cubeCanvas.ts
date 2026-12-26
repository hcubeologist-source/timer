import { SPOTS } from '../core/cube3';
import { NORMALS } from '../core/cubeNet';
import type { Pose } from '../core/replay';

/** Degrees the cube is tipped forward and turned round. */
export interface CubeAngle {
  x: number;
  y: number;
}
export const FRONT_VIEW: CubeAngle = { x: -27, y: -33 };

type Ink = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Point = [number, number, number];

/** Colours for U, R, F, D, L and B. */
const COLOURS: Point[] = [[246, 247, 249], [230, 38, 40], [14, 186, 92], [255, 211, 20], [255, 124, 8], [30, 98, 246]];
/** The core, seen in the gaps, and the inside of a layer while it turns. */
const CORE: Point = [19, 21, 25];
const INSIDE: Point = [47, 51, 60];

/** From the upper left, well in front. */
const LIGHT: Point = [-0.42, -0.5, 0.76];
/** How far away the eye is, in small cubes. */
const DISTANCE = 11;
/** How many small cubes fit across the drawing. */
const WIDEST = 5.35;

/** How far the tiles stand out from the core. */
const RISE = 0.035;
/** Half the width of a tile where it meets the core, and at its top. Between them is a sloping edge. */
const FOOT = 0.473;
const TOP = 0.442;
/** How round the corners are, as a part of that half: at a corner of the cube, at its edge, and further in. */
const ROUND = { corner: 0.5, edge: 0.3, inner: 0.42 };

const AXES: Point[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The corners of a tile in order, each with the way on to the next one. */
const CORNERS = [[-1, -1, 1, 0], [1, -1, 0, 1], [1, 1, -1, 0], [-1, 1, 0, -1]];

const turned = ([x, y, z]: Point, axis: number, angle: number): Point => {
  if (angle === 0) return [x, y, z];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  if (axis === 0) return [x, y * c - z * s, y * s + z * c];
  if (axis === 1) return [x * c + z * s, y, z * c - x * s];
  return [x * c - y * s, x * s + y * c, z];
};

const mix = (colour: Point, strength: number) =>
  `rgb(${colour.map((c) => Math.round(strength <= 1 ? c * strength : c + (255 - c) * (strength - 1))).join(' ')})`;

/** Draws the cube around a point, `size` across at its widest. */
export function drawCube(ctx: Ink, pose: Pose, view: CubeAngle, cx: number, cy: number, size: number) {
  drawShadow(ctx, view, cx, cy, size);
  drawLayers(ctx, pose, view, cx, cy, size);
}

/** The cube without the shadow it stands in. */
export function drawLayers(
  ctx: Ink,
  { stickers, axis, angles }: Pose,
  view: CubeAngle,
  cx: number,
  cy: number,
  size: number,
) {
  const scale = size / WIDEST;
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const seen = (p: Point) => turned(turned(p, 1, spin), 0, tip);

  // Layers at the same angle move as one block. A block is a plain box, so drawing the blocks from the
  // far end of the axis to the near one puts everything in the right order.
  const blocks: { from: number; to: number; angle: number }[] = [];
  for (const layer of [-1, 0, 1]) {
    const angle = angles[layer + 1];
    const last = blocks.at(-1);
    if (last && last.angle === angle) last.to = layer + 0.5;
    else blocks.push({ from: layer - 0.5, to: layer + 0.5, angle });
  }
  const along: Point = [0, 0, 0];
  along[axis] = 1;
  const eye = seen(along)[2] * DISTANCE;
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
      const plane = isEnd ? (side > 0 ? to : -from) : 1.5;
      const isInside = plane !== 1.5;
      const [nx, ny, nz] = steps[across].map((n) => n * side);
      // Its front shows if the eye is above the plane it lies in.
      if (nz * DISTANCE <= plane) return;

      const [u, v] = [0, 1, 2].filter((i) => i !== across);
      const [[ux, uy, uz], [vx, vy, vz]] = [steps[u], steps[v]];
      /** Works out the place on paper of a point of this face. `rise` is its height above the tiles. */
      const aim = (a: number, b: number, rise: number) => {
        const height = plane + rise;
        const near = (scale * DISTANCE) / (DISTANCE - (a * uz + b * vz + height * nz));
        px = cx + (a * ux + b * vx + height * nx) * near;
        py = cy + (a * uy + b * vy + height * ny) * near;
      };
      let px = 0;
      let py = 0;
      const light = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
      const shade = 0.85 + 0.2 * Math.max(-0.3, light);

      // The core ends a little below the tiles, except where another layer goes on.
      const end = (value: number) => (Math.abs(value) === 1.5 ? value - Math.sign(value) * RISE : value);
      const [a0, a1] = u === axis ? [end(from), end(to)] : [RISE - 1.5, 1.5 - RISE];
      const [b0, b1] = v === axis ? [end(from), end(to)] : [RISE - 1.5, 1.5 - RISE];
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
          const outer = Number(ca === a) + Number(cb === b);
          const round = (outer === 2 ? ROUND.corner : outer === 1 ? ROUND.edge : ROUND.inner) * half;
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
        for (const a of [-1, 0, 1]) {
          for (const b of [-1, 0, 1]) {
            tile(a, b, TOP, 0);
            ctx.fill();
          }
        }
        return;
      }

      // Light falls across the whole face, brightest where it is nearest to the lamp.
      let [lit, unlit] = [[0, 0, Infinity], [0, 0, -Infinity]];
      for (const [a, b] of CORNERS) {
        aim(a * 1.5, b * 1.5, 0);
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
      for (let i = face * 9; i < face * 9 + 9; i++) {
        const { at } = SPOTS[i];
        if (!isEnd && (at[axis] < from || at[axis] > to)) continue;
        tile(at[u], at[v], FOOT, -RISE);
        ctx.fillStyle = mix(COLOURS[stickers[i]], shade * 0.62);
        ctx.fill();
        tile(at[u], at[v], TOP, 0);
        ctx.fillStyle = ink(stickers[i]);
        ctx.fill();
      }
    });
  }
}

/** A soft shadow on the ground, so the cube does not hang in the air. It is the same however the cube is turned. */
export function drawShadow(ctx: Ink, view: CubeAngle, cx: number, cy: number, size: number) {
  if (view.x >= -8) return;
  const scale = size / WIDEST;
  const tip = (view.x * Math.PI) / 180;
  const reach = 2.62 * scale;
  const [, y, z] = turned([0, 1.62, 0], 0, tip);
  ctx.save();
  ctx.translate(cx, cy + (y * scale * DISTANCE) / (DISTANCE - z));
  ctx.scale(1, Math.sin(-tip));
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, reach);
  for (let part = 0; part <= 1; part += 0.125) {
    fade.addColorStop(part, `rgb(0 0 0 / ${(0.4 * (0.5 + Math.cos(part * Math.PI) / 2)).toFixed(3)})`);
  }
  ctx.fillStyle = fade;
  ctx.fillRect(-reach, -reach, reach * 2, reach * 2);
  ctx.restore();
}
