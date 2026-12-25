import { useEffect, useRef } from 'react';
import type { App } from '../app';
import { formatMs, formatSolve } from '../core/time';
import { useAppState, useEventSolves, useTimer } from './useApp';

/** Phones and tablets, where there is usually no keyboard to mention. */
const TOUCH_ONLY = matchMedia('(hover: none) and (pointer: coarse)').matches;

/** The big number and the line under it. Used by the page and by the pop-out. */
export function TimerFace({ app }: { app: App }) {
  const digits = useRef<HTMLDivElement>(null);
  const { phase, startedAt, owner } = useTimer(app);
  const { fourKeys, loaded } = useAppState(app);
  const latest = useEventSolves(app).at(0);

  useEffect(() => {
    const element = digits.current;
    if (!element || phase !== 'running' || startedAt === null) return;
    // Written straight to the page, because redrawing React sixty times a second is wasteful. Frames
    // come from the window this copy is in, so the pop-out keeps moving when the main tab is hidden.
    const view = element.ownerDocument.defaultView ?? window;
    let frame = 0;
    const draw = () => {
      element.textContent = formatMs(performance.now() - startedAt);
      frame = view.requestAnimationFrame(draw);
    };
    draw();
    return () => view.cancelAnimationFrame(frame);
  }, [phase, startedAt]);

  const resting = phase === 'holding' || phase === 'ready' ? '0.00' : latest ? formatSolve(latest) : '0.00';
  const hint = {
    idle: fourKeys
      ? `Hold Space, or ${fourKeys.map((key) => key.label).join(' ')} together`
      : TOUCH_ONLY
        ? 'Touch and hold here'
        : 'Hold Space to start',
    holding: 'Keep holding',
    ready: 'Let go to start',
    running: owner === 'smart-cube' ? 'Stops when the cube is solved' : 'Solving',
  }[phase];

  return (
    <div className="face" data-phase={phase} data-touch-start>
      {/* The key gives React a fresh element after a solve, since the text was changed behind its back. */}
      <div className="digits" ref={digits} key={phase === 'running' ? 'running' : 'resting'}>
        {phase === 'running' ? null : loaded ? resting : ''}
      </div>
      <p className="hint" role="status">
        {hint}
      </p>
    </div>
  );
}
