import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import type { App } from '../app';
import { eventInfo } from '../core/events';
import { formatSolve } from '../core/score';
import { formatMs } from '../core/time';
import { typedHint } from '../core/typed';
import { Insight } from './SolveBar';
import { useAppState, useCubeGuide, useSession, useTimer } from './useApp';

/** Phones and tablets, where there is usually no keyboard to mention. */
const TOUCH_ONLY = matchMedia('(hover: none) and (pointer: coarse)').matches;

const DECIMALS = { full: 2, tenths: 1, seconds: 0, hidden: 0 };

function inspectionText(elapsed: number): string {
  if (elapsed >= 17_000) return 'DNF';
  if (elapsed >= 15_000) return '+2';
  return String(Math.ceil((15_000 - elapsed) / 1000));
}

const chars = (text: string) => ({ '--chars': Math.max(5, text.length) }) as CSSProperties;

/** The big number and the line under it, or a field to type into. Used by the page and by the pop-out. */
export function TimerFace({ app }: { app: App }) {
  const { settings, event } = useAppState(app);
  const typing = settings.entry === 'typing' || eventInfo(event).kind === 'moves';
  return typing ? <TypingFace app={app} key={event} /> : <Clock app={app} />;
}

function Clock({ app }: { app: App }) {
  const digits = useRef<HTMLDivElement>(null);
  const { phase, startedAt, inspectionAt, owner } = useTimer(app);
  const { settings, loaded, cleared, event } = useAppState(app);
  const { solves } = useSession(app);
  const guide = useCubeGuide(app);
  const { running, fourKeys } = settings;
  const latest = solves.at(-1);
  const counting = phase === 'running' || inspectionAt !== null;

  useEffect(() => {
    const element = digits.current;
    if (!element || !counting) return;
    // Written straight to the page, because redrawing React sixty times a second is wasteful. Frames
    // come from the window this copy is in, so the pop-out keeps moving when the main tab is hidden.
    const view = element.ownerDocument.defaultView ?? window;
    let frame = 0;
    const draw = () => {
      const now = performance.now();
      const text =
        startedAt !== null
          ? running === 'hidden' ? 'Solve' : formatMs(now - startedAt, DECIMALS[running])
          : inspectionText(now - inspectionAt!);
      if (element.textContent !== text) {
        element.textContent = text;
        const chars = String(Math.max(5, text.length));
        if (element.style.getPropertyValue('--chars') !== chars) element.style.setProperty('--chars', chars);
      }
      if (inspectionAt !== null) {
        const elapsed = now - inspectionAt;
        element.dataset.urgency = elapsed >= 12_000 ? 'high' : elapsed >= 8000 ? 'some' : 'none';
      }
      frame = view.requestAnimationFrame(draw);
    };
    draw();
    return () => view.cancelAnimationFrame(frame);
  }, [counting, startedAt, inspectionAt, running]);

  const resting =
    phase === 'holding' || phase === 'ready' || cleared || !latest ? '0.00' : formatSolve(latest);

  const hint = () => {
    if (guide?.reconnecting) return 'Lost the cube. Turn a face while it reconnects';
    if (phase === 'holding') return 'Keep holding';
    if (phase === 'ready') return 'Let go to start';
    if (phase === 'running') return owner === 'smart-cube' ? 'Stops when the cube is solved' : '';
    if (guide) {
      if (guide.stage === 'scrambled') return 'Your first turn starts the clock';
      if (guide.stage === 'unsolved') return 'Solve your cube to begin';
      return guide.done === 0 && !guide.half && !guide.ahead && guide.undo.length === 0 ? 'Do the scramble on your cube' : 'Keep scrambling';
    }
    const inspects = settings.inspection && eventInfo(event).inspection && phase === 'idle';
    const start = inspects ? 'start inspection' : 'start';
    if (fourKeys && !TOUCH_ONLY) return `Hold ${fourKeys.map((key) => key.label).join(' ')} or Space to ${start}`;
    const press = inspects ? 'Press' : 'Hold';
    return TOUCH_ONLY ? `${press === 'Press' ? 'Touch' : 'Touch and hold'} to ${start}` : `${press} Space to ${start}`;
  };

  return (
    <div className="face" data-phase={phase} data-with-help={guide !== null && !guide.reconnecting} data-touch-start>
      {/* The key gives React a fresh element after a solve, since the text was changed behind its back. */}
      <div className="digits" ref={digits} style={chars(resting)} key={counting ? 'counting' : 'resting'}>
        {counting ? null : loaded ? resting : ''}
      </div>
      <p className="insight">{phase === 'idle' && loaded && !cleared && latest && <Insight app={app} />}</p>
      <p className="hint" role="status">
        {hint()}
      </p>
      <CubeHelp app={app} />
    </div>
  );
}

/** Ways out for when the cube has lost count of its own turns. */
function CubeHelp({ app }: { app: App }) {
  const guide = useCubeGuide(app);
  const { phase, owner } = useTimer(app);
  if (!guide || guide.reconnecting) return null;
  // The box stays when it is empty, so the time does not jump when a button appears.
  return (
    <div className="cube-help">
      {guide.stage === 'unsolved' && phase === 'idle' && (
        <>
          <button onClick={() => app.devices.markCubeSolved()}>It is solved</button>
          <button onClick={() => app.devices.tracker.arm()}>Time it from here</button>
        </>
      )}
      {phase === 'running' && owner === 'smart-cube' && (
        <button className="quiet late" onClick={() => app.devices.markCubeSolved()}>
          Solved, but still running?
        </button>
      )}
    </div>
  );
}

function TypingFace({ app }: { app: App }) {
  const { event } = useAppState(app);
  const [text, setText] = useState('');
  const [wrong, setWrong] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const { kind } = eventInfo(event);
  useEffect(() => input.current?.focus(), []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() === '') return;
    const saved = app.addTyped(text);
    setWrong(!saved);
    if (saved) setText('');
  };

  return (
    <form className="face typing" onSubmit={submit}>
      <input
        ref={input}
        className="digits"
        style={chars(text || '00.00')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setWrong(false);
        }}
        placeholder={{ time: '0.00', moves: '0', multi: '0/0' }[kind]}
        aria-label="Result"
        aria-invalid={wrong}
        inputMode={kind === 'multi' ? 'text' : 'decimal'}
        autoComplete="off"
        spellCheck={false}
        enterKeyHint="done"
      />
      <p className="hint" role="status">
        {wrong ? `That is not a result. Try ${typedHint(event)}, or DNF.` : `${typedHint(event)}, then Enter`}
      </p>
    </form>
  );
}
