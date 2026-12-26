import { applyTurn, faceTurn, HOLDS, parseAlg, SOLVED, type Stickers } from '../core/cube3';
import { FACES } from '../core/cubeNet';
import { nameOll, namePll } from '../core/lastLayer';
import { readNaturally, writeMoves, type Turn } from '../core/recording';
import { splitSolve, type Method } from '../core/steps';
import { crossLook, hasCross, HOLD_MOVES, isLook, lastPairCase, openSlots, pairsFrom, SLOT_FACES, SLOTS, solveCfop, SPIN_BEATS, toil, wholeTopCase, type LastPairSet, type Search } from './cfop';
import { CLOSE, tidy } from './coach';
import { after, countTurns, fromColours, heldAs, isRotation, mirrored, movesOf, once, onceEach, seen, split, undone, type Cube } from './cube';
import { handsFor, turningHands, withHands, type Hand } from './hands';
import { holdIndexOf, reportsOf, rotationBetween, upright } from './guide';
import { avoided, LOOK, LOOK_PAIR, LOST_SIGHT, SAME_PIECE, SEARCH, STUCK } from './judge';
import { casesOf, type ListId } from './lists';
import { everyOther } from './oneHanded';
import type { CentreOrder, FirstSlice } from './reduce';
import type { Plan, PlanStep } from './plan';
import type { CoachEvent, SetId } from './sets';

/*
 * Goes over a solve somebody did, the way chess programs go over a game. The worth of a position is what the
 * coach would still need from there. So a step costs what it took to do, and what it left for later, and that
 * is held against the best there was from the same position. Somebody's own way is followed all along.
 */

export type Grade = 'brilliant' | 'best' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';
/** Beats a step may lose for each grade. Better than the coach by the first one is brilliant. */
const GRADES: readonly [Grade, number][] = [['brilliant', -3], ['best', 1.5], ['good', 4], ['inaccuracy', 7.5], ['mistake', 12], ['blunder', Infinity]];
export const gradeOf = (lost: number): Grade => GRADES.find(([, most]) => lost <= most)![0];
const worse = (a: Grade, b: Grade) => GRADES.findIndex(([grade]) => grade === a) > GRADES.findIndex(([grade]) => grade === b);
/** How much of what a step leaves for later somebody could have seen. */
export const FORESEEN = 0.6;
/** The cross is long and there are thousands of ways to it, so more is forgiven. */
const CROSS_WEIGHT = 1.6;
/** An easier way that saves less than this is no news. */
export const WORTH_SAYING = 1.6;
/** What a last pair saves that makes the top flat on purpose, and one that only turns the edges. */
const SAVES = { flat: 11, edges: 2.5 };
/** A smart cube cannot feel being turned as a whole, so in a recording that is a guess and counts for less. */
const GUESSED = 0.5;
/** Turns in the longest algorithm for the top, and a few more. */
const LONGEST = 22;
/** Within so many turns of the coach's algorithm it was one too, even if the first two layers are whole halfway through. */
const HARDLY_MORE = 2;
const LOOKED = { crosses: 40, beam: 90 };

export interface ReviewQuestion {
  /** A 3x3, unless told otherwise. */
  event?: CoachEvent;
  /** The scrambled cube, white on top and green in front. */
  cube: Stickers;
  /** What a smart cube recorded, or the moves as somebody typed them. */
  solve: { turns: readonly Turn[] } | { moves: readonly string[] };
  sets: readonly SetId[];
  unknown: readonly string[];
  /** One-handed: which hand it is. */
  hand?: Hand;
  /** 4x4: whether the coach pairs the last eight edges as three, two and three. */
  inRounds?: boolean;
  /** 4x4: which way the upper half goes first for that. */
  firstSlice?: FirstSlice;
  /** 4x4: which colour comes after which in the last four centres. */
  centreOrder?: CentreOrder;
}

/** Moves that did nothing, or that fewer would have done. */
export interface Waste {
  /** Places in the list of moves, the last one not included. */
  from: number;
  to: number;
  instead: string[];
}

/** An algorithm for the top that did not do what it was for, and left another case. */
export interface Slip {
  left?: string;
  /** What is left is a case with the top flat. */
  isFlat: boolean;
  /** The case the algorithm solves, if it is one people learn. */
  meant?: string;
}

export interface ReviewStep {
  /** `stage` is a part of a solve of another puzzle than the 3x3, which has its own title. */
  id: 'cross' | 'pair' | 'f2l' | 'oll' | 'pll' | 'll' | 'rest' | 'stage';
  title?: string;
  part: number;
  /** Which of the pairs it is, counting from one. */
  pair?: number;
  caseName?: string;
  /** The list the case is from, when it is one that does more at once than a pair, OLL or PLL. */
  set?: LastPairSet | 'coll' | 'zbll';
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
  /** It went wrong, and the next step is another try. */
  slip?: Slip;
  /** How many tries came before this one. */
  again?: number;
  /** No algorithm is this long, so something had to be put right on the way. */
  isLong?: boolean;
  /** Turns after which the pair was in, but the wrong way round or in the wrong slot. */
  misplaced?: { after: number; isOtherSlot: boolean };
  /** Pairs that were in already and had to go in again. */
  lostPairs?: number[][];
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
export function stageOf(cube: Cube, bottom: number): number {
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
export function wasteOf(moves: readonly string[], moments: readonly { real: Stickers | string }[], starts: readonly number[] = [], cycle: 3 | 4 = 4, axisOf?: (move: string) => number): Waste[] {
  const ends = [...new Set([0, ...starts, moves.length])].sort((a, b) => a - b);
  return ends.slice(1).flatMap((to, i) => wasteIn(moves.slice(ends[i], to), moments.slice(ends[i], to + 1), cycle, axisOf).map((own) => ({ ...own, from: own.from + ends[i], to: own.to + ends[i] })));
}

/** A turn as the layers it takes and how far, such as 3Rw and 2. */
const TURN = /^(\d?([URFDLB])w?|[urfdlb])(2|')?$/i;

function wasteIn(moves: readonly string[], moments: readonly { real: Stickers | string }[], cycle: 3 | 4, ownAxis?: (move: string) => number): Waste[] {
  const waste: Waste[] = [];
  const keys = moments.map(({ real }) => String(real));
  // Turns about opposite sides of a cube go together, and turns about one corner of a Pyraminx.
  const axisOf = ownAxis ?? ((move: string) => {
    const letter = TURN.exec(move)?.[1].replace(/[\dw]/g, '').toUpperCase();
    return !letter ? -1 : cycle === 3 ? 'ULRB'.indexOf(letter) : FACES.indexOf(letter) % 3;
  });
  const amountOf = (mark?: string) => (mark === '2' ? 2 : mark === "'" ? cycle - 1 : 1);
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
    const axis = axisOf(moves[i]);
    if (axis < 0) continue;
    let to = i;
    while (to < moves.length && axisOf(moves[to]) === axis) to++;
    const run = moves.slice(i, to);
    const amounts = new Map<string, number>();
    for (const move of run) {
      const [, layers, , mark] = TURN.exec(move)!;
      amounts.set(layers, ((amounts.get(layers) ?? 0) + amountOf(mark)) % cycle);
    }
    const instead = [...amounts].flatMap(([layers, amount]) => (amount === 0 ? [] : [layers + (amount === 1 ? '' : amount === cycle - 1 ? "'" : '2')]));
    // U U is how many people do U2.
    const isHalf = run.length === 2 && run[0] === run[1] && amountOf(TURN.exec(run[0])![3]) !== 2 && cycle === 4;
    if (instead.length < run.length && !isHalf) waste.push({ from: i, to, instead });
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

/** Two blocks can come about by chance on the way to a cross. With Roux there is none before the first two layers are done. */
function hasEarlyCross(moves: readonly string[], moments: readonly Moment[]): boolean {
  const bottom = builtOn(moves, moments);
  return bottom !== null && marksOf(moves, moments, bottom).some(({ stage, at }) => stage === 1 && stageOf(moments[at].cube, bottom) < 5);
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
const ONE_LOOK = 'full-oll full-pll coll zbll';
const TWO_LOOKS = '2-look-oll 2-look-pll';
const algsOf = onceEach((lists: string) => new Set((split(lists) as ListId[]).flatMap((list) =>
  casesOf(list).flatMap(({ algs }) => algs.map((alg) => withoutAuf(split(alg)).join(' '))))));
/** With one hand, people do the same cases in other ways. */
const otherOnes = once(() => new Set(everyOther().map((alg) => withoutAuf(alg).join(' '))));
const isKnown = (moves: readonly string[], lists = ONE_LOOK) => {
  const own = withoutAuf(moves).join(' ');
  return algsOf(lists).has(own) || (turningHands() !== 'both' && lists === ONE_LOOK && otherOnes().has(own));
};

/** The algorithms of a list from every side and in a mirror, but for those everybody uses anyway. */
const ownAlgs = onceEach((list: LastPairSet | 'coll' | 'zbll') => {
  const plain = algsOf('f2l full-oll full-pll 2-look-oll 2-look-pll');
  return new Set(casesOf(list).flatMap(({ algs }) => algs).map(split).flatMap((alg) => [alg, mirrored(alg)]).flatMap((alg) => {
    const versions = [0, 1, 2, 3].map((spin) => withoutAuf(seen(alg, spin)).join(' '));
    return versions.some((version) => plain.has(version)) ? [] : versions;
  }));
});
/** Whether it was done by this list: somebody knows the list, or it was an algorithm that is nowhere else. */
const isFrom = (list: LastPairSet | 'coll' | 'zbll', moves: readonly string[], sets: ReadonlySet<SetId>) =>
  sets.has(list) || ownAlgs(list).has(withoutAuf(moves).join(' '));

const LONGEST_CROSS = 10;

/** Better a way with something new in it than none. */
function wayOn(search: Search): Plan | null {
  const plan = solveCfop(search) ?? solveCfop({ ...search, unknown: new Set() });
  return plan && tidy(plan);
}

export const review = (question: ReviewQuestion): Review => withHands(handsFor(question.event, question.hand), () => reviewFor(question));

function reviewFor({ cube, solve, sets, unknown }: ReviewQuestion): Review {
  let read = 'turns' in solve ? recorded(cube, solve.turns) : typed(cube, solve.moves);
  const { moves, moments, times } = read;
  if (read.method === 'roux' && !isSame(moments.at(-1)!.real, SOLVED) && hasEarlyCross(moves, moments)) read = { ...read, splits: null, method: null };
  // A cross with a pair in it can look like the line that ZZ begins with, but with ZZ the whole cross comes far later.
  const crossedAt = read.method === 'zz' ? marksOf(moves, moments, read.splits?.bottom ?? builtOn(moves, moments)!)[0]?.at : undefined;
  if (crossedAt !== undefined && countTurns(moves.slice(0, crossedAt)) <= LONGEST_CROSS) read = { ...read, method: 'cfop' };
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
      const slot = fresh.length === 1 ? SLOT_FACES.findIndex((slot) => keyOf(slot.map((face) => HOLDS[holdOn(bottom)].faces.indexOf(face))) === key) : -1;
      const isOther = first !== undefined && (first.id !== 'pair' || keyOf(first.colours ?? []) !== key);
      // What the last pair did to the top says which lists it can be from.
      const more: readonly LastPairSet[] = !top || fresh.length !== 1 ? [] : isLook(top, 'flat') ? ['wv', 'sv', 'vls'] : isLook(top, 'edges') ? ['zbls'] : [];
      const set = more.find((list) => isFrom(list, rest, own) && lastPairCase(held, list));
      push({
        id: 'pair', part: 1, pair: count + 1, pairs: fresh, set, caseName: set && `${set === 'zbls' ? 'ZBLS ' : ''}${lastPairCase(held, set)}`, from: at, to, lost, ...pairSlips(moments, at, to, bottom, slot), outlook: FORESEEN * (later - (plan.price - bestCost)),
        same: isEasier ? { ...easier, moves: [...(HOLDS[moments[at].hold].faces[bottom] === 3 ? [] : rotationBetween(moments[at].hold, holdOn(bottom))), ...easier.moves] } : undefined,
        best: lost > WORTH_SAYING && isOther ? from(moments[at], plan, first) : undefined,
      }, bestCost);
    }
    [at, count] = [to, now.length];
  }

  const lacks = base.isSolved ? undefined : ['U', 'U2', "U'"].find((move) => isSame(upright(parseAlg(move).reduce(applyTurn, HOLDS[holdOn(bottom)].turns.reduce(applyTurn, end.real))), SOLVED));
  const solved = count === 4 ? reached(7) ?? (lacks ? moves.length : undefined) : undefined;
  if (count === 4) {
    const start = at;
    const parts = segments(moves, moments, start, solved ?? moments.findLastIndex(({ cube }) => stageOf(cube, bottom) >= 5), bottom, 5);
    const isFlat = (place: number) => isLook(heldOn(moments[place].cube, bottom), 'flat');
    const tried = { oll: 0, pll: 0 };
    const topPlan = onceEach((place: number) => wayOn(search(moments[place], false, plain)));
    if (isFlat(at)) push({ id: 'oll', part: 2, pairs: [], from: at, to: at, outlook: 0, grade: null, isSkipped: true });
    for (let first = 0; first < parts.length;) {
      const id = isFlat(at) ? 'pll' : 'oll';
      // One step goes on for as long as each algorithm in it did some good.
      // Some algorithms are two others in a row, with the first two layers whole in between.
      let last = Math.max(first, parts.findLastIndex(({ to }, i) => i > first && isKnown(moves.slice(at, to), `${ONE_LOOK} ${TWO_LOOKS}`)));
      let slip: Slip | null = null;
      const isDone = (to: number) => (id === 'oll' ? isFlat(to) : to === solved || (solved !== undefined && moves.slice(to, solved).every(isTop)));
      const isAtOnce = parts.some(({ to }, i) => i >= first && isDone(to) && countTurns(moves.slice(at, to)) <= countTurns(topPlan(at)!.steps.filter(({ part }) => id === 'pll' || part === 2).flatMap((step) => step.moves)) + HARDLY_MORE);
      while (!isDone(parts[last].to) && (isAtOnce || !(slip = slipIn(moments, at, parts[last].to, bottom, id, topPlan, moves, own.has(`full-${id}`)))) && last + 1 < parts.length) last++;
      if (!slip && !isDone(parts[last].to)) break;
      const to = !slip && id === 'pll' ? solved! : parts[last].to;
      if (id === 'pll' && withoutAuf(moves.slice(at, to)).length === 0) {
        push({ id, part: 3, pairs: [], from: at, to, outlook: 0, grade: null, isSkipped: true });
      } else {
        const name = (id === 'oll' ? nameOll : namePll)(moments[at].real, bottom);
        const caseName = name === NO_CASE ? undefined : name ?? undefined;
        const plan = topPlan(at)!;
        const { cost, looks } = algorithms(moves, parts.slice(first, last + 1), at, to, own, id, isGuessed);
        const wanted = (of: Plan) => of.steps.filter(({ part }) => id === 'pll' || part === 2);
        const costOf = (of: Plan) => wanted(of).reduce((sum, step) => sum + step.cost!, 0);
        const bestCost = costOf(plan);
        let [lost, best] = [cost - bestCost, bestCost];
        const turned = moves.slice(at, to);
        const before = heldOn(moments[at].cube, bottom);
        const isOnPurpose = (list: 'coll' | 'zbll') => id === 'oll' && !slip && isLook(before, 'edges') && countTurns(turned) <= LONGEST && isFrom(list, turned, own);
        const set = to === solved && isOnPurpose('zbll') ? 'zbll' : isOnPurpose('coll') && hasCorners(heldOn(moments[to].cube, bottom)) ? 'coll' : undefined;
        if (slip) {
          const again = topPlan(to);
          lost += again ? costOf(again) : 0;
        } else if (id === 'oll' && to === solved && (own.has('zbll') || own.has('coll'))) {
          // All of the last layer at once may have been on purpose.
          const whole = planAt(at);
          const total = whole ? whole.steps.reduce((sum, step) => sum + step.cost!, 0) : Infinity;
          if (cost - total < lost) [lost, best] = [cost - total, total];
        } else if (id === 'oll' && !own.has('full-oll')) {
          // Of two ways in two looks, one may have been worth it for the PLL it leaves.
          const all = (of: Plan | null | undefined) => (of ? of.steps.reduce((sum, step) => sum + step.cost!, 0) : 0);
          lost = Math.min(lost, cost + all(topPlan(to)) - all(plan));
        }
        const isLong = !isKnown(moves.slice(at, to)) && parts.slice(first, last + 1).some(({ rest }) => countTurns(rest) > LONGEST);
        const steps = wanted(plan);
        push({
          id: set === 'zbll' ? 'll' : id, part: id === 'oll' ? 2 : 3, pairs: [], from: at, to, set, caseName: (set && wholeTopCase(before, set)) ?? caseName, lost, outlook: 0, looks: set ? 1 : looks, slip: slip ?? undefined, isLong: isLong || undefined, again: tried[id] || undefined,
          best: lost > WORTH_SAYING && steps[0] ? from(moments[at], plan, { ...steps[0], moves: steps.flatMap((step) => step.moves) }) : undefined,
        }, best);
      }
      tried[id]++;
      at = to;
      first = last + 1;
      if (at === solved) break;
    }
    if (at === solved && !['pll', 'll'].includes(steps.at(-1)?.id ?? '')) push({ id: 'pll', part: 3, pairs: [], from: at, to: at, outlook: 0, grade: null, isSkipped: true });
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

/** What had to be undone while a pair was put in: the pair itself, or others that were in already. */
function pairSlips(moments: readonly Moment[], from: number, to: number, bottom: number, slot: number): Pick<ReviewStep, 'misplaced' | 'lostPairs'> {
  const { faces } = HOLDS[holdOn(bottom)];
  const before = openSlots(heldOn(moments[from].cube, bottom));
  /** The slots the corner and the edge of the pair are in, or -1. */
  const placesOf = (held: Cube) => {
    const where = undone(held);
    return [SLOTS[slot].corner, SLOTS[slot].edge].map((home, i) => SLOTS.findIndex((other) => SAME_PIECE[i === 0 ? other.corner : other.edge].includes(where[home])));
  };
  const lost = new Set<number>();
  let misplaced: ReviewStep['misplaced'];
  const [corner, edge] = slot < 0 ? [0, 0] : placesOf(heldOn(moments[from].cube, bottom));
  const isIn = corner >= 0 && corner === edge;
  for (let at = from + 1; at < to; at++) {
    const held = heldOn(moments[at].cube, bottom);
    if (!hasCross(held)) continue;
    const open = openSlots(held);
    // Turning the cross away and back takes pairs along, but then it is not whole in between.
    for (const one of open) if (!before.includes(one)) lost.add(one);
    if (isIn || misplaced || slot < 0) continue;
    const [corner, edge] = placesOf(held);
    if (corner >= 0 && corner === edge) misplaced = { after: at, isOtherSlot: corner !== slot };
  }
  return { misplaced, lostPairs: lost.size > 0 ? [...lost].map((one) => SLOT_FACES[one].map((face) => faces.indexOf(face))) : undefined };
}

/** Stretches of the last layer after each of which the first two are whole again, so each is an algorithm. */
function segments(moves: readonly string[], moments: readonly Moment[], from: number, to: number, bottom: number, stage: number) {
  const list: { lead: string[]; rest: string[]; to: number }[] = [];
  let start = from;
  for (let at = from + 1; at <= to; at++) {
    if (at < to && stageOf(moments[at].cube, bottom) < stage) continue;
    const own = moves.slice(start, at);
    // Turns of the top alone are part of the algorithm after them, or of the last one.
    if (own.every(isTop) && at < to) continue;
    if (own.every(isTop) && list.length > 0) {
      list.at(-1)!.rest.push(...own);
      list.at(-1)!.to = at;
    } else {
      // An algorithm that tips the cube over ends with tipping it back.
      let end = at;
      while (end < to && isRotation(moves[end]) && HOLDS[moments[end].hold].faces[bottom] !== 3) end++;
      if (HOLDS[moments[end].hold].faces[bottom] === 3) at = end;
      list.push({ ...parted(moves.slice(start, at)), to: at });
    }
    start = at;
  }
  return list;
}

/** What a case with nothing to do is called. */
const NO_CASE = 'Skipped';
const edgesUp = (held: Cube) => [1, 3, 5, 7].filter((place) => held[place] < 9).length;
/** Whether the top corners are right among themselves, however the top is turned. */
const hasCorners = (held: Cube) => {
  const [first, ...others] = [2, 8, 6, 0].map((place) => [2, 8, 6, 0].indexOf(held[place]));
  return first >= 0 && others.every((home, i) => home === (first + i + 1) % 4);
};
const sameButTop = (a: Cube, b: Cube) => ['', 'U', 'U2', "U'"].some((turn) => after(a, movesOf(split(turn))).every((sticker, i) => sticker === b[i]));

/** What went wrong with an algorithm for the top, or null if it did what it should or half of it. */
function slipIn(moments: readonly Moment[], from: number, to: number, bottom: number, look: 'oll' | 'pll', planAt: (at: number) => Plan | null, moves: readonly string[], knowsAll: boolean): Slip | null {
  const [before, now] = [heldOn(moments[from].cube, bottom), heldOn(moments[to].cube, bottom)];
  if (sameButTop(before, now)) return null; // turns that did nothing are counted elsewhere
  const own = moves.slice(from, to);
  // Half of the work was done. That is how two looks go, unless it was the whole algorithm for another case.
  const isHalf = look === 'oll' ? edgesUp(now) > edgesUp(before) : isLook(now, 'flat') && hasCorners(now) && !hasCorners(before);
  if (isHalf && !(knowsAll && isKnown(own) && !isKnown(own, TWO_LOOKS))) return null;
  // Somebody who does not know the case may get there step by step, as the coach would.
  const plan = planAt(from);
  if (plan) {
    const way = [...rotationBetween(moments[from].hold, plan.hold), ...plan.steps[0].moves];
    const there = fromColours(upright(way.flatMap(parseAlg).reduce(applyTurn, HOLDS[moments[from].hold].turns.reduce(applyTurn, moments[from].real))))!;
    if (sameButTop(heldOn(there, bottom), now)) return null;
  }
  // What was turned solves one case and no other. That is the one it was the algorithm for.
  const solves = undone(after(undone(moments[from].cube), moments[to].cube)).map((sticker) => Math.floor(sticker / 9));
  const isFlat = isLook(now, 'flat');
  const nameOf = (cube: Stickers) => {
    const oll = nameOll(cube, bottom);
    const name = oll === NO_CASE ? namePll(cube, bottom) : oll;
    return name === NO_CASE ? undefined : name ?? undefined;
  };
  return { left: nameOf(moments[to].real), isFlat, meant: isKnown(own) ? nameOf(solves) : undefined };
}

/** What somebody's algorithms for a look at the top cost, and how many there were. */
function algorithms(moves: readonly string[], parts: ReturnType<typeof segments>, from: number, to: number, sets: ReadonlySet<SetId>, look: 'oll' | 'pll', isGuessed: boolean) {
  const looks = isKnown(moves.slice(from, to)) ? 1 : parts.length;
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
