import { useEffect, useRef } from 'react';
import { choose } from '../coach/choices';
import { countTurns } from '../coach/cube';
import type { Course } from '../coach/course';
import type { Plan, PlanStep, Style } from '../coach/plan';
import { SETS, type CoachEvent } from '../coach/sets';
import type { Tutor } from '../coach/tutor';
import { splitsOfPlan, writeSplits } from '../coach/splitsText';
import { caseNameOf, holdOf, titleOf } from '../coach/words';
import { count } from '../core/count';
import { Switch } from './Controls';
import { CopyButton } from './CopyButton';
import { listOfWords, useChoices } from './Know';
import { useLesson } from './LessonView';
import { Pieces } from './MoveLine';

const STYLES: Record<Style, string> = { easy: 'Easiest', short: 'Fewest turns', next: 'Next level' };

export const Ways = ({ plans, plan, onPick }: { plans: Plan[]; plan: Plan; onPick: (style: Style) => void }) => (
  <div className="ways" role="group" aria-label="Solutions">
    {plans.map(({ style, turns, fresh }) => (
      <button key={style} aria-pressed={plan.style === style} onClick={() => onPick(style)}>
        <span>{STYLES[style]}</span>
        <b>{turns}</b>
        <small>{fresh.length > 0 ? `turns, with ${listOfWords(fresh.map((set) => SETS[set]))}` : 'turns'}</small>
      </button>
    ))}
  </div>
);

/** What is awkward about it, in one line. */
function awkward(plan: Plan, event: CoachEvent): string {
  const moves = plan.steps.flatMap((step) => step.moves);
  const of = (letters: string) => moves.filter((move) => letters.includes(move.replace(/^\d/, '')[0])).length;
  if (event === 'pyram') {
    const [turns, backs] = [plan.rotations, of('B')];
    const parts = [...(turns > 0 ? [count(turns, 'turn') + ' of the whole puzzle'] : []), ...(backs > 0 ? [count(backs, 'B turn')] : [])];
    return parts.length > 0 ? `On the way: ${listOfWords(parts)}.` : 'Only R, U and L turns, without turning the puzzle.';
  }
  const parts = ([['cube rotation', plan.rotations], ['F turn', of('Ff')], ['B turn', of('Bb')], ['slice', of('MES')]] as const).flatMap(([what, n]) => (n > 0 ? [count(n, what)] : []));
  return parts.length > 0 ? `On the way: ${listOfWords(parts)}.` : 'Only R, U, L and D turns, without turning the cube.';
}

export const Piece = ({ step }: { step: PlanStep }) =>
  step.pieces || step.colours ? <Pieces pieces={step.pieces ?? [step.colours!]} /> : null;

/** Says what a covered step is without giving away how it is done. */
export const coveredTitle = (step: PlanStep) => (step.id === 'cross' ? 'Cross' : step.id === 'pair' ? 'Next pair' : step.id === 'v' ? 'First side' : step.name);

export function Steps({ tutor, lesson, scramble, follows, onLook }: { tutor: Tutor; lesson: Course; scramble: string; follows: boolean; onLook: () => void }) {
  const { done, shown, step: now } = useLesson(tutor, lesson);
  const { covered } = useChoices();
  const { event, plan, starts, steps } = lesson;
  const goTo = (step: number) => {
    // A cube in the hands says itself where it is.
    if (follows) return;
    onLook();
    tutor.goTo(starts[step], step);
  };
  const list = useRef<HTMLOListElement>(null);
  // While it plays, the step on screen stays in sight. On a phone the page itself scrolls, and is left alone.
  useEffect(() => {
    const box = list.current?.closest<HTMLElement>('.solution');
    const own = list.current?.children[now];
    if (!box || !own || box.scrollHeight <= box.clientHeight || !/auto|scroll/.test(getComputedStyle(box).overflowY)) return;
    const [a, b] = [own.getBoundingClientRect(), box.getBoundingClientRect()];
    if (a.top < b.top + 8 || a.bottom > b.bottom - 60) box.scrollBy({ top: a.top - b.top - b.height * 0.4, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [now]);
  return (
    <>
      <div className="steps-head">
        <p className="muted">{awkward(plan, event)}</p>
        <CopyButton of={() => writeSplits(event, scramble, lesson.cubes[0], splitsOfPlan(steps, plan))} />
        <label>
          <span>Hide until I ask</span>
          <Switch label="Hide the moves until I ask" value={covered} onChange={(covered) => choose({ covered })} />
        </label>
      </div>
      <ol className="coach-steps" ref={list}>
        {steps.map((step, i) => {
          const much = shown[i];
          const name = much > 0 && step.id !== 'pair' ? caseNameOf(step) : undefined;
          const held = step.id === 'hold' ? lesson.heldAt(starts[1]) : null;
          const small = held ? holdOf(held, event) : name;
          const isNow = i === now;
          return (
            <li key={i} data-part={step.part} data-now={isNow}>
              <button onClick={() => goTo(i)} aria-current={isNow ? 'step' : undefined}>
                <span className="step-name">
                  {much > 0 ? titleOf(step, plan) : coveredTitle(step)}
                  {much > 0 && <> <Piece step={step} /></>}
                  {small && <small>{small}</small>}
                </span>
                <span className="words">
                  {much === 2 ? step.moves.map((move, k) => (
                    <span key={k} data-state={starts[i] + k < done ? 'done' : isNow && starts[i] + k === done ? 'now' : 'next'}>{move}</span>
                  )) : <span className="muted">covered</span>}
                </span>
                <span className="muted">{step.id === 'hold' ? '' : countTurns(step.moves)}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </>
  );
}
