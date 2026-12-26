import { SPOTS } from '../core/cube3';
import { NORMALS } from '../core/cubeNet';
import type { Pose } from '../core/replay';

/** Degrees the cube is tipped forward and turned round. */
export interface CubeAngle {
  x: number;
  y: number;
}
export const FRONT_VIEW: CubeAngle = { x: -27, y: -33 };

type Point = [number, number, number];

/** Sticker colours for U, R, F, D, L and B. */
const COLOURS: Point[] = [[246, 247, 249], [226, 40, 36], [16, 182, 88], [255, 212, 24], [255, 126, 10], [34, 100, 240]];
const PLASTIC: Point = [17, 18, 21];

/** From the upper left, a little in front. */
const LIGHT: Point = [-0.18, -0.74, 0.65];
/** How far away the eye is, in small cubes. */
const DISTANCE = 11;

const turned = ([x, y, z]: Point, axis: number, angle: number): Point => {
  if (angle === 0) return [x, y, z];
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  if (axis === 0) return [x, y * c - z * s, y * s + z * c];
  if (axis === 1) return [x * c + z * s, y, z * c - x * s];
  return [x * c - y * s, x * s + y * c, z];
};

/** Draws the cube around a point, `size` across at its widest. */
export function drawCube(
  ctx: CanvasRenderingContext2D,
  { stickers, axis, angles }: Pose,
  view: CubeAngle,
  cx: number,
  cy: number,
  size: number,
) {
  const scale = size / 5.35;
  const [tip, spin] = [(view.x * Math.PI) / 180, (view.y * Math.PI) / 180];
  const seen = (p: Point) => turned(turned(p, 1, spin), 0, tip);
  const onPaper = ([x, y, z]: Point): [number, number] => {
    const near = (scale * DISTANCE) / (DISTANCE - z);
    return [cx + x * near, cy + y * near];
  };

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
    const put = (p: Point) => seen(turned(p, axis, angle));
    NORMALS.forEach((normal, face) => {
      const isEnd = normal[axis] !== 0;
      const plane = isEnd ? (normal[axis] > 0 ? to : from) : 1.5;
      const middle = normal.map((n, i) => (isEnd ? (i === axis ? plane : 0) : n * plane)) as Point;
      if (!isEnd) middle[axis] = (from + to) / 2;
      const [mx, my, mz] = put(middle);
      const facing = put(normal as unknown as Point);
      if (-facing[0] * mx - facing[1] * my + facing[2] * (DISTANCE - mz) <= 0) return;

      const [u, v] = [0, 1, 2].filter((i) => normal[i] === 0);
      const reach = (i: number) => (i === axis ? (to - from) / 2 : 1.5);
      const corner = (centre: Point, a: number, b: number): Point => {
        const p: Point = [...centre];
        p[u] += a;
        p[v] += b;
        return p;
      };
      const lit = Math.max(0, facing[0] * LIGHT[0] + facing[1] * LIGHT[1] + facing[2] * LIGHT[2]);
      const shade = 0.8 + 0.28 * lit;
      const ink = (colour: Point) => `rgb(${colour.map((c) => Math.round(Math.min(255, c * shade))).join(' ')})`;

      const [ru, rv] = [reach(u), reach(v)];
      const outline = [[-ru, -rv], [ru, -rv], [ru, rv], [-ru, rv]].map(([a, b]) => onPaper(put(corner(middle, a, b))));
      ctx.beginPath();
      outline.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = ink(PLASTIC);
      ctx.fill();
      // A hair of overlap hides the seam between two faces of the same block.
      ctx.strokeStyle = ink(PLASTIC);
      ctx.lineWidth = scale * 0.03;
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (isEnd && Math.abs(plane) !== 1.5) return; // the inside, bare while a layer turns

      for (let i = face * 9; i < face * 9 + 9; i++) {
        const { at } = SPOTS[i];
        if (!isEnd && (at[axis] < from || at[axis] > to)) continue;
        const centre = at.map((n, k) => n + normal[k] * 0.5) as Point;
        const [half, round] = [0.455, 0.3];
        ctx.beginPath();
        const at4 = (a: number, b: number) => onPaper(put(corner(centre, a * half, b * half)));
        for (const [a, b, da, db] of [[-1, -1, 1, 0], [1, -1, 0, 1], [1, 1, -1, 0], [-1, 1, 0, -1]]) {
          // Round the corner, from the side that leads to it to the side it leads to.
          const [ix, iy] = at4(a - db * round, b + da * round);
          const [px, py] = at4(a, b);
          const [ox, oy] = at4(a + da * round, b + db * round);
          if (a === -1 && b === -1) ctx.moveTo(ix, iy);
          else ctx.lineTo(ix, iy);
          ctx.quadraticCurveTo(px, py, ox, oy);
        }
        ctx.closePath();
        ctx.fillStyle = ink(COLOURS[stickers[i]]);
        ctx.fill();
      }

      const sheen = ctx.createLinearGradient(...outline[0], ...outline[2]);
      sheen.addColorStop(0, 'rgb(255 255 255 / 0.13)');
      sheen.addColorStop(0.55, 'rgb(255 255 255 / 0)');
      sheen.addColorStop(1, 'rgb(0 0 0 / 0.1)');
      ctx.beginPath();
      outline.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.fillStyle = sheen;
      ctx.fill();
    });
  }
}
