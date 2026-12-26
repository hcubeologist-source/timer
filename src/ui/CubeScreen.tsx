import { useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { still, type Pose } from '../core/replay';
import { SOLVED } from '../core/cube3';
import { drawCube, FRONT_VIEW, type CubeAngle } from './cubeCanvas';

/** A canvas that keeps showing one cube. Changing the pose or the angle draws it again. */
export class CubeScreen {
  private pose: Pose = still(SOLVED);
  private angle: CubeAngle = { ...FRONT_VIEW };
  private canvas: HTMLCanvasElement | null = null;
  private observer: ResizeObserver | null = null;

  attach = (canvas: HTMLCanvasElement | null) => {
    this.observer?.disconnect();
    this.canvas = canvas;
    if (!canvas) return;
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(canvas);
  };

  show(pose: Pose) {
    this.pose = pose;
    this.draw();
  }

  turn(dx: number, dy: number) {
    this.angle = {
      x: Math.max(-90, Math.min(90, this.angle.x - dy * 0.55)),
      y: this.angle.y + dx * 0.55,
    };
    this.draw();
  }

  resetAngle() {
    this.angle = { ...FRONT_VIEW };
    this.draw();
  }

  private draw() {
    const { canvas } = this;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const { clientWidth: width, clientHeight: height } = canvas;
    // At least twice as fine as the page, since slanted edges look ragged on an ordinary screen otherwise.
    const sharp = Math.max(2, canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1);
    const [w, h] = [Math.round(width * sharp), Math.round(height * sharp)];
    if (w === 0 || h === 0) return;
    if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
    else ctx.clearRect(0, 0, w, h);
    drawCube(ctx, this.pose, this.angle, w / 2, h / 2, Math.min(w, h));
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
