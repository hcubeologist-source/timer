import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { still, type Pose } from '../core/replay';
import { SOLVED, type LayerTurn } from '../core/cube3';
import { drawArrow, drawCube, FRONT_VIEW, type CubeAngle, type CubeSize } from './cubeCanvas';

const RESET_MS = 380;
/** Neither is the colour of a sticker, and the dark edge around them sets them apart from all of those. */
const ARROW_COLOURS = { on: '#ffffff', back: '#ff3d8b' };

/** Points out which layer to turn next. */
export interface Arrow {
  turn: LayerTurn;
  isHalf: boolean;
  /** On with the solution, or back after a wrong turn. */
  tone: 'on' | 'back';
  /** How much of it is drawn, from 0 to 1. */
  grown: number;
}

/** A canvas that keeps showing one cube. Changing the pose or the angle draws it again. */
export class CubeScreen {
  private pose: Pose = still(SOLVED);
  private angle: CubeAngle = { ...FRONT_VIEW };
  private canvas: HTMLCanvasElement | null = null;
  private observer: ResizeObserver | null = null;
  private frame = 0;
  private arrow: Arrow | null = null;
  /** Kept, because asking the page on every frame would make it lay itself out again each time. */
  private size = { width: 0, height: 0 };

  constructor(private cube: CubeSize = 3) {}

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

  setCube(cube: CubeSize) {
    this.cube = cube;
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
    const from = { x: this.angle.x, y: FRONT_VIEW.y + ((((this.angle.y - FRONT_VIEW.y + 180) % 360) + 360) % 360) - 180 };
    const began = performance.now();
    const step = (time: number) => {
      const left = (1 - Math.min(1, Math.max(0, time - began) / RESET_MS)) ** 3;
      this.angle = { x: FRONT_VIEW.x + (from.x - FRONT_VIEW.x) * left, y: FRONT_VIEW.y + (from.y - FRONT_VIEW.y) * left };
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
    drawCube(ctx, this.pose, this.angle, w / 2, h / 2, size, this.cube);
    if (!this.arrow) return;
    const { turn, isHalf, tone, grown } = this.arrow;
    drawArrow(ctx, turn, isHalf, this.angle, w / 2, h / 2, size, ARROW_COLOURS[tone], grown, this.cube);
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

/** The cube itself. Drag to look at the other sides, double-click to turn it back. */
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
