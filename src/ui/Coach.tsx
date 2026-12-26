import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { App } from '../app';
import { askCoach } from '../coach/ask';
import { choices, choose, type Choices } from '../coach/choices';
import { holdWith } from '../coach/guide';
import type { Question } from '../coach/plan';
import { COACH_EVENTS, isCoachEvent, type CoachEvent } from '../coach/sets';
import { Tutor } from '../coach/tutor';
import { speak } from '../core/calls';
import { count } from '../core/count';
import type { Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { eventInfo } from '../core/events';
import { IconButton } from './Controls';
import { EventIcon } from './Icon';
import { KnowButton, listOfWords, MethodChoice, useChoices } from './Know';
import { LessonView, ScramblePhase } from './LessonView';
import { ConnectButton } from './Mode';
import { OwnSolve } from './OwnSolve';
import { Scramble } from './Scramble';
import { Steps, Ways } from './Solution';
import { useAppState, useCubePresence, useDevicePart } from './useApp';

/** Teaches how to solve the scramble on screen. */
export function CoachView({ app }: { app: App }) {
  const { event } = useAppState(app);
  if (isCoachEvent(event)) return <Coach app={app} event={event} key={event} />;
  return (
    <div className="empty coach-empty">
      <h1>The coach knows {listOfWords(COACH_EVENTS.map((id) => eventInfo(id).name))} so far</h1>
      <p className="muted">{eventInfo(event).name} comes later.</p>
      <div className="row">
        {COACH_EVENTS.map((id) => (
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
  const { colours, sides, sets, unknown, covered, help, method, inRounds, firstSlice, centreOrder } = useChoices();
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
    const { tracker, state } = app.devices;
    let { stage } = tracker.status;
    const tell = (isReady: boolean, turned?: { face: number; amount: 1 | -1 }) =>
      tutor.onCube(Uint8Array.from(tracker.facelets, (face) => FACES.indexOf(face)) satisfies Stickers, turned, isReady, holdWith(tracker.held));
    tell(stage === 'scrambled');
    const stops = [
      app.devices.watchCube((change) => {
        if (change.type === 'sync') return tell(false);
        tell(false, { face: FACES.indexOf(change.move[0]), amount: change.move.endsWith("'") ? -1 : 1 });
      }),
      state.subscribe(() => {
        const next = state.get().cube.stage;
        if (next === stage) return;
        stage = next;
        tell(stage === 'scrambled');
      }),
    ];
    return () => stops.forEach((stop) => stop());
  }, [app, tutor, isHere]);

  useEffect(() => {
    void tutor.start(event, scramble);
    return () => tutor.dispose();
  }, [tutor, event, scramble]);

  // The first question already goes out with all of these.
  const asked = JSON.stringify([event === 'pyram' ? sides : colours, sets[event], unknown, covered, help, event === '444' && [method, inRounds, firstSlice, centreOrder]]);
  const before = useRef(asked);
  useEffect(() => {
    if (before.current === asked) return;
    before.current = asked;
    void tutor.rethink();
  }, [tutor, asked]);
  return tutor;
}

/** Whether a smart cube is in the hands and has to be scrambled before anything else. */
function useIsScrambling(app: App, event: CoachEvent, tutor: Tutor) {
  const presence = useCubePresence(app);
  const { follows, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const { stage, done, half, undo } = useDevicePart(app, (devices) => devices.cube);
  const { help } = useChoices();
  const isTaught = follows && !isSolved;
  const isUsed = presence === 'here' && event === '333' && help !== 'off';
  useEffect(() => {
    app.devices.leadToScramble(!isTaught);
    return () => app.devices.leadToScramble(true);
  }, [app, isTaught]);
  const isMoved = done > 0 || half || undo.length > 0 || stage === 'unsolved';
  return isUsed && !isTaught && (!isSolved || isMoved);
}

const TABS = [['learn', 'Show me how'], ['own', 'Check my solve']] as const;
type Tab = (typeof TABS)[number][0];

function Coach({ app, event }: { app: App; event: CoachEvent }) {
  const { scramble, goingOver, solves } = useAppState(app);
  const isAsked = event === '333' && solves.some(({ id, turns, scramble: of }) => id === goingOver && turns !== undefined && of === scramble);
  const [tab, setTab] = useState<Tab>(isAsked ? 'own' : 'learn');
  const tabs = (
    <div className="coach-tabs" role="group" aria-label="What the coach does">
      {TABS.map(([id, label]) => <button key={id} aria-pressed={id === tab} onClick={() => setTab(id)}>{label}</button>)}
    </div>
  );
  if (tab === 'learn' || !scramble) return <Learn app={app} event={event} tabs={tabs} />;
  return (
    <div className="coach-view">
      {tabs}
      <OwnSolve key={scramble} app={app} event={event} scramble={scramble} line={<CubeLine app={app} event={event} follows={false} isOwn />} onSeeCoach={() => setTab('learn')} />
    </div>
  );
}

/** The coach shows how the scramble is solved. */
function Learn({ app, event, tabs }: { app: App; event: CoachEvent; tabs: ReactNode }) {
  const tutor = useTutor(app, event);
  const { scramble } = useAppState(app);
  const { status, plans, lesson, follows, isOnward, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  /** Somebody goes through the solution although their cube is not scrambled. */
  const [isLooking, setLooking] = useState(false);
  const isScrambling = useIsScrambling(app, event, tutor) && !isLooking;
  const { help } = useChoices();
  const top = useRef<HTMLElement>(null);
  useEffect(() => app.devices.watchCube(() => setLooking(false)), [app]);
  // On a phone, choosing things may have moved the cube out of sight.
  useEffect(() => {
    if (follows) top.current?.scrollIntoView({ block: 'start' });
  }, [follows]);
  return (
    <div className="coach-view" data-thinking={status === 'thinking'} data-follows={follows}>
      {tabs}
      <section className="lesson" aria-label="Lesson" ref={top}>
        <Scramble app={app} plain={!isScrambling || help === 'off'} />
        {lesson ? (
          isScrambling ? (
            <ScramblePhase app={app} then="The lesson starts by itself once it is scrambled." fromHere="Teach me from here instead" onFromHere={() => void tutor.startFromCube()}>
              <button className="quiet" onClick={() => setLooking(true)}>Only look at the solution</button>
            </ScramblePhase>
          ) : (
            <LessonView app={app} tutor={tutor} lesson={lesson} key={isOnward ? 'onward' : 'whole'} />
          )
        ) : (
          <p className="muted thinking" role="status">
            {status === 'failed' ? 'The coach could not work out this scramble. Try the next one.' : status === 'thinking' ? 'Looking for solutions…' : 'This one is solved already.'}
          </p>
        )}
        <CubeLine app={app} event={event} follows={follows} />
      </section>
      <aside className="solution" aria-label="Solution">
        <KnowButton app={app} event={event} />
        {event === '444' && <MethodChoice />}
        {lesson && plans.length > 0 && (
          <>
            {isOnward && !isSolved ? (
              <p className="onward"><b>A new way from here</b> <span className="muted">{count(lesson.plan.turns, 'turn')} left</span></p>
            ) : (
              <Ways plans={plans} plan={lesson.plan} onPick={(style) => tutor.pick(style)} />
            )}
            <Steps tutor={tutor} lesson={lesson} scramble={scramble ?? ''} follows={follows && !isSolved} onLook={() => setLooking(true)} />
          </>
        )}
      </aside>
    </div>
  );
}

const HELP = [['guide', 'Guide every turn'], ['hint', 'Help when I am stuck'], ['off', 'Leave my cube alone']] as const;

/** What the smart cube has to do with it. */
function CubeLine({ app, event, follows, isOwn = false }: { app: App; event: CoachEvent; follows: boolean; isOwn?: boolean }) {
  const presence = useCubePresence(app);
  const device = useDevicePart(app, (devices) => devices['smart-cube']);
  const { help, spoken } = useChoices();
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
        {isOwn ? 'Connect a smart cube, and it writes your moves down' : 'Connect a smart cube to be guided turn by turn'}
      </button>
    );
  } else if (presence === 'missing') {
    what = (
      <>
        <ConnectButton app={app} kind="smart-cube">Connect cube</ConnectButton>
        <span className={device.error ? 'error' : 'muted'} role="status">
          {device.error ?? (device.state === 'connecting' ? device.progress ?? 'Choose it in the browser window' : (isOwn ? 'and it writes your moves down' : 'and it is guided turn by turn'))}
        </span>
      </>
    );
  } else {
    const words = isOwn ? 'Your cube is connected' : help === 'off' ? 'Your cube is left alone' : follows ? 'Following your cube' : 'Your cube is connected';
    what = (
      <>
        <span className="dot" data-state={device.state} />
        <span role="status">{device.state === 'reconnecting' ? 'Lost the cube. Turn a face to wake it.' : words}</span>
        {!isOwn && (
          <label className="help-choice">
            <span className="hidden">When to help</span>
            <select value={help} onChange={(e) => choose({ help: e.target.value as Choices['help'] })}>
              {HELP.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        )}
      </>
    );
  }
  return (
    <div className="cube-line">
      {what}
      <span className="spacer" />
      {!isOwn && follows && <IconButton icon={spoken ? 'sound' : 'silent'} label={spoken ? 'Stop reading the steps out' : 'Read the steps out'} onClick={() => choose({ spoken: !spoken })} />}
    </div>
  );
}
