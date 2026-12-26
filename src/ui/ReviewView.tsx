import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { countTurns } from '../coach/cube';
import type { PlanStep } from '../coach/plan';
import type { Grade, Review, ReviewStep } from '../coach/review';
import { GRADE_NAMES, GRADE_SIGNS, notesOf, summaryOf, titleOfStep, verdictOf, wastedTurns, whyNoSteps, worstOf } from '../coach/reviewWords';
import type { CoachEvent } from '../coach/sets';
import { splitsOfReview, writeSplits } from '../coach/splitsText';
import { walkOf } from '../coach/walk';
import { caseNameOf, holdOf, reasonOf } from '../coach/words';
import { count } from '../core/count';
import type { Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { Segments } from './Controls';
import { CopyButton } from './CopyButton';
import { HoldCard } from './HoldCard';
import { Icon } from './Icon';
import { useChoices } from './Know';
import { LessonCube } from './LessonCube';
import { Described, Moves } from './MoveLine';
import { Player } from './Player';
import { useWalk } from './useWalk';

/** Somebody's own way through a step, the same thing done easier, or something else the coach would have done. */
type Way = 'own' | 'same' | 'best';

/** One line of the solve. The first one can be turning the whole cube, which nobody is graded for. */
interface Line {
  own?: ReviewStep;
  step: PlanStep;
  from: number;
}

/** A solve somebody did as a lesson, so that it can be gone through like one. */
function linesOf({ steps, moves }: Review): Line[] {
  const line = (id: PlanStep['id'], part: number, from: number, to: number, own?: ReviewStep): Line =>
    ({ own, from, step: { id, part, name: '', moves: moves.slice(from, to), facts: {}, colours: own?.pairs.length === 1 ? own.pairs[0] : undefined } });
  if (steps.length === 0) return [line('ll', -1, 0, moves.length)];
  const first = steps[0].from;
  return [
    ...(first > 0 ? [line('hold', -1, 0, first)] : []),
    ...steps.map((own) => line(own.id === 'cross' || own.id === 'pair' ? own.id : 'll', own.part, own.from, own.to, own)),
  ];
}

export const Badge = ({ grade }: { grade: Grade }) => (
  <span className="grade" data-grade={grade} role="img" aria-label={GRADE_NAMES[grade]} title={GRADE_NAMES[grade]}>{GRADE_SIGNS[grade]}</span>
);

const nameOfBest = (own: ReviewStep) =>
  own.id === 'pair' ? (own.best!.id === 'pair' ? 'Another pair' : 'Another way') : own.id === 'rest' ? 'What comes next' : own.id === 'f2l' ? 'With a pair' : own.id === 'cross' ? 'Easier cross' : own.id === 'stage' ? 'Easier way' : 'Easier';

interface Props {
  event: CoachEvent;
  scramble: string;
  review: Review;
  /** The puzzle after the scramble, as it is held then. */
  cube: Stickers;
  /** How long it took, if a smart cube was there. */
  ms?: number;
  /** Something to know before anything else. */
  note?: string;
  /** What is above the cube. */
  head: ReactNode;
  /** What stands above the verdict. */
  aside: ReactNode;
  /** What to do after it. */
  children: ReactNode;
  onSeeCoach: () => void;
}

/** Goes over a solve somebody did, step by step, with what was good and what was not. */
export function ReviewView({ event, scramble, review, cube, ms, note, head, aside, children, onSeeCoach }: Props) {
  const { bottom, steps } = review;
  const lines = useMemo(() => linesOf(review), [review]);
  /** Lines with something to go through. A step that was skipped has nothing. */
  const walked = useMemo(() => lines.filter(({ step, own }) => step.moves.length > 0 || own?.best), [lines]);
  const own = useMemo(() => walkOf(event, walked.map(({ step }) => step), cube, bottom), [event, walked, cube, bottom]);
  const [isOpen, setOpen] = useState(false);
  const [way, setWay] = useState<Way>('own');
  const { step: at } = useSyncExternalStore(own.state.subscribe, own.state.get);
  const isSummary = !isOpen || at === walked.length;
  const line = isSummary ? null : walked[at];

  const lesson = useMemo(() => {
    const instead = way === 'own' ? undefined : line?.own?.[way];
    return instead ? walkOf(event, [instead], own.cubes[own.starts[at]], bottom) : own;
  }, [event, own, at, way, line, bottom]);
  const { done } = useSyncExternalStore(lesson.state.subscribe, lesson.state.get);

  const top = useRef<HTMLElement>(null);
  // On a phone, typing or choosing a step may have moved the cube out of sight.
  const lookUp = () => {
    top.current?.scrollIntoView({ block: 'start' });
  };
  useEffect(lookUp, []);
  const open = useCallback((step: number) => {
    lookUp();
    const { own: about, step: moves } = walked[step];
    own.goTo(own.starts[step], step);
    setWay(moves.moves.length === 0 && about?.best ? 'best' : 'own');
    setOpen(true);
  }, [own, walked]);
  const close = useCallback(() => {
    own.goTo(0, 0);
    setWay('own');
    setOpen(false);
  }, [own]);
  const walker = useMemo(() => ({
    goTo: (done: number, step?: number) => lesson.goTo(done, step),
    next: () => (at + 1 < walked.length ? open(at + 1) : close()),
  }), [lesson, at, walked, open, close]);
  const back = () => {
    const start = lesson === own ? own.starts[at] : 0;
    if (done > start) lesson.goTo(start, lesson === own ? at : 0);
    else if (at > 0) open(at - 1);
    else close();
  };
  const now = lesson === own ? at : 0;
  const { playing, play, go, stop } = useWalk(lesson, walker, { done, step: now }, isSummary);
  const start = lesson.starts[now] ?? 0;
  const isStepDone = done === (lesson.starts[now + 1] ?? lesson.moves.length);

  // With more colours to choose from, the coach may take another one.
  const choices = useChoices();
  const colours = event === 'pyram' ? choices.sides : choices.colours;
  const whole = colours.length === 1 && colours[0] === bottom ? review.whole : undefined;

  const isIdle = (move: number) => review.waste.some(({ from, to }) => move >= from && move < to);
  const worst = worstOf(review);
  const titleOf = ({ own, step }: Line) => (own ? titleOfStep(own, bottom) : step.id === 'hold' ? `Turn the whole ${event === 'pyram' || event === 'skewb' ? 'puzzle' : 'cube'}` : 'Your solve');
  const about = line?.own;
  const instead = way === 'own' ? undefined : about?.[way];
  const options = about ? ([
    ...(line.step.moves.length > 0 ? [['own', `Your way, ${countTurns(line.step.moves)}`] as const] : []),
    ...(about.same ? [['same', `Same pair, ${countTurns(about.same.moves)}`] as const] : []),
    ...(about.best ? [['best', `${nameOfBest(about)}, ${countTurns(about.best.moves)}`] as const] : []),
  ] satisfies (readonly [Way, string])[]) : [];
  const reason = instead
    ? !instead.name ? 'From the same position, to where this step is done.' : [instead.caseName && instead.id !== 'pair' ? `${caseNameOf(instead)}.` : '', reasonOf(instead, { bottom })].filter(Boolean).join(' ')
    : about ? notesOf(about, review).join(' ') : line?.step.id === 'hold' ? `This is how you took the ${event === 'pyram' || event === 'skewb' ? 'puzzle' : 'cube'} before the first turn.` : '';

  const held = lesson.heldAt(done);

  return (
    <>
      <section className="lesson" aria-label="Your solve" ref={top}>
        {head}
        <div className="stage-cube">
          {held && <HoldCard cube={held} event={event} goesBy={isSummary || line?.step.id === 'hold' ? 'top' : 'bottom'} />}
          <LessonCube lesson={lesson} hasArrow={!isSummary && !isStepDone} isLive={false} />
        </div>
        {isSummary ? (
          <div className="now review-now">
            <h2>{steps.length > 0 ? verdictOf(review.accuracy) : 'No steps to go over'}</h2>
            <div className="summary">
              {note && <p className="muted">{note}</p>}
              {steps.length > 0 ? summaryOf(review).map((text) => <p key={text}>{text}</p>) : <p>{whyNoSteps(review, event)}</p>}
            </div>
            <div className="row">
              {worst && <button onClick={() => open(walked.findIndex(({ own }) => own === worst))}><Badge grade={worst.grade!} /> Show me that</button>}
              <button className="primary" onClick={() => open(0)}>Go through it <Icon name="next" /></button>
            </div>
          </div>
        ) : (
          <div className="now review-now" data-part={line!.step.part}>
            <header>
              <h2>{titleOf(line!)}</h2>
              {about?.grade && <span className="graded" data-grade={about.grade}><Badge grade={about.grade} /> {GRADE_NAMES[about.grade]}</span>}
              <span className="muted">Step {at + 1} of {walked.length}{about?.caseName ? `. ${about.caseName}` : ''}</span>
            </header>
            <div className="ways-row">
              {options.length > 1 && <Segments label="Whose way" options={options} value={way} onChange={setWay} />}
            </div>
            <div className="now-moves">
              <Moves
                moves={instead?.moves ?? line!.step.moves} start={start} done={done}
                onPick={(to) => {
                  stop();
                  lesson.goTo(to, now);
                }} isIdle={instead ? undefined : isIdle}
              />
              <Described event={event} next={isStepDone ? undefined : lesson.moves[done]} isStart={done === start} onGo={go} />
            </div>
            <p className="reason">{reason}</p>
          </div>
        )}
        {!isSummary && (
          <Player
            lesson={lesson} label="Go through your solve" done={done} isLast={at === walked.length - 1} isStart={false} playing={playing} onPlay={play}
            onBack={() => {
              stop();
              back();
            }}
            onNext={() => {
              stop();
              walker.next();
            }}
          />
        )}
      </section>
      <aside className="solution" aria-label="What the coach says">
        {aside}
        <Verdict review={review} ms={ms} copy={<CopyButton of={() => writeSplits(event, scramble, cube, splitsOfReview(event, review, cube))} />} />
        <ol className="coach-steps own-steps">
          {lines.map((line, i) => {
            const { own: about, step, from } = line;
            const place = walked.indexOf(line);
            const isNow = !isSummary && place === at;
            const heldFirst = own.heldAt(step.moves.length);
            const small = about?.isSkipped ? 'Skipped' : about?.caseName ?? (step.id === 'hold' && heldFirst ? holdOf(heldFirst, event) : undefined);
            return (
              <li key={i} data-part={step.part} data-now={isNow}>
                <button disabled={place < 0} aria-current={isNow ? 'step' : undefined} onClick={() => open(place)}>
                  <span className="step-name">
                    {titleOf(line)}
                    {step.colours && <span className="piece" aria-hidden="true">{step.colours.map((face) => <i key={face} data-face={FACES[face]} />)}</span>}
                    {small && <small>{small}</small>}
                  </span>
                  <span className="words">
                    {step.moves.map((move, k) => <span key={k} data-state="next" data-idle={isIdle(from + k) || undefined}>{move}</span>)}
                  </span>
                  <span className="end">{about?.grade && <Badge grade={about.grade} />}</span>
                </button>
              </li>
            );
          })}
        </ol>
        {steps.length > 0 && (
          <button className="know-button coach-way" onClick={onSeeCoach}>
            <Icon name="coach" />
            <span className="grow">
              <b>{whole ? `The coach's way takes ${count(whole.turns, 'turn')}` : "The coach's way"}</b>
              <span className="muted">{whole && review.isSolved ? `You took ${review.turns}.` : 'From the same scramble to the end.'}</span>
            </span>
            <span className="change">See it</span>
          </button>
        )}
        <div className="row after">{children}</div>
      </aside>
    </>
  );
}

const ORDER = Object.keys(GRADE_NAMES) as Grade[];

function Verdict({ review, ms, copy }: { review: Review; ms?: number; copy: ReactNode }) {
  const { steps, accuracy, turns, rotations } = review;
  const idle = wastedTurns(review);
  const facts = [
    ...(ms ? [`${(ms / 1000).toFixed(2)} s`] : []), count(turns, 'turn'),
    ...(rotations > 0 ? [count(rotations, 'rotation')] : []), ...(idle > 0 ? [`${idle} did nothing`] : []),
  ];
  const tally = ORDER.map((grade) => ({ grade, n: steps.filter((step) => step.grade === grade).length })).filter(({ n }) => n > 0);
  return (
    <div className="verdict">
      {steps.some(({ grade }) => grade) && <p className="accuracy"><b>{accuracy}%</b> <span className="muted">accuracy</span></p>}
      <ul>{tally.map(({ grade, n }) => <li key={grade}><Badge grade={grade} /> {n}<span className="hidden"> {GRADE_NAMES[grade]}</span></li>)}</ul>
      <p className="muted facts">{facts.join(' · ')}</p>
      {copy}
    </div>
  );
}
