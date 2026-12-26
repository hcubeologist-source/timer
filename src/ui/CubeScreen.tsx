import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { still, type Pose } from '../core/replay';
import { parseAlg, SOLVED, type Stickers } from '../core/cube3';
import { parseAlg4, SOLVED4, takes4 } from '../core/cube4';
import { parsePyraminx, PYRAMINX } from '../core/pyraminx';
import { parseSkewb, SKEWB } from '../core/skewb';
import { drawArrow, drawCube, FRONT_VIEW, FRONT_VIEW4, type Band, type CubeAngle, type CubeSize, type Ink } from './cubeCanvas';
import { drawPyraminx, drawPyraminxArrow, PYRAMINX_VIEW } from './pyraminxCanvas';
import { drawSkewb, drawSkewbArrow, SKEWB_VIEW } from './skewbCanvas';

const RESET_MS = 380;
/** Neither is the colour of a sticker, and the dark edge around them sets them apart from all of those. */
const ARROW_COLOURS = { on: '#ffffff', back: '#ff3d8b' };

/** Points out which layer to turn next. */
export interface Arrow {
  move: string;
  /** On with the solution, or back after a wrong turn. */
  tone: 'on' | 'back';
  /** How much of it is drawn, from 0 to 1. */
  grown: number;
}

export type Shape = CubeSize | 'pyraminx' | 'skewb';

/** How a puzzle is drawn. */
interface Look {
  /** The way it is seen at first. */
  view: CubeAngle;
  solved: Stickers;
  /** How many layers lie along an axis. */
  layers: number;
  draw(ctx: Ink, pose: Pose, view: CubeAngle, cx: number, cy: number, size: number): void;
  point(ctx: Ink, move: string, view: CubeAngle, cx: number, cy: number, size: number, colour: string, grown: number): void;
}

/** Half as wide as an arrow is over one layer, over two, and for the whole cube. */
const WIDTHS = { one: 0.21, two: 0.62, all: 0.42 };
function bandOf(move: string, size: 2 | 3): Band {
  const [{ axis, way, layer }] = parseAlg(move);
  if (layer === null) return { axis, way, place: 0, wide: WIDTHS.all };
  const isWide = /^[urfdlb]/.test(move);
  return { axis, way, place: isWide || size === 2 ? layer / 2 : layer, wide: isWide ? WIDTHS.two : WIDTHS.one };
}
/** The same on a 4x4, where any layers side by side can turn. */
function bandOf4(move: string): Band {
  const [turn] = parseAlg4(move);
  const { axis, way } = turn;
  const own = [0, 1, 2, 3].filter((layer) => takes4(turn, layer));
  if (own.length === 4) return { axis, way, place: 0, wide: 0.56 };
  return { axis, way, place: (own[0] + own.at(-1)!) / 2 - 1.5, wide: [0.23, 0.5, 0.86][own.length - 1] };
}
const cubeLook = (size: CubeSize): Look => ({
  view: size === 4 ? FRONT_VIEW4 : FRONT_VIEW,
  solved: size === 4 ? SOLVED4 : SOLVED,
  layers: size === 4 ? 4 : 3,
  draw: (ctx, pose, view, cx, cy, across) => drawCube(ctx, pose, view, cx, cy, across, size),
  point: (ctx, move, view, cx, cy, across, colour, grown) => {
    drawArrow(ctx, size === 4 ? bandOf4(move) : bandOf(move, size), move.endsWith('2'), view, cx, cy, across, colour, grown, size);
  },
});
const LOOKS: Record<Shape, Look> = {
  2: cubeLook(2),
  3: cubeLook(3),
  4: cubeLook(4),
  pyraminx: {
    view: PYRAMINX_VIEW,
    solved: PYRAMINX,
    layers: 3,
    draw: drawPyraminx,
    point: (ctx, move, ...rest) => drawPyraminxArrow(ctx, parsePyraminx(move)[0], ...rest),
  },
  skewb: {
    view: SKEWB_VIEW,
    solved: SKEWB,
    layers: 2,
    draw: drawSkewb,
    point: (ctx, move, ...rest) => drawSkewbArrow(ctx, parseSkewb(move)[0], move.endsWith('2'), ...rest),
  },
};

/** A canvas that keeps showing one puzzle. Changing the pose or the angle draws it again. */
export class CubeScreen {
  private pose: Pose;
  private angle: CubeAngle;
  private canvas: HTMLCanvasElement | null = null;
  private observer: ResizeObserver | null = null;
  private frame = 0;
  private arrow: Arrow | null = null;
  /** Kept, because asking the page on every frame would make it lay itself out again each time. */
  private size = { width: 0, height: 0 };

  constructor(private shape: Shape = 3) {
    this.pose = still(this.look.solved, this.look.layers);
    this.angle = { ...this.look.view };
  }

  private get look() {
    return LOOKS[this.shape];
  }

  attach = (canvas: HTMLCanvasElement | null) => {
    this.observer?.disconnect();
    this.canvas = canvas;
    if (!canvas) return;
    this.observer = new ResizeObserver(([{ contentRect }]) => {
      this.size = { width: contentRect.width, height: contentRect.height };
      this.draw();
    });
    this.observer.observe(canvas);
  };

  show(pose: Pose, arrow: Arrow | null = null) {
    this.pose = pose;
    this.arrow = arrow;
    this.draw();
  }

  /** Another puzzle, seen from its own front. */
  setShape(shape: Shape) {
    if (shape === this.shape) return;
    this.shape = shape;
    this.pose = still(this.look.solved, this.look.layers);
    this.angle = { ...this.look.view };
  }

  turn(dx: number, dy: number) {
    cancelAnimationFrame(this.frame);
    this.angle = {
      x: Math.max(-90, Math.min(90, this.angle.x - dy * 0.55)),
      y: this.angle.y + dx * 0.55,
    };
    this.draw();
  }

  /** Turns back to the usual side, the short way round. */
  resetAngle() {
    cancelAnimationFrame(this.frame);
    const { view } = this.look;
    const from = { x: this.angle.x, y: view.y + ((((this.angle.y - view.y + 180) % 360) + 360) % 360) - 180 };
    const began = performance.now();
    const step = (time: number) => {
      const left = (1 - Math.min(1, Math.max(0, time - began) / RESET_MS)) ** 3;
      this.angle = { x: view.x + (from.x - view.x) * left, y: view.y + (from.y - view.y) * left };
      this.draw();
      if (left > 0) this.frame = requestAnimationFrame(step);
    };
    this.frame = requestAnimationFrame(step);
  }

  private draw() {
    const { canvas } = this;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { width, height } = this.size;
    // At least twice as fine as the page, since slanted edges look ragged on an ordinary screen otherwise.
    const sharp = Math.max(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1);
    const [w, h] = [Math.round(width * sharp), Math.round(height * sharp)];
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    else ctx.clearRect(0, 0, w, h);
    const size = Math.min(w, h);
    this.look.draw(ctx, this.pose, this.angle, w / 2, h / 2, size);
    if (!this.arrow) return;
    const { move, tone, grown } = this.arrow;
    this.look.point(ctx, move, this.angle, w / 2, h / 2, size, ARROW_COLOURS[tone], grown);
  }
}

export function useCubeScreen(): CubeScreen {
  const screen = useRef<CubeScreen>(null);
  return (screen.current ??= new CubeScreen());
}

interface Props {
  screen: CubeScreen;
  label: string;
  className?: string;
}

/** The puzzle itself. Drag to look at the other sides, double-click to turn it back. */
export function CubeView({ screen, label, className = '' }: Props) {
  const drag = useRef<{ x: number; y: number } | null>(null);
  const ref = useCallback((canvas: HTMLCanvasElement | null) => screen.attach(canvas), [screen]);
  useEffect(() => () => screen.attach(null), [screen]);
  const onMove = (event: PointerEvent) => {
    if (!drag.current) return;
    screen.turn(event.clientX - drag.current.x, event.clientY - drag.current.y);
    drag.current = { x: event.clientX, y: event.clientY };
  };
  return (
    <canvas
      ref={ref}
      className={`cube-view ${className}`}
      role="img"
      aria-label={label}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={onMove}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => screen.resetAngle()}
    />
  );
}
