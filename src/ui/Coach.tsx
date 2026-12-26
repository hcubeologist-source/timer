import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { App } from '../app';
import { askCoach } from '../coach/ask';
import { choices, choose, type Choices } from '../coach/choices';
import { compare } from '../coach/compare';
import { countTurns } from '../coach/cube';
import type { Lesson } from '../coach/lesson';
import type { Plan, PlanStep, Question, Style } from '../coach/plan';
import { basics, isCoachEvent, LEVELS, levelOf, OPTIONAL, SETS, type CoachEvent, type SetId } from '../coach/sets';
import { FEW_WRONG, Tutor, type Shown } from '../coach/tutor';
import { caseNameOf, COLOURS, describe, hintFor, reasonOf, titleOf } from '../coach/words';
import { speak } from '../core/calls';
import { count } from '../core/count';
import { HOLDS, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { eventInfo } from '../core/events';
import { formatSolve } from '../core/score';
import { splitsOf } from '../core/steps';
import { IconButton, Switch } from './Controls';
import { EventIcon, Icon } from './Icon';
import { LessonCube } from './LessonCube';
import { ConnectButton } from './Mode';
import { Scramble } from './Scramble';
import { useAppState, useCubePresence, useDevicePart } from './useApp';

const useChoices = () => useSyncExternalStore(choices.subscribe, choices.get);
/** Between two moves while the solution plays, in milliseconds. */
const PLAY_MS = 850;

const STYLES: Record<Style, string> = { easy: 'Easiest', short: 'Fewest turns', next: 'Next level' };
const list = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);

/** Teaches how to solve the scramble on screen. */
export function CoachView({ app }: { app: App }) {
  const { event } = useAppState(app);
  if (isCoachEvent(event)) return <Coach app={app} event={event} key={event} />;
  return (
    <div className="empty coach-empty">
      <h1>The coach knows 3x3 and 2x2 so far</h1>
      <p className="muted">{eventInfo(event).name} comes later.</p>
      <div className="row">
        {(['333', '222'] as const).map((id) => (
          <button key={id} onClick={() => app.setEvent(id)}>
            <EventIcon event={id} /> {eventInfo(id).name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The coach for what is on screen, with the smart cube at its side if there is one. */
function useTutor(app: App, event: CoachEvent) {
  const { scramble } = useAppState(app);
  const { colours, sets, unknown, covered, help } = useChoices();
  const ask = async (question: Question) => {
    try {
      return await askCoach(question);
    } catch (error) {
      void app.checkVersion();
      throw error;
    }
  };
  const [tutor] = useState(() => new Tutor({ ask, choices: choices.get, onSeen: () => app.sawSolution(), say: speak }));
  const isHere = useCubePresence(app) === 'here';

  useEffect(() => {
    if (!isHere) return tutor.leaveCube();
    const now = (): Stickers => Uint8Array.from(app.devices.tracker.facelets, (face) => FACES.indexOf(face));
    let { stage } = app.devices.tracker.status;
    tutor.onCube(now(), undefined, stage === 'scrambled');
    const stops = [
      app.devices.watchCube((change) => {
        if (change.type === 'sync') return tutor.onCube(now());
        tutor.onCube(now(), { face: FACES.indexOf(change.move[0]), amount: change.move.endsWith("'") ? -1 : 1 });
      }),
      app.devices.state.subscribe(() => {
        const next = app.devices.state.get().cube.stage;
        if (next === stage) return;
        stage = next;
        tutor.onCube(now(), undefined, stage === 'scrambled');
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [app, tutor, isHere]);

  useEffect(() => {
    void tutor.start(event, scramble);
    return () => tutor.dispose();
  }, [tutor, event, scramble]);

  // The first question already goes out with all of these.
  const asked = JSON.stringify([colours, sets[event], unknown, covered, help]);
  const before = useRef(asked);
  useEffect(() => {
    if (before.current === asked) return;
    before.current = asked;
    void tutor.rethink();
  }, [tutor, asked]);
  return tutor;
}

function Coach({ app, event }: { app: App; event: CoachEvent }) {
  const tutor = useTutor(app, event);
  const { status, plans, lesson, follows, isOnward, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const top = useRef<HTMLElement>(null);
  // On a phone, choosing things may have moved the cube out of sight.
  useEffect(() => {
    if (follows) top.current?.scrollIntoView({ block: 'start' });
  }, [follows]);
  return (
    <div className="coach-view" data-thinking={status === 'thinking'} data-follows={follows}>
      <section className="lesson" aria-label="Lesson" ref={top}>
        <Scramble app={app} plain={follows} />
        {lesson ? (
          <LessonView app={app} tutor={tutor} lesson={lesson} event={event} key={isOnward ? 'onward' : 'whole'} />
        ) : (
          <p className="muted thinking" role="status">
            {status === 'failed' ? 'The coach could not work out this scramble. Try the next one.' : status === 'thinking' ? 'Looking for solutions…' : 'This cube is solved already.'}
          </p>
        )}
      </section>
      <aside className="solution" aria-label="Solution">
        <Setup event={event} />
        {lesson && plans.length > 0 && (
          <>
            {isOnward && !isSolved ? (
              <p className="onward"><b>A new way from here</b> <span className="muted">{count(lesson.plan.turns, 'turn')} left</span></p>
            ) : (
              <Ways plans={plans} plan={lesson.plan} onPick={(style) => tutor.pick(style)} />
            )}
            <Facts plan={lesson.plan} />
            <Steps tutor={tutor} lesson={lesson} />
            <Yours app={app} plan={lesson.plan} />
          </>
        )}
      </aside>
    </div>
  );
}

// What somebody knows and wants

function Setup({ event }: { event: CoachEvent }) {
  const { colours, sets, unknown } = useChoices();
  const own = sets[event];
  const level = levelOf(event, own);
  const setSets = (next: readonly SetId[]) => choose({ sets: { ...sets, [event]: [...next] } });
  const toggleColour = (face: number) => {
    const next = colours.includes(face) ? colours.filter((other) => other !== face) : [...colours, face];
    if (next.length > 0) choose({ colours: next });
  };
  const used = OPTIONAL[event].filter((set) => own.includes(set));
  return (
    <section className="coach-setup" aria-label="What you know">
      <label>
        <span>Your level</span>
        <select value={level?.id ?? 'own'} onChange={(e) => setSets(LEVELS[event].find(({ id }) => id === e.target.value)?.sets ?? own)}>
          {LEVELS[event].map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
          {!level && <option value="own">Your own choice</option>}
        </select>
      </label>
      <div className="colours" role="group" aria-label={event === '333' ? 'Cross colours' : 'Colours to start on'}>
        <span>{event === '333' ? 'Cross' : 'Start on'}</span>
        <div>
          {[0, 3, 2, 5, 1, 4].map((face) => (
            <button key={face} aria-pressed={colours.includes(face)} aria-label={COLOURS[face]} title={COLOURS[face]} data-face={FACES[face]} onClick={() => toggleColour(face)}>
              <i />
            </button>
          ))}
        </div>
      </div>
      <details>
        <summary>
          Algorithms <span className="muted">{level ? level.about : count(used.length, 'extra set')}</span>
        </summary>
        <ul>
          <li className="muted">
            {list(basics(event).map((set) => SETS[set]))} {basics(event).length > 1 ? 'are' : 'is'} always there, for when nothing else fits.
          </li>
          {OPTIONAL[event].map((set) => (
            <li key={set}>
              <span>{SETS[set]}</span>
              <Switch label={SETS[set]} value={own.includes(set)} onChange={(on) => setSets(on ? [...own, set] : own.filter((other) => other !== set))} />
            </li>
          ))}
        </ul>
        {unknown.length > 0 && (
          <div className="left-out">
            <p className="muted">Cases you do not know yet. Press one once you do.</p>
            {unknown.map((id) => (
              <button key={id} onClick={() => choose({ unknown: unknown.filter((other) => other !== id) })}>
                {caseOf(id)} <Icon name="close" />
              </button>
            ))}
          </div>
        )}
      </details>
    </section>
  );
}

const caseOf = (id: string) => caseNameOf({ caseName: id.slice(id.indexOf(':') + 1) } as PlanStep);

// The solutions

const Ways = ({ plans, plan, onPick }: { plans: Plan[]; plan: Plan; onPick: (style: Style) => void }) => (
  <div className="ways" role="group" aria-label="Solutions">
    {plans.map(({ style, turns, fresh }) => (
      <button key={style} aria-pressed={plan.style === style} onClick={() => onPick(style)}>
        <span>{STYLES[style]}</span>
        <b>{turns}</b>
        <small>{fresh.length > 0 ? `turns, with ${list(fresh.map((set) => SETS[set]))}` : 'turns'}</small>
      </button>
    ))}
  </div>
);

/** What makes a solution easy or hard on the hands. */
function Facts({ plan }: { plan: Plan }) {
  const moves = plan.steps.flatMap((step) => step.moves);
  const of = (letters: string) => moves.filter((move) => letters.includes(move[0])).length;
  return (
    <dl className="facts coach-facts">
      {([['Cube rotations', plan.rotations], ['F turns', of('Ff')], ['B turns', of('Bb')], ['Slices', of('MES')]] as const).map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

const Piece = ({ step }: { step: PlanStep }) =>
  step.colours ? (
    <span className="piece" aria-hidden="true">
      {step.colours.map((face) => <i key={face} data-face={FACES[face]} />)}
    </span>
  ) : null;

/** Says what a covered step is without giving away how it is done. */
const coveredTitle = (step: PlanStep) => (step.id === 'cross' ? 'Cross' : step.id === 'pair' ? 'Next pair' : step.name);

function useLesson(tutor: Tutor, lesson: Lesson) {
  const { shown } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const progress = useSyncExternalStore(lesson.state.subscribe, lesson.state.get);
  return { ...progress, shown, step: lesson.step };
}

function Steps({ tutor, lesson }: { tutor: Tutor; lesson: Lesson }) {
  const { done, shown, step: now } = useLesson(tutor, lesson);
  const { plan, starts, moves } = lesson;
  const isOver = done === moves.length;
  return (
    <ol className="coach-steps">
      {plan.steps.map((step, i) => {
        const much = shown[i];
        const name = much > 0 ? caseNameOf(step) : undefined;
        return (
          <li key={i} data-part={step.part} data-now={i === now && !isOver}>
            <button onClick={() => tutor.goTo(starts[i])} aria-current={i === now && !isOver ? 'step' : undefined}>
              <span className="step-name">
                {much > 0 ? titleOf(step, plan) : coveredTitle(step)}
                {much > 0 && <Piece step={step} />}
                {name && step.id !== 'pair' && <small>{name}</small>}
              </span>
              <span className="words">
                {much === 2 ? step.moves.map((move, k) => (
                  <span key={k} data-state={starts[i] + k < done ? 'done' : starts[i] + k === done ? 'now' : 'next'}>{move}</span>
                )) : <span className="muted">covered</span>}
              </span>
              <span className="muted">{countTurns(step.moves)}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A solve of this scramble that a smart cube recorded, next to the coach's. */
function Yours({ app, plan }: { app: App; plan: Plan }) {
  const { solves, scramble } = useAppState(app);
  const solve = solves.find((solve) => solve.scramble === scramble && solve.turns !== undefined);
  const splits = solve ? splitsOf(solve, null) : null;
  const compared = splits && compare(splits, plan);
  if (!solve || !compared) return null;
  return (
    <section className="yours">
      <header className="panel-head">
        <h2>Your solve</h2>
        <button className="quiet" onClick={() => app.open({ type: 'solve', id: solve.id })}>
          {formatSolve(solve)} <Icon name="next" />
        </button>
      </header>
      <table className="averages">
        <thead>
          <tr>
            <th scope="col"><span className="hidden">Step</span></th>
            <th scope="col">You</th>
            <th scope="col">Coach</th>
          </tr>
        </thead>
        <tbody>
          {compared.rows.map(({ name, yours, coachs }) => (
            <tr key={name}>
              <th scope="row">{name}</th>
              <td>{yours}</td>
              <td>{coachs}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {compared.lesson && <p>{compared.lesson}</p>}
    </section>
  );
}

// The lesson

/** Somebody is doing the scramble on their smart cube, and one move to look at is enough. */
function useIsScrambling(app: App) {
  const presence = useCubePresence(app);
  const { stage, done, half, undo } = useDevicePart(app, (devices) => devices.cube);
  const { help } = useChoices();
  return presence === 'here' && help !== 'off' && stage === 'scrambling' && (done > 0 || half || undo.length > 0);
}

const Swatch = ({ face }: { face: number }) => (
  <span className="swatch"><i data-face={FACES[face]} /> {COLOURS[face]}</span>
);

/** How to hold the cube right now. A 2x2 has no centres to go by, so there it is told from the scramble on. */
function Hold({ lesson, event, done }: { lesson: Lesson; event: CoachEvent; done: number }) {
  const cube = lesson.guide.cubes[done];
  if (event === '333') {
    return <p className="hold"><Swatch face={cube[31]} /> underneath, <Swatch face={cube[22]} /> in front</p>;
  }
  const { name } = HOLDS[lesson.plan.hold];
  return <p className="hold muted">{name ? <>Hold it as you scrambled it, then turn the whole cube: <b>{name}</b></> : 'Hold it as you scrambled it'}</p>;
}

function LessonView({ app, tutor, lesson, event }: { app: App; tutor: Tutor; lesson: Lesson; event: CoachEvent }) {
  const { done, undo, shown, step: now } = useLesson(tutor, lesson);
  const { follows, isSolved, status } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const { covered, spoken, help } = useChoices();
  const [playing, setPlaying] = useState(false);
  const { plan, moves } = lesson;
  const step = plan.steps[now];
  const much: Shown = shown[now];
  const isOver = done === moves.length;
  const limit = tutor.limit;
  const canPlay = !follows && limit > done;

  useEffect(() => setPlaying(false), [lesson]);
  useEffect(() => {
    if (!playing) return;
    if (done >= limit) return setPlaying(false);
    const timer = setTimeout(() => tutor.goTo(done + 1), PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, done, limit, tutor]);

  const go = useCallback((by: 1 | -1) => {
    setPlaying(false);
    tutor.goTo(lesson.state.get().done + by);
  }, [tutor, lesson]);
  const toggle = useCallback(() => {
    if (follows) return;
    if (lesson.state.get().done >= lesson.moves.length) tutor.goTo(0);
    setPlaying((on) => !on);
  }, [tutor, lesson, follows]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (target.closest('input, textarea, select, summary') || (event.key === ' ' && target.closest('button'))) return;
      const action = { ' ': toggle, ArrowRight: () => go(1), ArrowLeft: () => go(-1) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [toggle, go]);

  const isScrambling = useIsScrambling(app) && !follows && done === 0;
  const name = much > 0 ? caseNameOf(step) : undefined;
  const canForget = much === 2 && step.caseId && step.set && !basics(event).includes(step.set) && !['f2l'].includes(step.caseId.split(':')[0]);
  const next = moves[done];

  return (
    <>
      <div className="stage-cube">
        <LessonCube lesson={lesson} size={event === '222' ? 2 : 3} hasArrow={!isOver && much === 2 && !isScrambling} isLive={follows} />
      </div>
      <Hold lesson={lesson} event={event} done={follows ? done : Math.min(done, moves.length)} />
      <div className="now" data-part={step.part}>
        {isOver ? (
          <>
            <h2>{isSolved ? 'Solved' : 'That is the whole solution'}</h2>
            <p className="muted">{isSolved ? 'Scramble your cube again to repeat it, or go on to the next one.' : 'Now try it on your own cube.'}</p>
            <div className="row">
              <button className="primary" onClick={() => app.nextScramble()}>Next scramble</button>
              <button onClick={() => app.go('timer')}><Icon name="timer" /> Time this one</button>
              {!follows && <button className="quiet" onClick={() => tutor.goTo(0)}>From the start</button>}
            </div>
          </>
        ) : (
          <>
            <header>
              <h2>{much > 0 ? titleOf(step, plan) : coveredTitle(step)}{much > 0 && <Piece step={step} />}</h2>
              <span className="muted">Step {now + 1} of {plan.steps.length}{name ? `. ${name}` : ''}</span>
            </header>
            <div className="now-moves" data-covered={much < 2}>
              {undo.length > 0 ? (
                <Undo undo={undo} tutor={tutor} isGuided={help === 'guide'} />
              ) : much === 2 ? (
                <>
                  <p className="moves">
                    {step.moves.map((move, i) => {
                      const at = lesson.starts[now] + i;
                      return (
                        <button key={i} className="move" data-state={at < done ? 'done' : at === done && !isScrambling ? 'next' : undefined} onClick={() => tutor.goTo(at)}>
                          {move}
                        </button>
                      );
                    })}
                  </p>
                  <p className="described" role="status">{next && !isScrambling && describe(next)}</p>
                </>
              ) : (
                <div className="row">
                  {much === 0 && <button onClick={() => tutor.show(now, 1)}><Icon name="hint" /> Hint</button>}
                  <button onClick={() => tutor.show(now, 2)}><Icon name="eye" /> Show the moves</button>
                  <span className="muted">{count(countTurns(step.moves), 'turn')} are enough</span>
                </div>
              )}
            </div>
            {much > 0 && undo.length === 0 && <p className="reason">{much === 1 ? hintFor(step, plan) : reasonOf(step, plan)}</p>}
            {canForget && undo.length === 0 && (
              <button className="link forget" onClick={() => choose({ unknown: [...choices.get().unknown, step.caseId!] })}>
                I do not know this one
              </button>
            )}
          </>
        )}
      </div>
      <CubeLine app={app} tutor={tutor} event={event} />
      <div className="player lesson-player" role="group" aria-label="Playback">
        {!follows && (
          <>
            <button className="primary play" onClick={toggle} disabled={!canPlay && !playing && !isOver}>
              <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : 'Play'}
            </button>
            <IconButton icon="back" label="Back one move" disabled={done === 0} onClick={() => go(-1)} />
            <IconButton icon="forward" label="Forward one move" disabled={done >= limit} onClick={() => go(1)} />
          </>
        )}
        <span className="spacer" role="status">{status === 'thinking' && 'Thinking…'}</span>
        <IconButton icon="hint" label="Try it first" text pressed={covered} className="toggle" onClick={() => choose({ covered: !covered })} />
        <IconButton icon={spoken ? 'sound' : 'silent'} label={spoken ? 'Stop reading the steps out' : 'Read the steps out'} onClick={() => choose({ spoken: !spoken })} />
        <IconButton icon="timer" label="Time it" text onClick={() => app.go('timer')} />
      </div>
    </>
  );
}

const Undo = ({ undo, tutor, isGuided }: { undo: string[]; tutor: Tutor; isGuided: boolean }) =>
  isGuided && undo.length > FEW_WRONG ? (
    <p className="muted">That is somewhere else. Hold still for a moment and the coach finds a new way.</p>
  ) : isGuided ? (
    <div className="go-back">
      <p className="moves">
        Go back:{' '}
        {undo.map((move, i) => (
          <span className="move" data-state={i === 0 ? 'undo' : undefined} key={i}>{move}</span>
        ))}
      </p>
      <button className="link" onClick={() => tutor.goOnFromHere()}>Go on from here instead</button>
    </div>
  ) : (
    <p className="muted">Your own way. Pause and the coach goes on from there.</p>
  );

const HELP = [['guide', 'Guide every turn'], ['hint', 'Help when I am stuck'], ['off', 'Leave my cube alone']] as const;

/** What the smart cube has to do with it. */
function CubeLine({ app, tutor, event }: { app: App; tutor: Tutor; event: CoachEvent }) {
  const presence = useCubePresence(app);
  const { follows, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const cube = useDevicePart(app, (devices) => devices.cube);
  const device = useDevicePart(app, (devices) => devices['smart-cube']);
  const { help } = useChoices();
  if (event !== '333') return null;
  let what: ReactNode;
  if (presence === null) {
    what = (
      <button
        className="link"
        onClick={() => {
          app.change({ mode: 'smart-cube' });
          void app.devices.connect('smart-cube');
        }}
      >
        Connect a smart cube and it is guided turn by turn
      </button>
    );
  } else if (presence === 'missing') {
    what = (
      <>
        <ConnectButton app={app} kind="smart-cube">Connect cube</ConnectButton>
        <span className={device.error ? 'error' : 'muted'} role="status">
          {device.error ?? (device.state === 'connecting' ? device.progress ?? 'Choose it in the browser window' : 'and it is guided turn by turn')}
        </span>
      </>
    );
  } else {
    const words =
      help === 'off' ? 'Your cube is left alone.'
        : isSolved || !follows ? (cube.stage === 'unsolved' ? 'Your cube is somewhere else than this scramble.' : 'Do the scramble on your cube and the lesson starts.')
        : 'Following your cube.';
    what = (
      <>
        <span className="dot" data-state={device.state} />
        <span className="grow" role="status">{device.state === 'reconnecting' ? 'Lost the cube. Turn a face to wake it.' : words}</span>
        {help !== 'off' && !follows && cube.stage === 'unsolved' && <button onClick={() => void tutor.startFromCube()}>Teach me from here</button>}
        <label className="help-choice">
          <span className="hidden">When to help</span>
          <select value={help} onChange={(e) => choose({ help: e.target.value as Choices['help'] })}>
            {HELP.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </label>
      </>
    );
  }
  return <div className="cube-line">{what}</div>;
}
