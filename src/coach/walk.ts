import type { Stickers } from '../core/cube3';
import { Course, CUBE4_PUZZLE, PYRAMINX_PUZZLE, SKEWB_PUZZLE } from './course';
import { holdIndexOf, upright } from './guide';
import { Lesson } from './lesson';
import type { Plan, PlanStep } from './plan';
import { afterMoves } from './positions';
import { isLikeCube3, type CoachEvent } from './sets';

/** Any moves as something to go through on screen, from a puzzle as it is held. */
export function walkOf(event: CoachEvent, steps: PlanStep[], cube: Stickers, bottom = 3): Course {
  const isSmall = isLikeCube3(event);
  const plan: Plan = { style: 'easy', hold: isSmall ? holdIndexOf(cube) : 0, bottom, steps, turns: 0, rotations: 0, beats: 0, price: 0, fresh: [] };
  if (isSmall) return new Lesson(plan, upright(cube), plan.hold, event);
  const cubes = steps.flatMap(({ moves }) => moves).reduce((all, move) => [...all, afterMoves(event, all.at(-1)!, [move])], [cube]);
  // Which moves can be read is settled by the event, so each of them is a puzzle for any turn here.
  if (event === 'skewb') return new Course(event, plan, steps, cubes, SKEWB_PUZZLE) as Course;
  return event === 'pyram' ? new Course(event, plan, steps, cubes, PYRAMINX_PUZZLE) as Course : new Course(event, plan, steps, cubes, CUBE4_PUZZLE) as Course;
}
