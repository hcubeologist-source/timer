import { count } from '../core/count';
import { opposite, SOLVED, type Stickers } from '../core/cube3';
import { countTurns, isRotation } from './cube';
import { afterMoves } from './positions';
import type { Grade, Review, ReviewStep, Slip } from './review';
import { SETS, type CoachEvent } from './sets';
import { COLOURS, sidesOf } from './words';

/* What the coach says about a solve somebody did themselves. */

export const GRADE_NAMES: Record<Grade, string> = {
  brilliant: 'Brilliant', best: 'Best', good: 'Good', inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder',
};
/** The signs that go with them in chess, where people know them from. */
export const GRADE_SIGNS: Record<Grade, string> = { brilliant: '!!', best: '★', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };
const WELL: readonly (Grade | null)[] = ['brilliant', 'best', 'good'];
export const isWell = ({ grade }: Pick<ReviewStep, 'grade'>) => WELL.includes(grade);

/** A step that leaves this many beats more or less behind than it had to is worth a word. */
const NOTABLE = 2.5;
/** Seconds without a turn that are worth a word. */
const LONG_PAUSE = 1.5;

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const list = (words: readonly string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`);
const pairName = (faces: readonly number[]) => faces.map((face) => COLOURS[face]).join(' and ');

export function titleOfStep(step: ReviewStep, bottom: number): string {
  switch (step.id) {
    case 'cross':
      return `${capital(COLOURS[bottom])} ${step.pairs.length > 0 ? 'x-cross' : 'cross'}`;
    case 'pair':
      return step.pairs.length === 1 ? `${capital(pairName(step.pairs[0]))} pair` : `${count(step.pairs.length, 'pair')} at once`;
    case 'f2l':
      return 'First two layers';
    case 'rest':
      return 'Not finished';
    case 'stage':
      return step.title!;
    default:
      return `${(step.set ?? step.id).toUpperCase()}${step.again ? ' again' : ''}`;
  }
}
/** The same in the middle of a sentence. */
const named = (step: ReviewStep, bottom: number) => {
  const title = titleOfStep(step, bottom);
  // Names in capitals and such as "The other centres" stand as they are.
  if (step.id === 'stage') return /^[A-Z]{3}/.test(title) ? title : `${/^(The|Three|Both) /.test(title) ? '' : 'the '}${title[0].toLowerCase()}${title.slice(1)}`;
  return ['oll', 'pll', 'll'].includes(step.id) ? (step.again ? `the ${['second', 'third'][step.again - 1] ?? 'last'} ${step.id.toUpperCase()}` : title) : `the ${title[0].toLowerCase()}${title.slice(1)}`;
};

const turnsIn = (moves: readonly string[]) => countTurns(moves);
const wasted = ({ moves, waste }: Pick<Review, 'moves' | 'waste'>, from: number, to: number) =>
  waste.filter((own) => own.from >= from && own.from < to).reduce((sum, own) => sum + turnsIn(moves.slice(own.from, own.to)) - own.instead.length, 0);
/** Turns in the whole solve that were not needed for anything. */
export const wastedTurns = (review: Pick<Review, 'moves' | 'waste'>) => wasted(review, 0, review.moves.length);

function crossNotes({ turns, shortest = turns, pairs, outlook, grade, best }: ReviewStep): string[] {
  const notes = [turns <= shortest ? `${count(turns, 'turn')}, the fewest there are.` : `${count(turns, 'turn')}, and ${shortest} would do.`];
  if (pairs.length > 0) notes.push(`${pairs.length === 1 ? 'A pair' : count(pairs.length, 'pair')} came along with it.`);
  if (outlook > NOTABLE) notes.push('It left harder pairs than it had to.');
  else if (outlook < -NOTABLE) notes.push('It set the pairs up well.');
  if (best && turns <= shortest + 1 && outlook <= NOTABLE && grade !== 'best') notes.push('The turns were awkward ones.');
  return notes;
}

function pairNotes({ turns, same, best, rotations, outlook, grade, misplaced, lostPairs, to, set }: ReviewStep, moves: readonly string[]): string[] {
  const notes: string[] = [];
  if (misplaced) {
    notes.push(`It went in ${misplaced.isOtherSlot ? 'at the wrong slot' : 'the wrong way round'} first and had to come out again, which took ${count(turnsIn(moves.slice(misplaced.after, to)), 'turn')}.`);
  }
  if (lostPairs) notes.push(`The ${list(lostPairs.map(pairName))} ${lostPairs.length === 1 ? 'pair' : 'pairs'} came out on the way and had to go in again.`);
  if (same) {
    const fewer = turns - turnsIn(same.moves);
    notes.push(fewer > 0 ? `This pair goes in with ${count(turnsIn(same.moves), 'turn')} instead of ${turns}.` : 'There is an easier way to put this pair in.');
  }
  if (best?.colours) notes.push(`The ${pairName(best.colours)} pair was easier from here.`);
  if (rotations > 0 && !isWell({ grade })) notes.push(rotations === 1 ? 'The whole cube was turned on the way.' : `The whole cube was turned ${rotations} times on the way.`);
  if (outlook > NOTABLE) notes.push('It left the next pieces in worse places.');
  else if (outlook < -NOTABLE) notes.push('It set up what comes next well.');
  if (set) notes.unshift(set === 'zbls' ? 'ZBLS, which gets the edges on top right with the last pair.' : `${SETS[set]}, which makes the top flat with the last pair.`);
  if (notes.length === (set ? 1 : 0)) notes.push(grade === 'brilliant' ? 'Better than what the coach had found.' : grade === 'best' ? 'There was nothing easier.' : 'Close to the best there was.');
  return notes;
}

/** A part of a solve of another puzzle than the 3x3. */
function stageNotes({ turns, coachTurns = turns, outlook, grade, best, title = '', part }: ReviewStep): string[] {
  if (!grade) return title === 'Tips' ? ['The tips are the same for everybody.'] : [];
  if (title === 'AUF') return [`${count(turns, 'turn')} to finish.`];
  const isTop = part === 2 || part === 3;
  const notes = [
    coachTurns < turns && best ? `${count(turns, 'turn')}, and ${coachTurns} would do.`
    : best ? `${count(turns, 'turn')}, but there is an easier way.`
    : grade === 'brilliant' ? `${count(turns, 'turn')}, better than what the coach had found.`
    : coachTurns < turns ? `${count(turns, 'turn')}, close to the best there was.`
    : `${count(turns, 'turn')}, and ${isTop ? 'there is no easier algorithm' : 'there was nothing easier'}.`,
  ];
  if (outlook > NOTABLE) notes.push('It left what comes next in worse places.');
  else if (outlook < -NOTABLE) notes.push('It set up what comes next well.');
  return notes;
}

/** Turns until what an algorithm was for is done after all. */
function laterTurns({ id, to }: ReviewStep, { steps }: Pick<Review, 'steps'>): number {
  const later = steps.filter((step) => step.from >= to && (step.id === 'oll' || step.id === 'pll'));
  const end = id === 'oll' ? later.findIndex((step) => step.id === 'pll') : -1;
  return (end < 0 ? later : later.slice(0, end)).reduce((sum, step) => sum + step.turns, 0);
}

/** An algorithm that went wrong: which case it was, what was turned, and what that led to. */
function slipNotes({ id, caseName, isLong }: ReviewStep, slip: Slip, extra: number): string[] {
  const notes: string[] = [];
  const had = caseName ? `You had ${caseName}` : 'Only the top was left to turn';
  if (slip.meant && slip.meant === caseName) notes.push(`${had}, and did the right algorithm from the wrong side.`);
  else if (slip.meant) notes.push(`${had}, but ${caseName ? 'did' : 'you did'} the algorithm for ${slip.meant}.`);
  else notes.push(`${had}, and the algorithm did not come out right.`);
  if (isLong) notes.push('The first two layers came apart in it and had to be put back.');
  const isBack = id === 'pll' && !slip.isFlat;
  notes.push(`That left ${!slip.left ? 'another case' : slip.left === caseName ? `${slip.left} again` : slip.left}${isBack ? ', so the top had to be done again' : ''}${extra > 0 ? `, and took ${count(extra, 'more turn')}` : ''}.`);
  return notes;
}

function topNotes({ looks = 1, best, caseName, grade, isLong }: ReviewStep): string[] {
  if (isLong) return ['The first two layers came apart in it and had to be put back.'];
  if (!best) return [grade === 'brilliant' ? 'Easier than the algorithm the coach knows.' : looks > 1 ? `Done in ${looks} algorithms, which is fine here.` : 'The right algorithm, in one go.'];
  if (looks > 1) return [`It took ${looks} algorithms. ${caseName ? 'One is enough for this case.' : 'There is a shorter way.'}`];
  return ['There is an easier algorithm for this case.'];
}

/** What there is to say about a step, most important first. */
export function notesOf(step: ReviewStep, review: Review): string[] {
  const { id, from, to, turns, pause = 0, coachTurns = 0 } = step;
  if (step.isSkipped) return [];
  const notes =
    id === 'cross' ? crossNotes(step)
    : id === 'pair' ? pairNotes(step, review.moves)
    : id === 'f2l' ? [`Corners first and then edges took ${count(turns, 'turn')}. Putting them in as pairs takes about ${coachTurns}.`]
    : id === 'stage' ? stageNotes(step)
    : id === 'rest' ? [turns > 0 ? 'These turns did not finish a step.' : 'This is as far as it goes.', 'The coach shows what comes next.']
    : step.slip ? slipNotes(step, step.slip, laterTurns(step, review))
    : topNotes(step);
  if ((id === 'pair' || id === 'f2l') && !isWell(step) && review.moves.slice(from, to).some((move) => /^[FBfb]2/.test(move))) {
    notes.push('Half turns in front or at the back are awkward. Turning the whole cube first is easier.');
  }
  const idle = id === 'rest' ? 0 : wasted(review, from, to);
  if (idle > 0) notes.push(`${count(idle, 'turn')} in it did nothing.`);
  if (pause >= LONG_PAUSE) notes.push(`${pause.toFixed(1)} seconds went by before it.`);
  return notes;
}

const VERDICTS: readonly [number, string][] = [[95, 'Excellent'], [87, 'Very good'], [76, 'Good'], [60, 'Getting there'], [0, 'A lot to gain']];
export const verdictOf = (accuracy: number) => VERDICTS.find(([least]) => accuracy >= least)![1];

/** The step where the most is to be gained, if there is much at all. */
export const worstOf = ({ steps }: Pick<Review, 'steps'>): ReviewStep | undefined =>
  steps.filter((step) => step.grade && !isWell(step)).sort((a, b) => b.lost - a.lost)[0];

/** With more good steps than this, it is quicker to name the others. */
const MANY = 6;

/** The whole solve in a few sentences: what was good first. */
export function summaryOf(review: Review): string[] {
  const { steps, bottom, isSolved, lacks } = review;
  const done = steps.filter(({ grade }) => grade);
  const well = done.filter(isWell);
  const lines: string[] = [];
  if (!isSolved && lacks) lines.push(`One turn is missing at the end: ${lacks}.`);
  else if (!isSolved) lines.push(done.length > 0 ? `It is good up to ${named(done.at(-1)!, bottom)}, and not solved yet.` : 'It is not solved yet.');
  const others = done.filter((step) => !isWell(step));
  if (well.length > 0) lines.push(others.length === 0 ? 'Every step was good.' : well.length > MANY && others.length < 4 ? `Done well: all but ${list(others.map((step) => named(step, bottom)))}.` : `Done well: ${list(well.map((step) => named(step, bottom)))}.`);
  const worst = worstOf(review);
  if (worst) lines.push(`Work on ${named(worst, bottom)} first. ${notesOf(worst, review)[0]}`);
  const idle = wastedTurns(review);
  if (idle > 0) lines.push(`${count(idle, 'turn')} did nothing.`);
  return lines;
}

const FIRST_PART: Partial<Record<CoachEvent, string>> = { '222': 'finished side', '444': 'pair of centres', pyram: 'V', skewb: 'finished side' };

/** Why there are no steps to go through. */
export function whyNoSteps({ method, isSolved, moves }: Review, event: CoachEvent = '333'): string {
  const firstPart = FIRST_PART[event];
  if (method === 'roux' || method === 'zz') return `This was solved with ${method === 'roux' ? 'Roux' : 'ZZ'}. The coach only goes over cross, pairs and last layer so far, but it can tell which turns did nothing.`;
  if (moves.every(isRotation)) return 'There are no turns in it.';
  if (firstPart) return isSolved ? 'It is solved, but not in steps the coach knows.' : `There is no ${firstPart} in it yet, so there is nothing to go over. Look at the scramble and the way you held it.`;
  if (isSolved) return 'It is solved, but not by a cross, pairs and the last layer, so there are no steps to go over.';
  return 'There is no cross in it yet, so there is nothing to go over. Look at the scramble and the way you held the cube.';
}

/** How the puzzle was taken for a solve typed without saying so. `cube` is how it lay after the scramble. */
export function takenAs(taken: readonly string[], cube: Stickers, event: CoachEvent = '333'): string {
  const isPyraminx = event === 'pyram';
  if (event === 'skewb') return `Your moves fit once the whole Skewb is turned with ${taken.join(' ')}, so that comes first.`;
  // How a cube is held is the same for every size, and told by the centres of a 3x3.
  const { bottom, front } = sidesOf(afterMoves(isPyraminx ? event : '333', isPyraminx ? cube : SOLVED, taken), event);
  const where = isPyraminx ? `${COLOURS[bottom]} underneath` : `${COLOURS[opposite(bottom)]} on top`;
  return `Your moves fit a ${isPyraminx ? 'Pyraminx' : 'cube'} held with ${where} and ${COLOURS[front]} in front, so ${taken.join(' ')} comes first.`;
}
