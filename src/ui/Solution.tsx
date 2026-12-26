import { choose } from '../coach/choices';
import { countTurns } from '../coach/cube';
import type { Lesson } from '../coach/lesson';
import type { Plan, PlanStep, Style } from '../coach/plan';
import { SETS } from '../coach/sets';
import type { Tutor } from '../coach/tutor';
import { caseNameOf, holdOf, titleOf } from '../coach/words';
import { count } from '../core/count';
import { FACES } from '../core/cubeNet';
import { Switch } from './Controls';
import { listOfWords, useChoices } from './Know';
import { useLesson } from './LessonView';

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
function awkward(plan: Plan): string {
  const moves = plan.steps.flatMap((step) => step.moves);
  const of = (letters: string) => moves.filter((move) => letters.includes(move[0])).length;
  const parts = ([['cube rotation', plan.rotations], ['F turn', of('Ff')], ['B turn', of('Bb')], ['slice', of('MES')]] as const).flatMap(([what, n]) => (n > 0 ? [count(n, what)] : []));
  return parts.length > 0 ? `On the way: ${listOfWords(parts)}.` : 'Only R, U, L and D turns, without turning the cube.';
}

export const Piece = ({ step }: { step: PlanStep }) =>
  step.colours ? (
    <span className="piece" aria-hidden="true">
      {step.colours.map((face) => <i key={face} data-face={FACES[face]} />)}
    </span>
  ) : null;

/** Says what a covered step is without giving away how it is done. */
export const coveredTitle = (step: PlanStep) => (step.id === 'cross' ? 'Cross' : step.id === 'pair' ? 'Next pair' : step.name);

export function Steps({ tutor, lesson, follows, isCube3, onLook }: { tutor: Tutor; lesson: Lesson; follows: boolean; isCube3: boolean; onLook: () => void }) {
  const { done, shown, step: now } = useLesson(tutor, lesson);
  const { covered } = useChoices();
  const { plan, starts, steps } = lesson;
  const goTo = (step: number) => {
    // A cube in the hands says itself where it is.
    if (follows) return;
    onLook();
    tutor.goTo(starts[step], step);
  };
  return (
    <>
      <div className="steps-head">
        <p className="muted">{awkward(plan)}</p>
        <label>
          <span>Hide until I ask</span>
          <Switch label="Hide the moves until I ask" value={covered} onChange={(covered) => choose({ covered })} />
        </label>
      </div>
      <ol className="coach-steps">
        {steps.map((step, i) => {
          const much = shown[i];
          const name = much > 0 && step.id !== 'pair' ? caseNameOf(step) : undefined;
          const small = step.id === 'hold' && isCube3 ? holdOf(lesson.guide.cubes[starts[1]]) : name;
          const isNow = i === now;
          return (
            <li key={i} data-part={step.part} data-now={isNow}>
              <button onClick={() => goTo(i)} aria-current={isNow ? 'step' : undefined}>
                <span className="step-name">
                  {much > 0 ? titleOf(step, plan) : coveredTitle(step)}
                  {much > 0 && <Piece step={step} />}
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
