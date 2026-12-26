import { useMemo, useSyncExternalStore, type ReactNode } from 'react';
import type { App } from '../app';
import { choices, choose } from '../coach/choices';
import { countTurns } from '../coach/cube';
import { holdWith } from '../coach/guide';
import type { Course } from '../coach/course';
import { basics } from '../coach/sets';
import { FEW_WRONG, type Tutor } from '../coach/tutor';
import { caseNameOf, describe, hintFor, reasonOf, titleOf } from '../coach/words';
import { count } from '../core/count';
import { applyTurn, HOLDS, SOLVED } from '../core/cube3';
import { HoldCard } from './HoldCard';
import { Icon } from './Icon';
import { useChoices } from './Know';
import { LessonCube } from './LessonCube';
import { LiveCube } from './LiveCube';
import { Described, Moves } from './MoveLine';
import { Player } from './Player';
import { coveredTitle, Piece } from './Solution';
import { useDevicePart } from './useApp';
import { useWalk } from './useWalk';

export function useLesson(tutor: Tutor, lesson: Course) {
  const { shown } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const progress = useSyncExternalStore(lesson.state.subscribe, lesson.state.get);
  return { ...progress, shown };
}

interface ScrambleProps {
  app: App;
  /** What happens once it is scrambled. */
  then: string;
  /** For a cube that is somewhere else: goes on without the scramble. */
  onFromHere: () => void;
  fromHere: string;
  /** Another thing to do instead. */
  children: ReactNode;
}

/** A smart cube is to be scrambled first, from however it is. */
export function ScramblePhase({ app, then, onFromHere, fromHere, children }: ScrambleProps) {
  const { scramble } = app.state.get();
  const { stage, done, undo, way } = useDevicePart(app, (devices) => devices.cube);
  const held = HOLDS[holdWith(app.devices.tracker.held)].turns.reduce(applyTurn, SOLVED);
  const next = undo[0] ?? (stage === 'scrambling' ? (way ?? scramble)?.split(' ')[done] : undefined);
  const isElsewhere = stage === 'unsolved' || way !== null;
  return (
    <>
      <div className="stage-cube">
        <HoldCard cube={held} goesBy="top" />
        {scramble && <LiveCube app={app} scramble={scramble} />}
      </div>
      <div className="now">
        <header>
          <h2>Scramble your cube</h2>
        </header>
        <div className="now-moves">
          {next ? (
            <>
              <p className="moves"><span className="move" data-state={undo.length > 0 ? 'undo' : 'next'}>{next}</span></p>
              <p className="described" role="status">{undo.length > 0 ? 'Take that turn back' : describe(next)}</p>
            </>
          ) : (
            <p className="muted" role="status">Hold it still for a moment.</p>
          )}
        </div>
        <p className="reason">{then}</p>
        <div className="row">
          {isElsewhere ? (
            <>
              <button onClick={onFromHere}>{fromHere}</button>
              <button className="quiet" onClick={() => app.cubeIsSolved()}>My cube is solved</button>
            </>
          ) : children}
        </div>
      </div>
    </>
  );
}

export function LessonView({ app, tutor, lesson }: { app: App; tutor: Tutor; lesson: Course }) {
  const { done, undo, shown, step: now } = useLesson(tutor, lesson);
  const { follows, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const { help, spoken } = useChoices();
  const { event, plan, moves, steps, starts, isOver } = lesson;
  const step = steps[Math.min(now, steps.length - 1)];
  const much = shown[now] ?? 2;
  const end = starts[now + 1] ?? moves.length;
  const isStepDone = done === end;

  const walker = useMemo(() => ({
    goTo: (done: number, step?: number) => tutor.goTo(done, step), next: () => tutor.next(), end: () => tutor.next(), reveal: () => tutor.reveal(),
  }), [tutor]);
  const { playing, play, go, stop } = useWalk(lesson, walker, { done, step: now }, follows);

  const name = much > 0 ? caseNameOf(step) : undefined;
  const canForget = much === 2 && step.caseId && step.set && !basics(event).includes(step.set);
  const next = isStepDone ? undefined : moves[done];
  const held = isOver ? null : lesson.heldAt(done);

  return (
    <>
      <div className="stage-cube">
        {held && <HoldCard cube={held} event={event} goesBy={step.id === 'hold' && !isStepDone ? 'top' : 'bottom'} />}
        <LessonCube lesson={lesson} hasArrow={!isOver && much === 2 && (follows || !isStepDone)} isLive={follows} />
      </div>
      <div className="now" data-part={isOver ? undefined : step.part}>
        {isOver ? (
          <>
            <h2>{isSolved ? 'Solved' : 'That is the whole solution'}</h2>
            <p className="muted">{isSolved ? 'Scramble your cube again to repeat it, or go on to the next one.' : 'Scramble again and try it without looking.'}</p>
            <div className="row">
              <button className="primary" onClick={() => app.nextScramble()}>Next scramble</button>
              <button onClick={() => app.go('timer')}><Icon name="timer" /> Time this one</button>
              {!follows && <button className="quiet" onClick={play}><Icon name="play" /> Watch it again</button>}
            </div>
          </>
        ) : (
          <>
            <header>
              <h2>{much > 0 ? titleOf(step, plan) : coveredTitle(step)}{much > 0 && <> <Piece step={step} /></>}</h2>
              <span className="muted">Step {now + 1} of {steps.length}{name ? `. ${name}` : ''}</span>
            </header>
            <div className="now-moves" data-covered={much < 2}>
              {undo.length > 0 ? (
                <Undo undo={undo} tutor={tutor} isGuided={help === 'guide'} />
              ) : much === 2 ? (
                <>
                  <Moves
                    moves={step.moves} start={starts[now]} done={done} acts={step.facts.acts}
                    onPick={follows ? undefined : (at) => {
                      stop();
                      tutor.goTo(at, now);
                    }}
                  />
                  <Described next={next} event={event} isStart={done === starts[now]} onGo={follows ? undefined : go} />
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
      {!follows && !isOver && (
        <Player
          lesson={lesson} label="Go through the solution" done={done} isLast={now === steps.length - 1} isStart={done === 0 && now === 0}
          playing={playing} onPlay={play} isSpoken={spoken}
          onBack={() => {
            stop();
            tutor.back();
          }}
          onNext={() => {
            stop();
            tutor.next();
          }}
        />
      )}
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
