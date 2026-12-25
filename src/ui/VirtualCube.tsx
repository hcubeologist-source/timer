import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { App } from '../app';

const FACES = 'URFDLB';
/** The way each face points: right, down, and towards the viewer. */
const NORMALS = [[0, -1, 0], [1, 0, 0], [0, 0, 1], [0, 1, 0], [-1, 0, 0], [0, 0, -1]];
const FACING = ['rotateX(90deg)', 'rotateY(90deg)', '', 'rotateX(-90deg)', 'rotateY(-90deg)', 'rotateY(180deg)'];

/** Where each of the 54 stickers sits, in the order the cube reports them: each face row by row. */
const STICKERS = Array.from({ length: 54 }, (_, i) => {
  const face = Math.floor(i / 9);
  const row = Math.floor((i % 9) / 3) - 1;
  const column = (i % 3) - 1;
  const position = [
    [column, -1, row], [1, row, -column], [column, row, 1],
    [column, 1, -row], [-1, row, column], [-column, row, -1],
  ][face];
  const place = `translate3d(${position.map((n) => `calc(${n} * var(--s))`).join(',')}) ${FACING[face]} translateZ(calc(var(--s) / 2))`;
  return { position, place };
});

const TURN_MS = 110;

/** A cube on screen that copies every turn of the real one. Drag it to look at the other sides. */
export function VirtualCube({ app }: { app: App }) {
  const stickers = useRef<(HTMLDivElement | null)[]>([]);
  const [view, setView] = useState({ x: -26, y: -32 });
  const drag = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const paint = () => {
      const { facelets } = app.devices.tracker;
      stickers.current.forEach((sticker, i) => sticker && (sticker.dataset.face = facelets[i]));
    };
    paint();
    return app.devices.watchCube((change) => {
      paint();
      if (change.type === 'sync') return;
      // The stickers already show the result, so each one starts from where it came from and moves in.
      const normal = NORMALS[FACES.indexOf(change.move[0])];
      const from = change.move.endsWith("'") ? 90 : -90;
      STICKERS.forEach(({ position, place }, i) => {
        const inLayer = position.reduce((sum, n, axis) => sum + n * normal[axis], 0) === 1;
        const sticker = stickers.current[i];
        sticker?.getAnimations().forEach((animation) => animation.cancel());
        if (!inLayer) return;
        const at = (degrees: number) => ({ transform: `rotate3d(${normal.join(',')},${degrees}deg) ${place}` });
        sticker?.animate([at(from), at(0)], { duration: TURN_MS, easing: 'ease-out' });
      });
    });
  }, [app]);

  const move = (event: PointerEvent) => {
    if (!drag.current) return;
    const { x, y } = drag.current;
    drag.current = { x: event.clientX, y: event.clientY };
    setView((v) => ({
      x: Math.max(-90, Math.min(90, v.x - (event.clientY - y) * 0.6)),
      y: v.y + (event.clientX - x) * 0.6,
    }));
  };

  return (
    <div
      className="virtual-cube"
      role="img"
      aria-label="Your smart cube right now"
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerMove={move}
      onPointerUp={() => (drag.current = null)}
      onDoubleClick={() => setView({ x: -26, y: -32 })}
    >
      <div className="cube-body" style={{ transform: `rotateX(${view.x}deg) rotateY(${view.y}deg)` }}>
        {STICKERS.map(({ place }, i) => (
          <div key={i} className="sticker" style={{ transform: place }} ref={(el) => void (stickers.current[i] = el)} />
        ))}
      </div>
    </div>
  );
}
