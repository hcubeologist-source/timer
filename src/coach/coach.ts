import { solveCfop, type Search } from './cfop';
import { fromColours, isRotation } from './cube';
import { handsFor, withHands } from './hands';
import { solveFour } from './fourByFour';
import { listsOf } from './lists';
import type { Answer, Plan, Question } from './plan';
import { solvePyraminx } from './pyraminx';
import { nextSets, type SetId } from './sets';
import { solveSkewb } from './skewb';
import { solveTwo, type Wish } from './twoByTwo';

/** How closely to look: at first only enough to tell which colour is worth it. */
const GLANCE = { crosses: 14, beam: 36 };
export const CLOSE = { crosses: 40, beam: 120 };
/** Colours looked at closely, out of those somebody builds on. */
const COLOURS_KEPT = 2;

/** Somebody who has the cross and only has to turn the cube for the first pair has no cross to do. */
export function tidy(plan: Plan): Plan {
  const [first, second, ...rest] = plan.steps;
  if (!second || !first.moves.every(isRotation)) return plan;
  return { ...plan, steps: [{ ...second, moves: [...first.moves, ...second.moves], cost: (first.cost ?? 0) + (second.cost ?? 0) }, ...rest] };
}

const movesOf = (plan: Plan) => `${plan.hold} ${plan.steps.map(({ moves }) => moves.join(' ')).join(' ')}`;
const cheapest = (plans: (Plan | null)[]) =>
  plans.reduce((best, plan) => (plan && (!best || plan.price < best.price) ? plan : best), null);

/**
 * Up to three solutions: the easiest, the shortest, and one that uses what comes next for this person. There
 * are none for a solved cube, and only for that.
 */
export const answer = (question: Question): Answer => withHands(handsFor(question.event, question.hand), () => answerFor(question));

function answerFor(question: Question): Answer {
  if (question.event === 'pyram') return solvePyraminx(question);
  if (question.event === 'skewb') return solveSkewb(question);
  if (question.event === '444') return solveFour(question);
  const { event, cube: colours, colours: bottoms, sets, unknown, hold } = question;
  const cube = fromColours(colours);
  if (!cube) throw new Error('No cube looks like this');
  if (cube.every((sticker, i) => Math.floor(sticker / 9) === Math.floor(i / 9))) return { plans: [] };
  const known = new Set(unknown);
  const own = new Set(sets);
  const wishes: Wish[] = [{ style: 'easy', sets: own }];
  // Somebody in the middle of a solve needs one way on, and soon.
  const fresh = hold === undefined ? nextSets(event, sets) : [];
  if (hold === undefined) wishes.push({ style: 'short', sets: own });
  if (fresh.length > 0) wishes.push({ style: 'easy', sets: new Set([...sets, ...fresh]) });

  const plans = event === '222' ? solveTwo({ cube, bottoms, unknown: known, wishes }) : (() => {
    const search = (bottom: number, wish: Wish, look: typeof CLOSE) =>
      solveCfop({ cube, bottom, ...wish, unknown: known, hold, ...look } satisfies Search);
    let favourites = bottoms;
    if (bottoms.length > COLOURS_KEPT) {
      const glances = bottoms.map((bottom) => search(bottom, wishes[0], GLANCE)).filter((plan) => plan !== null);
      favourites = glances.sort((a, b) => a.price - b.price).slice(0, COLOURS_KEPT).map(({ bottom }) => bottom);
    }
    return wishes.map((wish) => cheapest(favourites.map((bottom) => search(bottom, wish, CLOSE))));
  })();

  if (!plans[0]) {
    // Better a way with something new in it, or on another colour, than none.
    if (unknown.length > 0) return answer({ ...question, unknown: [] });
    if (bottoms.length < 6) return answer({ ...question, colours: [0, 1, 2, 3, 4, 5], hold: undefined });
    throw new Error('No solution was found for this cube');
  }
  // Not every position is looked at, so now and then the easiest one is also the shortest found.
  if (plans[0] && plans[1] && plans[1].turns >= plans[0].turns) plans[1] = null;
  const next = plans[2];
  if (next) {
    const used = fresh.filter((set) => next.steps.some((step) => step.set === set || (set === 'xcross' && (step.facts.extra ?? 0) > 0)));
    plans[2] = used.length > 0 ? { ...next, style: 'next', fresh: used } : null;
  }
  const seen = new Set<string>();
  return {
    plans: plans.filter((plan): plan is Plan => {
      if (!plan || seen.has(movesOf(plan))) return false;
      seen.add(movesOf(plan));
      return true;
    }).map(tidy),
  };
}

/** Everything a set is made of can be left out case by case. */
export const hasCases = (set: SetId) => listsOf(set).length > 0;
