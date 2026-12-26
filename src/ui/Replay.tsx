import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { App } from '../app';
import { applyAlg, applyTurn, HOLDS, SOLVED } from '../core/cube3';
import { eventInfo } from '../core/events';
import { isRotation, writeMoves, type Word } from '../core/recording';
import { formatSolve } from '../core/score';
import { METHODS, replayOf, splitsOf, type Splits } from '../core/steps';
import { formatMs } from '../core/time';
import type { Solve } from '../core/types';
import { Segments } from './Controls';
import { CubeView, useCubeScreen } from './CubeScreen';
import { Icon } from './Icon';
import { StepBar } from './StepBar';
import { formatDate } from './charts';
import { useAppState, useCopy } from './useApp';
import { canSaveVideo, recordVideo, type Shape } from './video';

const FACE_NAMES = ['white', 'red', 'green', 'yellow', 'orange', 'blue'];
const SPEEDS = [[0.25, '¼×'], [0.5, '½×'], [1, '1×'], [2, '2×']] as const;
/** A moment to see the scrambled cube before the first turn. */
const LEAD_MS = 500;

/** The method chosen in Settings, or null to recognise it from each solve. */
export const chosenMethod = (method: 'auto' | Splits['method']) => (method === 'auto' ? null : method);

/** Plays a recorded solve on a cube, next to what it was made of. */
export function Replay({ app, solve, autoPlay }: { app: App; solve: Solve; autoPlay: boolean }) {
  const { settings } = useAppState(app);
  const splits = splitsOf(solve, chosenMethod(settings.method));
  const replay = useMemo(() => replayOf(solve, splits), [solve, splits]);
  if (!replay) return null;
  return <Player app={app} solve={solve} splits={splits} replay={replay} autoPlay={autoPlay} key={splits?.method} />;
}

interface PlayerProps {
  app: App;
  solve: Solve;
  splits: Splits | null;
  replay: NonNullable<ReturnType<typeof replayOf>>;
  autoPlay: boolean;
}

function Player({ app, solve, splits, replay, autoPlay }: PlayerProps) {
  const { timeline, moves } = replay;
  const length = moves.at(-1)!.at;
  const screen = useCubeScreen();
  const clock = useRef<HTMLElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const time = useRef(autoPlay ? -LEAD_MS : 0);
  const [playing, setPlaying] = useState(autoPlay);
  const [speed, setSpeed] = useState(1);
  /** Moves finished so far, or null while the replay waits at the beginning. */
  const [done, setDone] = useState<number | null>(autoPlay ? 0 : null);

  // Written straight to the page: redrawing the table on every frame would be wasteful.
  const show = useCallback(
    (at: number) => {
      time.current = at;
      screen.show(timeline.at(at));
      const shown = Math.max(0, Math.min(length, at));
      if (clock.current) clock.current.textContent = formatMs(shown);
      track.current?.style.setProperty('--at', `${(shown / length) * 100}%`);
      track.current?.setAttribute('aria-valuenow', String(Math.round(shown)));
      track.current?.setAttribute('aria-valuetext', `${formatMs(shown)} seconds`);
    },
    [screen, timeline, length],
  );

  useEffect(() => {
    show(time.current);
    if (!playing) return;
    let last = performance.now();
    let frame = requestAnimationFrame(function draw() {
      const now = performance.now();
      const at = Math.min(length, time.current + (now - last) * speed);
      last = now;
      show(at);
      setDone(timeline.movesDone(at));
      if (at >= length) setPlaying(false);
      else frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, show, timeline, length]);

  const seek = useCallback(
    (at: number) => {
      const to = Math.max(0, Math.min(length, at));
      show(to);
      setDone(to === 0 ? null : timeline.movesDone(to));
    },
    [show, timeline, length],
  );
  const toggle = useCallback(() => {
    if (time.current >= length) time.current = -LEAD_MS;
    setPlaying((now) => !now);
  }, [length]);
  const step = useCallback(
    (by: 1 | -1) => {
      setPlaying(false);
      const at = timeline.movesDone(time.current);
      if (by > 0) seek(moves[Math.min(moves.length - 1, at)].at);
      else seek(at < 2 ? 0 : moves[at - 2].at);
    },
    [moves, seek, timeline],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || target.closest('input, textarea, select')) return;
      if (event.key === ' ' && target.closest('button')) return; // already presses it
      const action = { ' ': toggle, ArrowRight: () => step(1), ArrowLeft: () => step(-1) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle, step]);

  const drag = (event: PointerEvent<HTMLDivElement>) => {
    if (event.type === 'pointerdown') event.currentTarget.setPointerCapture(event.pointerId);
    else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setPlaying(false);
    const box = event.currentTarget.getBoundingClientRect();
    seek(((event.clientX - box.left) / box.width) * length);
  };

  const turned = done === null ? Infinity : done === 0 ? 0 : moves[done - 1].done;
  const turnCount = splits?.turns ?? writeMoves(moves.filter((move) => !isRotation(move))).length;
  const pause = splits?.steps.reduce((sum, s) => sum + s.pause, 0);

  return (
    <div className="replay">
      <div className="stage">
        <CubeView screen={screen} label="The solve, played back" />
        <p className="replay-clock">
          <b ref={clock}>{formatMs(0)}</b>
        </p>
      </div>

      <div className="breakdown">
        <header>
          <dl className="facts">
            <Fact label="Turns" value={String(turnCount)} />
            <Fact label="Turns a second" value={(turnCount / (length / 1000)).toFixed(1)} />
            {pause !== undefined && <Fact label="Looking" value={formatMs(pause)} />}
            {solve.inspection !== undefined && <Fact label="Inspection" value={formatMs(solve.inspection, 1)} />}
          </dl>
          <label className="method">
            <span className="hidden">Solving method</span>
            <select value={app.settings.method} onChange={(e) => app.change({ method: e.target.value as typeof app.settings.method })}>
              <option value="auto">{splits && app.settings.method === 'auto' ? `${METHODS[splits.method]}, recognised` : 'Recognise the method'}</option>
              {Object.entries(METHODS).map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </header>
        <table className="step-table">
          <thead>
            <tr>
              <th scope="col">Step</th>
              <th scope="col">Moves</th>
              <th scope="col" className="looking">Looking</th>
              <th scope="col">Time</th>
            </tr>
          </thead>
          <tbody>
            {(splits?.steps ?? [{ id: 'all', name: 'Solve', part: 0, from: 0, to: length, start: 0, end: Infinity, pause: 0, turns: 0, detail: undefined, colours: undefined }]).map((row) => {
              const words = writeMoves(moves.filter((move) => move.done > row.start && move.done <= row.end));
              const isNow = done !== null && turned >= row.start && turned < row.end;
              const begin = (word: Word) => word.half ?? word.done;
              const stateOf = (word: Word, next?: Word) => {
                if (turned < begin(word)) return 'next';
                return turned < (next ? begin(next) : row.end + 1) && turned <= row.end ? 'now' : 'done';
              };
              const jump = () => {
                setPlaying(false);
                seek(row.from);
              };
              return (
                <tr key={row.id} data-now={isNow} data-part={splits ? row.part : undefined} onClick={jump}>
                  <th scope="row">
                    <button onClick={jump} title={`Go to ${row.name}`}>
                      {row.name}
                    </button>
                    {row.colours && row.turns > 0 && (
                      <span className="piece" role="img" aria-label={row.colours.map((face) => FACE_NAMES[face]).join(' and ')}>
                        {row.colours.map((face) => <i key={face} data-face={'URFDLB'[face]} />)}
                      </span>
                    )}
                    {row.detail && <small>{row.detail}</small>}
                  </th>
                  <td className="words">
                    {words.map((word, i) => (
                      <span
                        key={i}
                        data-state={stateOf(word, words[i + 1])}
                        onClick={(event) => {
                          event.stopPropagation();
                          setPlaying(false);
                          seek(word.to);
                        }}
                      >
                        {word.half !== undefined && turned >= word.half && turned < word.done ? <><i>{word.text[0]}</i>{word.text.slice(1)}</> : word.text}
                      </span>
                    ))}
                  </td>
                  <td className="muted looking">{row.pause > 0 ? formatMs(row.pause) : ''}</td>
                  <td>{row.to > row.from ? formatMs(row.to - row.from) : '–'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!splits && (
          <p className="muted">
            This solve does not follow {app.settings.method === 'auto' ? 'a method that can be recognised' : METHODS[app.settings.method]}, so it has no steps.
          </p>
        )}
      </div>

      <div className="player" role="group" aria-label="Playback">
        <button className="primary play" onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : 'Play'}
        </button>
        <button className="icon-button" onClick={() => step(-1)} aria-label="Back one move" title="Back one move">
          <Icon name="back" />
        </button>
        <button className="icon-button" onClick={() => step(1)} aria-label="Forward one move" title="Forward one move">
          <Icon name="forward" />
        </button>
        <div
          className="track"
          ref={track}
          role="slider"
          tabIndex={0}
          aria-label="Position in the solve"
          aria-valuemin={0}
          aria-valuemax={Math.round(length)}
          style={{ '--at': '0%' } as CSSProperties}
          onPointerDown={drag}
          onPointerMove={drag}
        >
          {splits ? <StepBar splits={splits} ticks={moves.filter((move) => !isRotation(move)).map(({ at }) => at)} /> : <span className="step-bar plain" />}
          <span className="playhead" />
        </div>
        <Segments label="Speed" options={SPEEDS} value={speed as (typeof SPEEDS)[number][0]} onChange={setSpeed} />
      </div>
      <Export solve={solve} splits={splits} replay={replay} length={length} />
    </div>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

/** The solve as text that can be pasted into any cube site: scramble, how to hold it, then the moves by step. */
function writeOut(solve: Solve, splits: Splits | null, { moves }: PlayerProps['replay']): string {
  let hold: string | undefined;
  try {
    const scrambled = applyAlg(SOLVED, solve.scramble);
    // Scrambling in another hold than the usual one means turning the cube first gives the same moves.
    hold = HOLDS.find(({ turns }) => {
      const end = [...turns, ...moves].reduce(applyTurn, scrambled);
      return end.every((colour, i) => colour === end[Math.floor(i / 9) * 9]);
    })?.name;
  } catch {
    // An unusual scramble, or none. The moves are still worth having.
  }
  const lines = splits
    ? splits.steps.flatMap((step) => {
        const words = writeMoves(moves.filter((move) => move.done > step.start && move.done <= step.end));
        const name = !step.detail || step.detail === 'Skipped' ? step.name : step.detail.startsWith(step.name) ? step.detail : `${step.name}, ${step.detail}`;
        return words.length > 0 ? [`${words.map(({ text }) => text).join(' ')} // ${name} ${formatMs(step.to - step.from)}`] : [];
      })
    : [writeMoves(moves).map(({ text }) => text).join(' ')];
  return [
    `${formatSolve(solve)}, ${eventInfo(solve.event).name}`,
    ...(hold === undefined ? [] : ['', solve.scramble, '', ...(hold ? [`${hold} // inspection`] : [])]),
    ...lines,
  ].join('\n');
}

function Export({ solve, splits, replay, length }: Omit<PlayerProps, 'app' | 'autoPlay'> & { length: number }) {
  const [shape, setShape] = useState<Shape>('square');
  const [progress, setProgress] = useState<number | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, copy] = useCopy();
  const work = useRef<AbortController>(undefined);
  useEffect(() => () => work.current?.abort(), []);
  const title = `${eventInfo(solve.event).name}, ${formatDate(solve.at)}`;

  const save = async () => {
    work.current = new AbortController();
    setFailed(false);
    setProgress(0);
    try {
      const film = { timeline: replay.timeline, moves: replay.moves, splits, ms: length, result: formatSolve(solve), title };
      const video = await recordVideo(film, shape, work.current.signal, setProgress);
      if (!video) return;
      const url = URL.createObjectURL(video.blob);
      const name = `${eventInfo(solve.event).name} ${formatSolve(solve)}`.replace(/[^\w.]+/g, '-');
      Object.assign(document.createElement('a'), { href: url, download: `${name}.${video.extension}` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (error) {
      console.error(error);
      setFailed(true);
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="export">
      {canSaveVideo() &&
        (progress === null ? (
          <>
            <Segments label="Video shape" options={[['square', 'Square'], ['tall', 'Tall']] as const} value={shape} onChange={setShape} />
            <button onClick={() => void save()}>
              <Icon name="video" /> Save as video
            </button>
          </>
        ) : (
          <>
            <progress value={progress} aria-label="Making the video" />
            <span role="status">Filming, {Math.ceil((1 - progress) * ((length + 2500) / 1000))} s left. Keep this tab open.</span>
            <button onClick={() => work.current?.abort()}>Cancel</button>
          </>
        ))}
      {failed && <span className="error">The video could not be made in this browser.</span>}
      <button onClick={() => copy(writeOut(solve, splits, replay))}>
        <Icon name={copied ? 'check' : 'copy'} /> {copied ? 'Copied' : 'Copy moves'}
      </button>
    </div>
  );
}
