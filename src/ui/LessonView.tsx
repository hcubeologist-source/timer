import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { App } from '../app';
import { choices, choose } from '../coach/choices';
import { countTurns } from '../coach/cube';
import { holdWith } from '../coach/guide';
import type { Lesson } from '../coach/lesson';
import { basics, type CoachEvent } from '../coach/sets';
import { FEW_WRONG, type Tutor } from '../coach/tutor';
import { caseNameOf, describe, hintFor, reasonOf, titleOf } from '../coach/words';
import { count } from '../core/count';
import { applyTurn, HOLDS, SOLVED } from '../core/cube3';
import { IconButton } from './Controls';
import { HoldCard } from './HoldCard';
import { Icon } from './Icon';
import { useChoices } from './Know';
import { LessonCube } from './LessonCube';
import { LiveCube } from './LiveCube';
import { coveredTitle, Piece } from './Solution';
import { useDevicePart } from './useApp';

/** Between two moves while a step plays, in milliseconds. */
const PLAY_MS = 850;

export function useLesson(tutor: Tutor, lesson: Lesson) {
  const { shown } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const progress = useSyncExternalStore(lesson.state.subscribe, lesson.state.get);
  return { ...progress, shown };
}

/** A smart cube is to be scrambled first, from however it is. */
export function ScramblePhase({ app, tutor, onLook }: { app: App; tutor: Tutor; onLook: () => void }) {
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
        <p className="reason">The lesson starts by itself once it is scrambled.</p>
        <div className="row">
          {isElsewhere && (
            <>
              <button onClick={() => void tutor.startFromCube()}>Teach me from here instead</button>
              <button className="quiet" onClick={() => app.cubeIsSolved()}>My cube is solved</button>
            </>
          )}
          {!isElsewhere && <button className="quiet" onClick={onLook}>Only look at the solution</button>}
        </div>
      </div>
    </>
  );
}

export function LessonView({ app, tutor, lesson, event }: { app: App; tutor: Tutor; lesson: Lesson; event: CoachEvent }) {
  const { done, undo, shown, step: now } = useLesson(tutor, lesson);
  const { follows, isSolved } = useSyncExternalStore(tutor.state.subscribe, tutor.state.get);
  const { help } = useChoices();
  const [playing, setPlaying] = useState(false);
  const { plan, moves, steps, starts, isOver } = lesson;
  const step = steps[Math.min(now, steps.length - 1)];
  const much = shown[now] ?? 2;
  const end = starts[now + 1] ?? moves.length;
  const isStepDone = done === end;

  useEffect(() => setPlaying(false), [lesson, now]);
  useEffect(() => {
    if (!playing) return;
    if (done >= end) return setPlaying(false);
    const timer = setTimeout(() => tutor.goTo(done + 1), PLAY_MS);
    return () => clearTimeout(timer);
  }, [playing, done, end, tutor]);

  const go = useCallback((by: 1 | -1) => {
    setPlaying(false);
    tutor.goTo(lesson.state.get().done + by);
  }, [tutor, lesson]);
  const play = useCallback(() => {
    if (lesson.isOver) return;
    const { done: at, step } = lesson.state.get();
    if (playing) return setPlaying(false);
    // The first turn comes at once. A step that is done is played again.
    tutor.goTo(at === lesson.starts[step + 1] ? lesson.starts[step] : at + 1, step);
    setPlaying(true);
  }, [tutor, lesson, playing]);

  useEffect(() => {
    if (follows) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')) return;
      if (target.closest('input, textarea, select, summary') || ([' ', 'Enter'].includes(event.key) && target.closest('button, a'))) return;
      const action = { ' ': play, Enter: () => tutor.next(), ArrowRight: () => go(1), ArrowLeft: () => go(-1) }[event.key];
      if (!action) return;
      event.preventDefault();
      action();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [play, go, tutor, follows]);

  const name = much > 0 ? caseNameOf(step) : undefined;
  const canForget = much === 2 && step.caseId && step.set && !basics(event).includes(step.set);
  const next = isStepDone ? undefined : moves[done];

  return (
    <>
      <div className="stage-cube">
        {event === '333' && !isOver && <HoldCard cube={lesson.guide.cubes[done]} goesBy={step.id === 'hold' && !isStepDone ? 'top' : 'bottom'} />}
        <LessonCube lesson={lesson} size={event === '222' ? 2 : 3} hasArrow={!isOver && much === 2 && (follows || !isStepDone)} isLive={follows} />
      </div>
      <div className="now" data-part={isOver ? undefined : step.part}>
        {isOver ? (
          <>
            <h2>{isSolved ? 'Solved' : 'That is the whole solution'}</h2>
            <p className="muted">{isSolved ? 'Scramble your cube again to repeat it, or go on to the next one.' : 'Scramble again and try it without looking.'}</p>
            <div className="row">
              <button className="primary" onClick={() => app.nextScramble()}>Next scramble</button>
              <button onClick={() => app.go('timer')}><Icon name="timer" /> Time this one</button>
              {!follows && <button className="quiet" onClick={() => tutor.goTo(0, 0)}>From the start</button>}
            </div>
          </>
        ) : (
          <>
            <header>
              <h2>{much > 0 ? titleOf(step, plan) : coveredTitle(step)}{much > 0 && <Piece step={step} />}</h2>
              <span className="muted">Step {now + 1} of {steps.length}{name ? `. ${name}` : ''}</span>
            </header>
            <div className="now-moves" data-covered={much < 2}>
              {undo.length > 0 ? (
                <Undo undo={undo} tutor={tutor} isGuided={help === 'guide'} />
              ) : much === 2 ? (
                <>
                  <p className="moves">
                    {step.moves.map((move, i) => {
                      const at = starts[now] + i;
                      const state = at < done ? 'done' : at === done ? 'next' : undefined;
                      return follows ? (
                        <span key={i} className="move" data-state={state}>{move}</span>
                      ) : (
                        <button key={i} className="move" data-state={state} onClick={() => tutor.goTo(at, now)}>{move}</button>
                      );
                    })}
                  </p>
                  <div className="described">
                    {!follows && <IconButton icon="previous" label="One turn back" disabled={done === starts[now]} onClick={() => go(-1)} />}
                    <span role="status">{next ? describe(next) : 'Done'}</span>
                    {!follows && <IconButton icon="next" label="One turn on" disabled={isStepDone} onClick={() => go(1)} />}
                  </div>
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
        <div className="lesson-player" role="group" aria-label="Go through the solution">
          <button className="quiet" disabled={done === 0 && now === 0} onClick={() => tutor.back()}><Icon name="previous" /> Back</button>
          <button disabled={much < 2} onClick={play}>
            <Icon name={playing ? 'pause' : 'play'} /> {playing ? 'Pause' : isStepDone ? 'Play again' : 'Play'}
          </button>
          <button className="primary" onClick={() => tutor.next()}>{now === steps.length - 1 ? 'Finish' : 'Next step'} <Icon name="next" /></button>
        </div>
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
