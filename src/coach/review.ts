import { applyTurn, faceTurn, HOLDS, parseAlg, SOLVED, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { nameOll, namePll } from '../core/lastLayer';
import { readNaturally, writeMoves, type Turn } from '../core/recording';
import { splitSolve, type Method } from '../core/steps';
import { crossLook, hasCross, HOLD_MOVES, isLook, openSlots, pairsFrom, SLOT_FACES, SLOTS, solveCfop, SPIN_BEATS, toil, type Search } from './cfop';
import { CLOSE, tidy } from './coach';
import { countTurns, fromColours, heldAs, isRotation, undone, type Cube } from './cube';
import { holdIndexOf, reportsOf, rotationBetween, upright } from './guide';
import { avoided, LOOK, LOOK_PAIR, LOST_SIGHT, SAME_PIECE, SEARCH, STUCK } from './judge';
import { casesOf } from './lists';
import type { Plan, PlanStep } from './plan';
import type { SetId } from './sets';

/*
 * Goes over a solve somebody did, the way chess programs go over a game. The worth of a position is what the
 * coach would still need from there. So a step costs what it took to do, and what it left for later, and that
 * is held against the best there was from the same position. Somebody's own way is followed all along.
 */

export type Grade = 'brilliant' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
/** Beats a step may lose for each grade. Better than the coach by the first one is brilliant. */
const GRADES: readonly [Grade, number][] = [['brilliant', -3], ['best', 1.5], ['good', 4], ['inaccuracy', 7.5], ['mistake', 12], ['blunder', Infinity]];
const gradeOf = (lost: number): Grade => GRADES.find(([, most]) => lost <= most)![0];
const worse = (a: Grade, b: Grade) => GRADES.findIndex(([grade]) => grade === a) > GRADES.findIndex(([grade]) => grade === b);
/** How much of what a step leaves for later somebody could have seen. */
const FORESEEN = 0.6;
/** The cross is long and there are thousands of ways to it, so more is forgiven. */
const CROSS_WEIGHT = 1.6;
/** An easier way that saves less than this is no news. */
const WORTH_SAYING = 1.6;
/** What a last pair saves that makes the top flat on purpose, and one that only turns the edges. */
const SAVES = { flat: 11, edges: 2.5 };
/** A smart cube cannot feel being turned as a whole, so in a recording that is a guess and counts for less. */
const GUESSED = 0.5;
const LOOKED = { crosses: 40, beam: 90 };

export interface ReviewQuestion {
  /** The scrambled cube, white on top and green in front. */
  cube: Stickers;
  /** What a smart cube recorded, or the moves as somebody typed them. */
  solve: { turns: readonly Turn[] } | { moves: readonly string[] };
  sets: readonly SetId[];
  unknown: readonly string[];
}

/** Moves that did nothing, or that fewer would have done. */
export interface Waste {
  /** Places in the list of moves, the last one not included. */
  from: number;
  to: number;
  instead: string[];
}

export interface ReviewStep {
  id: 'cross' | 'pair' | 'f2l' | 'oll' | 'pll' | 'rest';
  part: number;
  /** Which of the pairs it is, counting from one. */
  pair?: number;
  caseName?: string;
  /** Colours of each pair it added. */
  pairs: number[][];
  from: number;
  to: number;
  turns: number;
  /** Null for moves that did not finish anything, and for a step that fell out. */
  grade: Grade | null;
  /** Beats lost to the best there was. */
  lost: number;
  /** How many beats of that are the cube it left behind. */
  outlook: number;
  /** The same pair, only easier. */
  same?: PlanStep;
  /** What the coach would have done here. Missing if it was just that. */
  best?: PlanStep;
  /** How many turns the coach takes for all of it, for two layers done one after the other. */
  coachTurns?: number;
  /** How many algorithms it took. */
  looks?: number;
  /** Turns of the whole cube within it. */
  rotations: number;
  /** Nothing had to be done for it. */
  isSkipped?: boolean;
  /** Cross: the fewest turns it can be done in, and the pairs that came along. */
  shortest?: number;
  /** Seconds without a turn before it. Only a recording has them. */
  pause?: number;
}

export interface Review {
  method: Method | null;
  /** Everything that was turned, beginning with how the cube was taken after the scramble. */
  moves: string[];
  steps: ReviewStep[];
  waste: Waste[];
  turns: number;
  rotations: number;
  /** From 0 to 100: how much of it was as good as it could be. */
  accuracy: number;
  isSolved: boolean;
  /** Only the top layer has to be turned for it to be solved. */
  lacks?: string;
  /** How the coach solves the same scramble on the same colour. */
  whole?: Plan;
  /** For a solve that stops: how the coach goes on from the last step that was finished. */
  rest?: Plan;
  /** The colour it was built on. */
  bottom: number;
  /** What was typed only makes sense for a cube held another way than it is scrambled, and this is how. */
  taken?: string[];
}

/** The cube at one moment, and how it is held, as a place in HOLDS. */
interface Moment {
  real: Stickers;
  cube: Cube;
  hold: number;
}

const isSame = (a: Stickers, b: Stickers) => a.every((colour, i) => colour === b[i]);
const isTop = (move: string) => move[0] === 'U' || isRotation(move);

/** The way of holding the cube in which the moves come to the best end. As scrambled, unless another is clearly better. */
function holdFor(cube: Stickers, moves: readonly string[]): number {
  const turns = moves.flatMap(parseAlg);
  const solves = (hold: number) => isSame(upright(turns.reduce(applyTurn, HOLDS[hold].turns.reduce(applyTurn, cube))), SOLVED);
  const solving = HOLDS.findIndex((_, hold) => solves(hold));
  if (solving >= 0) return solving;
  const reach = HOLDS.map((_, hold) => Math.max(...momentsOf(cube, moves, hold).map(({ cube }) => Math.max(...[0, 1, 2, 3, 4, 5].map((bottom) => stageOf(cube, bottom))))));
  const best = reach.indexOf(Math.max(...reach));
  return reach[best] > reach[0] + 1 ? best : 0;
}

function momentsOf(cube: Stickers, moves: readonly string[], hold: number): Moment[] {
  let held = HOLDS[hold].turns.reduce(applyTurn, cube);
  const moment = (): Moment => {
    const real = upright(held);
    return { real, cube: fromColours(real)!, hold: holdIndexOf(held) };
  };
  const all = [moment()];
  for (const move of moves) {
    held = parseAlg(move).reduce(applyTurn, held);
    all.push(moment());
  }
  return all;
}

const holdOn = (bottom: number) => HOLDS.findIndex(({ faces }) => faces[bottom] === 3);
const heldOn = (cube: Cube, bottom: number) => heldAs(cube, HOLD_MOVES[holdOn(bottom)]);
/** Colours of the pairs that are in. */
const pairsOf = (held: Cube, bottom: number) => {
  const { faces } = HOLDS[holdOn(bottom)];
  const open = openSlots(held);
  return SLOT_FACES.flatMap((slot, i) => (open.includes(i) ? [] : [slot.map((face) => faces.indexOf(face))]));
};
const keyOf = (colours: readonly number[]) => colours.toSorted().join();

/** How far a cube is: 0 without a cross, then one more for it, for each pair, the top and the end. */
function stageOf(cube: Cube, bottom: number): number {
  const held = heldOn(cube, bottom);
  if (!hasCross(held)) return 0;
  const pairs = 4 - openSlots(held).length;
  if (pairs < 4) return 1 + pairs;
  return !isLook(held, 'flat') ? 5 : held.every((sticker, place) => sticker === place) ? 7 : 6;
}

/** Where steps end, as numbers of moves done. */
function marksOf(moves: readonly string[], moments: readonly Moment[], bottom: number): { stage: number; at: number }[] {
  const marks: { stage: number; at: number }[] = [];
  let at = 0;
  for (let wanted = 1; wanted <= 7; wanted++) {
    const next = moments.findIndex(({ cube }, i) => i >= at && stageOf(cube, bottom) >= wanted);
    if (next < 0) break;
    at = next;
    // An algorithm that tips the cube over ends with tipping it back.
    let end = next;
    while (end < moves.length && isRotation(moves[end]) && HOLDS[moments[end].hold].faces[bottom] !== 3) end++;
    if (HOLDS[moments[end].hold].faces[bottom] === 3) at = end;
    marks.push({ stage: wanted, at });
  }
  return marks;
}

/**
 * Turns that lead back to where the cube was, and turns of one layer that could have been one. Only within a
 * step: that the end of one and the start of the next go together is something nobody has to see coming.
 */
export function wasteOf(moves: readonly string[], moments: readonly Pick<Moment, 'real'>[], starts: readonly number[] = []): Waste[] {
  const ends = [...new Set([0, ...starts, moves.length])].sort((a, b) => a - b);
  return ends.slice(1).flatMap((to, i) => wasteIn(moves.slice(ends[i], to), moments.slice(ends[i], to + 1)).map((own) => ({ ...own, from: own.from + ends[i], to: own.to + ends[i] })));
}

function wasteIn(moves: readonly string[], moments: readonly Pick<Moment, 'real'>[]): Waste[] {
  const waste: Waste[] = [];
  const keys = moments.map(({ real }) => real.join(''));
  for (let i = 0; i < moves.length; i++) {
    const back = keys.lastIndexOf(keys[i]);
    if (back > i && countTurns(moves.slice(i, back)) > 0) {
      const own = moves.slice(i, back);
      const first = own.findIndex((move) => !isRotation(move));
      const last = own.findLastIndex((move) => !isRotation(move));
      waste.push({ from: i + first, to: i + last + 1, instead: [] });
      i = back - 1;
      continue;
    }
    // A run of turns about one axis, in which two of one side come together.
    if (!'URFDLB'.includes(moves[i][0])) continue;
    const axis = FACES.indexOf(moves[i][0]) % 3;
    let to = i;
    while (to < moves.length && 'URFDLB'.includes(moves[to][0]) && FACES.indexOf(moves[to][0]) % 3 === axis) to++;
    const run = moves.slice(i, to);
    const amounts = new Map<string, number>();
    for (const move of run) amounts.set(move[0], ((amounts.get(move[0]) ?? 0) + (move[1] === '2' ? 2 : move[1] === "'" ? 3 : 1)) % 4);
    const instead = [...amounts].flatMap(([face, amount]) => (amount === 0 ? [] : [face + ['', '', '2', "'"][amount]]));
    if (instead.length < run.length) waste.push({ from: i, to, instead });
    i = to - 1;
  }
  return waste;
}

/** The colour that somebody got furthest on, and soonest. Null without any cross. */
function builtOn(moves: readonly string[], moments: readonly Moment[]): number | null {
  const all = [0, 1, 2, 3, 4, 5].map((bottom) => ({ bottom, marks: marksOf(moves, moments, bottom) })).filter(({ marks }) => marks.length > 0);
  all.sort((a, b) => b.marks.length - a.marks.length || a.marks.at(-1)!.at - b.marks.at(-1)!.at);
  return all[0]?.bottom ?? null;
}

/** Leading turns of the whole cube, and the rest without any at the end. */
function parted(moves: readonly string[]) {
  const start = moves.findIndex((move) => !isRotation(move));
  if (start < 0) return { lead: moves.slice(), rest: [] };
  const end = moves.findLastIndex((move) => !isRotation(move));
  return { lead: moves.slice(0, start), rest: moves.slice(start, end + 1) };
}
const spinCost = (lead: readonly string[], isGuessed: boolean) =>
  (isGuessed ? GUESSED : 1) * lead.reduce((sum, move) => sum + (move[0] === 'y' ? SPIN_BEATS + (move[1] === '2' ? 0.6 : 0) : 2.5 + LOST_SIGHT), 0);
/** Turning it, and finding things again after turning the whole cube halfway. */
const doing = (rest: readonly string[]) => toil(rest) + rest.filter(isRotation).length * LOST_SIGHT;
/** Turns avoided while adding pairs. In a recording, the whole cube may have been turned instead, which cannot be seen. */
const avoiding = (rest: readonly string[], isGuessed: boolean) => (isGuessed ? Math.min(avoided(rest), GUESSED * SPIN_BEATS) : avoided(rest));

const withoutAuf = (moves: readonly string[]) => {
  const from = moves.findIndex((move) => !isTop(move));
  return from < 0 ? [] : moves.slice(from, moves.findLastIndex((move) => !isTop(move)) + 1);
};
/** Algorithms that are one to whoever knows them, however they are put together. */
const known = (() => {
  let all: Set<string> | undefined;
  return (moves: readonly string[]) => {
    all ??= new Set((['full-oll', 'full-pll', 'coll', 'zbll'] as const).flatMap((list) =>
      casesOf(list).flatMap(({ algs }) => algs.map((alg) => withoutAuf(alg.split(' ')).join(' ')))));
    return all.has(withoutAuf(moves).join(' '));
  };
})();

/** Better a way with something new in it than none. */
function wayOn(search: Search): Plan | null {
  const plan = solveCfop(search) ?? solveCfop({ ...search, unknown: new Set() });
  return plan && tidy(plan);
}

export function review({ cube, solve, sets, unknown }: ReviewQuestion): Review {
  const read = 'turns' in solve ? recorded(cube, solve.turns) : typed(cube, solve.moves);
  const { moves, moments, times } = read;
  const bottom = read.splits?.bottom ?? builtOn(moves, moments);
  const marks = bottom === null ? [] : marksOf(moves, moments, bottom);
  // Blocks are no cross and pairs, and neither is a solve in which everything falls into place at the end.
  const isStepwise = marks.length > 0 && read.method !== 'roux' && read.method !== 'zz' && !(marks.length > 4 && marks[0].at === marks[4].at);
  const method = read.method ?? (isStepwise ? 'cfop' : null);
  const waste = wasteOf(moves, moments, marks.map(({ at }) => at));
  const end = moments.at(-1)!;
  const base = {
    method, moves, waste, turns: countTurns(moves), rotations: parted(moves).rest.filter(isRotation).length, taken: read.taken,
    isSolved: isSame(end.real, SOLVED), bottom: bottom ?? 3,
  };
  if (bottom === null || !isStepwise) return { ...base, steps: [], accuracy: 0 };

  const own = new Set(sets);
  const isGuessed = times !== null;
  const search = (at: Moment, isFree = false, among: ReadonlySet<SetId> = own): Search => ({
    cube: at.cube, bottom, sets: among, unknown: new Set(unknown), style: 'easy', ...(isFree ? CLOSE : LOOKED), ...(!isFree && { hold: at.hold }),
  });
  const heldNow = ({ cube, hold }: Moment) => (HOLDS[hold].faces[bottom] === 3 ? heldAs(cube, HOLD_MOVES[hold]) : heldOn(cube, bottom));
  /** A step of the coach, done from how the cube was held there. */
  const from = (at: Moment, plan: Plan, step: PlanStep): PlanStep => ({ ...step, moves: [...rotationBetween(at.hold, plan.hold), ...step.moves] });
  const plans = new Map<number, Plan | null>();
  /** The coach's own way from somewhere in the solve. */
  const planAt = (at: number) => {
    if (!plans.has(at)) plans.set(at, moments[at].cube.every((sticker, place) => sticker === place) ? null : wayOn(search(moments[at], at === 0)));
    return plans.get(at)!;
  };
  const worth = (at: number) => planAt(at)?.price ?? 0;
  /** The last layer is judged by itself: what comes after the top is flat is not foreseen. */
  const plain = new Set([...own].filter((set) => set !== 'zbll' && set !== 'coll'));

  const pauseAt = (at: number) => (times && at > 0 && moves[at] ? Math.max(0, times[at] - times[at - 1]) / 1000 : undefined);
  const steps: ReviewStep[] = [];
  let bestSum = 0;
  let lostSum = 0;
  const push = (step: Omit<ReviewStep, 'grade' | 'turns' | 'rotations' | 'lost'> & { lost?: number; weight?: number; mostly?: Grade; grade?: null }, best = 0) => {
    const list = moves.slice(step.from, step.to);
    const { weight = 1, mostly, grade, lost = 0, ...rest } = step;
    const own = gradeOf(lost / weight);
    steps.push({
      ...rest, lost, grade: grade === null ? null : mostly && worse(own, mostly) ? mostly : own, turns: countTurns(list), rotations: parted(list).rest.filter(isRotation).length,
      pause: step.id === 'cross' ? undefined : pauseAt(step.from),
    });
    bestSum += best;
    lostSum += Math.max(0, lost);
  };

  const reached = (stage: number) => marks.find((mark) => mark.stage === stage)?.at;
  /** Steps of a plan up to where this many pairs are in, and what they cost. */
  const upTo = (plan: Plan, pairs: number, before: number) => {
    let count = before;
    let cost = 0;
    const taken: PlanStep[] = [];
    for (const step of plan.steps) {
      if (step.id !== 'cross' && step.id !== 'pair') break;
      if (taken.length > 0 && count >= pairs) break;
      taken.push(step);
      cost += step.cost ?? 0;
      count += step.id === 'pair' ? 1 : step.facts.extra ?? 0;
    }
    return { taken, cost };
  };
  const pairsIn = (at: number) => pairsOf(heldOn(moments[at].cube, bottom), bottom);

  const crossed = reached(1);
  if (crossed !== undefined) {
    const { lead, rest } = parted(moves.slice(0, crossed));
    const plan = planAt(0);
    const [before, now] = [pairsIn(0).length, pairsIn(crossed)];
    if (rest.length > 0 && plan) {
      const cost = doing(rest) + crossLook(countTurns(rest), now.length - before, own);
      const { taken, cost: bestCost } = upTo(plan, now.length, before);
      const best = bestCost + FORESEEN * (plan.price - bestCost);
      const outlook = FORESEEN * (worth(crossed) - (plan.price - bestCost));
      const lost = cost + FORESEEN * worth(crossed) - best;
      const [first] = taken;
      push({
        id: 'cross', part: 0, pairs: now, from: lead.length, to: crossed, lost, outlook, weight: CROSS_WEIGHT, shortest: plan.steps[0].facts.shortest,
        best: lost > WORTH_SAYING && first ? from(moments[lead.length], plan, first) : undefined,
      }, bestCost);
    }
  }

  const isLayered = method === 'lbl';
  let at = crossed ?? 0;
  let count = crossed === undefined ? 0 : pairsIn(crossed).length;
  if (crossed !== undefined && isLayered && reached(5) !== undefined && count < 4) {
    // Corners first and edges later, so there are no single pairs to go over. It is another way, not a mistake.
    const to = reached(5)!;
    const plan = planAt(at)!;
    const { taken, cost: bestCost } = upTo(plan, 4, count);
    const cost = segments(moves, moments, at, to, bottom, 1).reduce((sum, { rest, lead }) => sum + LOOK_PAIR + spinCost(lead, isGuessed) + doing(rest) + avoiding(rest, isGuessed), 0);
    const outlook = FORESEEN * (worth(to) - (plan.price - bestCost));
    push({ id: 'f2l', part: 1, pairs: [], from: at, to, lost: cost + outlook - bestCost, outlook, weight: 4 - count, mostly: 'inaccuracy', coachTurns: countTurns(taken.flatMap((step) => step.moves)), best: from(moments[at], plan, taken[0]) }, bestCost);
    [at, count] = [to, 4];
  }
  while (crossed !== undefined && count < 4) {
    const to = reached(count + 2);
    if (to === undefined) break;
    const before = pairsIn(at).map(keyOf);
    const now = pairsIn(to);
    const fresh = now.filter((pair) => !before.includes(keyOf(pair)));
    const plan = planAt(at);
    if (plan && to > at) {
      const { lead, rest } = parted(moves.slice(at, to));
      const held = heldNow(moments[at]);
      const where = undone(held);
      const { faces } = HOLDS[HOLDS[moments[at].hold].faces[bottom] === 3 ? moments[at].hold : holdOn(bottom)];
      const looks = fresh.map((pair) => {
        const slot = SLOT_FACES.findIndex((slot) => keyOf(slot.map((face) => faces.indexOf(face))) === keyOf(pair));
        const [corner, edge] = [where[SLOTS[slot].corner], where[SLOTS[slot].edge]];
        const isStuck = [corner, edge].some((place) => SLOTS.some((other, i) => i !== slot && (SAME_PIECE[other.corner].includes(place) || SAME_PIECE[other.edge].includes(place))));
        return LOOK_PAIR + SEARCH[corner] + SEARCH[edge] + (isStuck ? STUCK : 0);
      });
      // Making the top flat with the last pair is seen beforehand by whoever knows how, and it is an algorithm then.
      const top = now.length === 4 ? heldOn(moments[to].cube, bottom) : null;
      const saves = !top ? 0 : isLook(top, 'flat') && ['wv', 'sv', 'vls'].some((set) => own.has(set as SetId)) ? SAVES.flat : own.has('zbls') && isLook(top, 'edges') ? SAVES.edges : 0;
      const cost = looks.reduce((sum, look) => sum + look, 0) + spinCost(lead, isGuessed) + doing(rest) + (saves > 0 ? 0 : avoiding(rest, isGuessed));
      const { taken, cost: bestCost } = upTo(plan, now.length, count);
      const best = bestCost + FORESEEN * (plan.price - bestCost);
      const later = worth(to);
      let lost = cost + FORESEEN * later - best;
      if (top) lost = Math.min(lost, cost - bestCost - saves);
      const key = fresh.length === 1 ? keyOf(fresh[0]) : '';
      const [first] = taken;
      const easier = key ? pairsFrom({ ...search(moments[at]), hold: HOLDS[moments[at].hold].faces[bottom] === 3 ? moments[at].hold : holdOn(bottom) }).find(({ colours }) => keyOf(colours!) === key) : undefined;
      const isEasier = easier !== undefined && easier.cost! < cost - WORTH_SAYING;
      const isOther = first !== undefined && (first.id !== 'pair' || keyOf(first.colours ?? []) !== key);
      push({
        id: 'pair', part: 1, pair: count + 1, pairs: fresh, from: at, to, lost, outlook: FORESEEN * (later - (plan.price - bestCost)),
        same: isEasier ? { ...easier, moves: [...(HOLDS[moments[at].hold].faces[bottom] === 3 ? [] : rotationBetween(moments[at].hold, holdOn(bottom))), ...easier.moves] } : undefined,
        best: lost > WORTH_SAYING && isOther ? from(moments[at], plan, first) : undefined,
      }, bestCost);
    }
    [at, count] = [to, now.length];
  }

  const flat = reached(6);
  const lacks = base.isSolved ? undefined : ['U', 'U2', "U'"].find((move) => isSame(upright(parseAlg(move).reduce(applyTurn, HOLDS[holdOn(bottom)].turns.reduce(applyTurn, end.real))), SOLVED));
  const solved = reached(7) ?? (lacks && flat !== undefined ? moves.length : undefined);
  if (count === 4 && flat !== undefined) {
    const caseName = nameOll(moments[at].real, bottom) ?? undefined;
    const isAtOnce = solved === flat;
    if (isLook(heldOn(moments[at].cube, bottom), 'flat')) push({ id: 'oll', part: 2, pairs: [], from: at, to: at, outlook: 0, grade: null, isSkipped: true });
    else {
      const plan = wayOn(search(moments[at], false, plain))!;
      const { cost, looks } = algorithms(moves, moments, at, flat, bottom, own, 'oll', isGuessed);
      const wanted = plan.steps.filter(({ part }) => part === 2);
      const bestCost = wanted.reduce((sum, step) => sum + step.cost!, 0);
      let [lost, best] = [cost - bestCost, bestCost];
      // All of the last layer at once may have been on purpose.
      const whole = isAtOnce ? planAt(at) : null;
      if (whole && (own.has('zbll') || own.has('coll'))) {
        const total = whole.steps.reduce((sum, step) => sum + step.cost!, 0);
        if (cost - total < lost) [lost, best] = [cost - total, total];
      }
      push({ id: 'oll', part: 2, pairs: [], from: at, to: flat, caseName, lost, outlook: 0, looks, best: lost > WORTH_SAYING && wanted[0] ? from(moments[at], plan, { ...wanted[0], moves: wanted.flatMap((step) => step.moves) }) : undefined }, best);
    }
    at = flat;
    if (solved !== undefined) {
      const caseName = namePll(moments[at].real, bottom) ?? undefined;
      const list = moves.slice(at, solved);
      if (withoutAuf(list).length === 0) {
        push({ id: 'pll', part: 3, pairs: [], from: at, to: solved, outlook: 0, grade: null, isSkipped: true });
      } else {
        const plan = wayOn(search(moments[at], false, plain))!;
        const { cost, looks } = algorithms(moves, moments, at, solved, bottom, own, 'pll', isGuessed);
        const bestCost = plan.steps.reduce((sum, step) => sum + step.cost!, 0);
        const lost = cost - bestCost;
        push({ id: 'pll', part: 3, pairs: [], from: at, to: solved, caseName, lost, outlook: 0, looks, best: lost > WORTH_SAYING ? from(moments[at], plan, { ...plan.steps[0], moves: plan.steps.flatMap((step) => step.moves) }) : undefined }, bestCost);
      }
      at = solved;
    }
  }

  const isOver = solved !== undefined && (base.isSolved || lacks !== undefined);
  // Turning the whole cube once it is solved is part of the end.
  if (isOver && steps.length > 0) steps.at(-1)!.to = moves.length;
  const onward = isOver ? undefined : planAt(at) ?? undefined;
  if (onward) push({ id: 'rest', part: -1, pairs: [], from: at, to: moves.length, outlook: 0, grade: null, best: from(moments[at], onward, onward.steps[0]) });
  return {
    ...base, steps, lacks,
    accuracy: bestSum > 0 ? Math.round((100 * bestSum) / (bestSum + lostSum)) : 0,
    whole: planAt(0) ?? undefined,
    rest: onward,
  };
}

/** Stretches of the last layer after each of which the first two are whole again, so each is an algorithm. */
function segments(moves: readonly string[], moments: readonly Moment[], from: number, to: number, bottom: number, stage: number) {
  const list: { lead: string[]; rest: string[] }[] = [];
  let start = from;
  for (let at = from + 1; at <= to; at++) {
    if (at < to && stageOf(moments[at].cube, bottom) < stage) continue;
    const own = moves.slice(start, at);
    // Turns of the top alone are part of the algorithm after them, or of the last one.
    if (own.every(isTop) && at < to) continue;
    if (own.every(isTop) && list.length > 0) list.at(-1)!.rest.push(...own);
    else list.push(parted(own));
    start = at;
  }
  return list;
}

/** What somebody's algorithms for a look at the top cost, and how many there were. */
function algorithms(moves: readonly string[], moments: readonly Moment[], from: number, to: number, bottom: number, sets: ReadonlySet<SetId>, look: 'oll' | 'pll', isGuessed: boolean) {
  const parts = segments(moves, moments, from, to, bottom, 5);
  const looks = known(moves.slice(from, to)) ? 1 : parts.length;
  const [full, basic] = [`full-${look}`, `2-look-${look}`] as const;
  const turning = parts.reduce((sum, { lead, rest }) => sum + spinCost(lead, isGuessed) + doing(rest), 0);
  return { looks, cost: turning + (looks > 1 ? looks * LOOK[basic]! : LOOK[sets.has(full) ? full : basic]!) };
}

function typed(cube: Stickers, written: readonly string[]) {
  const hold = holdFor(cube, written);
  const taken = rotationBetween(0, hold);
  const moves = [...taken, ...written];
  const moments = momentsOf(cube, moves, 0);
  let held = cube;
  const turns = moves.flatMap((move, i) => {
    const reports = reportsOf(move, held).map(({ face, amount }, k): Turn => ({ face, amount, at: i * 1000 + k * 10 }));
    held = parseAlg(move).reduce(applyTurn, held);
    return reports;
  });
  const { splits, method } = splitsFor(turns, moments.at(-1)!.real);
  return { moves, moments, times: null, splits, method, taken: taken.length > 0 ? taken : undefined };
}

/** Recognised by itself, or else as cross and pairs if that is what it comes to. */
function splitsFor(turns: readonly Turn[], end: Stickers) {
  const own = splitSolve(turns, null, end);
  const splits = own && own.method !== 'lbl' ? own : splitSolve(turns, 'cfop', end);
  return { splits, method: own?.method ?? splits?.method ?? null };
}

function recorded(cube: Stickers, turns: readonly Turn[]) {
  const end = turns.reduce((now, { face, amount }) => applyTurn(now, faceTurn(face, amount)), cube);
  const { splits, method } = splitsFor(turns, end);
  const { hold, moves } = readNaturally(turns, splits?.bottom ?? null, splits?.steps.map(({ start }) => start) ?? [], splits !== null && method !== 'roux');
  // A half turn can be the end of one step and the start of the next.
  const starts = splits?.steps.map(({ start }) => start) ?? [];
  const parts: (typeof moves)[] = [[]];
  moves.forEach((move, i) => {
    if (i > 0 && starts.includes(moves[i - 1].done)) parts.push([]);
    parts.at(-1)!.push(move);
  });
  const words = parts.flatMap(writeMoves);
  const taken = rotationBetween(0, HOLDS.indexOf(hold));
  const list = [...taken, ...words.map(({ text }) => text)];
  return { moves: list, moments: momentsOf(cube, list, 0), times: [...taken.map(() => 0), ...words.map(({ from }) => from)], splits, method, taken: undefined };
}
