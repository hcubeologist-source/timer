import { applyTurn, HOLDS, opposite, SOLVED, type Stickers } from '../core/cube3';
import { applyAlg4, asCube3, onCube4 } from '../core/cube4';
import { applyPyraminx, goesTo, parsePyraminx, PYRAMINX, PYRAMINX_HOLDS, pyraminxSides, SIDE_COLOURS, turnPyraminx } from '../core/pyraminx';
import { SKEWB_CORNERS } from '../core/skewb';
import { countTurns, fromColours, isRotation, onceEach, split } from './cube';
import { effort } from './fingers';
import { mended, solveFour } from './fourByFour';
import { holdIndexOf, rotationBetween, upright } from './guide';
import { dislike, LOOK, PLAN_TURN } from './judge';
import type { Plan, PlanStep } from './plan';
import { planning, pyraminxEffort, pyraminxProgress, solvePyraminx, PYRAMINX_LOOK } from './pyraminx';
import { beatsOf, type Method } from './reduce';
import { FORESEEN, gradeOf, review, stageOf, wasteOf, WORTH_SAYING, type Review, type ReviewQuestion, type ReviewStep } from './review';
import { afterMoves, isSolvedAs, isUniform, takenFor } from './positions';
import type { CoachEvent, SetId } from './sets';
import { layersOf, planningSkewb, skewbEffort, SKEWB_LOOK, solveSkewb, uprightSkewb } from './skewb';
import { solveTwo } from './twoByTwo';
import { ALL, crossEdges, hasCentres, paritiesOf } from './whole4';
import { COLOURS } from './words';

/*
 * Goes over a solve of any puzzle but the 3x3, for which review.ts knows more. A solve is cut where a part of it
 * is done for the first time. What a part took is held against what the coach would have done from the very
 * same position, up to where the same is done.
 */

/** A part of a solve, and the number of moves after which it was done. */
interface Mark {
  title: string;
  part: number;
  at: number;
  /** Whether a position has it done. A solved puzzle has everything done. */
  isDone: (state: Stickers) => boolean;
  /** What looking for it takes, in beats, for somebody doing it as these moves. */
  look?: (moves: readonly string[]) => number;
  /** Nothing to go over, such as the tips of a Pyraminx. */
  isPlain?: boolean;
  /** Steps that were gone over already. */
  own?: ReviewStep[];
}
interface Course {
  /** The colour it was built on. */
  bottom: number;
  marks: Mark[];
  method?: Method;
}
/** What the coach would do from a position, from how the puzzle is held there. */
interface Way {
  plan: Plan;
  /** Without the tips of a Pyraminx, which are the same for everybody. */
  steps: PlanStep[];
  /** What comes first, whatever it is. */
  next: PlanStep;
}

interface Game {
  /** The same for a puzzle that is only held another way. */
  real(state: Stickers): string;
  /** After so many turns of one layer nothing has happened. */
  cycle: 3 | 4;
  /** Which moves go together because they are about the same axis, where the letters do not tell. -1 for none. */
  axisOf?(move: string): number;
  courseOf(states: readonly Stickers[], moves: readonly string[], question: ReviewQuestion): Course | null;
  coach(state: Stickers, course: Course, question: ReviewQuestion): Plan | null;
  /** The turns before a plan begins, from how it is held. */
  takes(state: Stickers, plan: Plan): string[];
  /** Beats of turning, without how it is taken at first. */
  toil(moves: readonly string[]): number;
  /** The most that what a part leaves for later can count, in beats. */
  foresight: number;
  /** Beats of looking at a step of the coach. */
  look(step: PlanStep): number;
}

const capital = (text: string) => text[0].toUpperCase() + text.slice(1);
const colour = (face: number) => capital(COLOURS[face]);
const firstOf = (states: readonly Stickers[], from: number, is: (state: Stickers, at: number) => boolean) => {
  const at = states.findIndex((state, i) => i >= from && is(state, i));
  return at < 0 ? Infinity : at;
};
/** Without turns of the whole puzzle before the first turn. */
const inside = (moves: readonly string[]) => {
  const from = moves.findIndex((move) => !isRotation(move));
  return from < 0 ? [] : moves.slice(from);
};

/* 2x2 */

const CORNERS = [0, 2, 6, 8];
/** Colours of the sides that are done, for the corners alone, with the side each one is on. */
const wholeSides = (state: Stickers) => ALL.flatMap((side) => (isUniform(state, CORNERS.map((n) => side * 9 + n)) ? [{ side, colour: state[side * 9] }] : []));
const hasSide = (state: Stickers, colour: number) => wholeSides(state).some((own) => own.colour === colour);
const isSolved2 = (state: Stickers) => isSolvedAs('222', state);
/** Whether the colours round a finished side match as well. */
function hasLayer(state: Stickers, colour: number): boolean {
  const held = HOLDS.map(({ turns }) => turns.reduce(applyTurn, state)).find((held) => held[27] === colour && isUniform(held, CORNERS.map((n) => 27 + n)))!;
  return [1, 2, 4, 5].every((face) => held[face * 9 + 6] === held[face * 9 + 8]);
}
/** As many turns as a first layer usually takes. */
const START_TURNS = 4;
/** So few turns are seen from the start, without any algorithm. */
const AT_ONCE = 6;
const PLAIN: ReadonlySet<SetId> = new Set(['ortega']);

const two: Game = {
  // It has no centres, so which way it is held is told by one corner.
  real: (state) => {
    const held = HOLDS.map(({ turns }) => turns.reduce(applyTurn, state)).find((held) => held[27 + 6] === 3 && [held[36 + 6], held[45 + 8]].every((own) => own === 4 || own === 5));
    return ALL.flatMap((side) => CORNERS.map((n) => (held ?? state)[side * 9 + n])).join('');
  },
  cycle: 4,
  courseOf(states, moves) {
    const sides = ALL.map((own) => ({ own, at: firstOf(states, 0, (state) => hasSide(state, own)) })).filter(({ at }) => at < Infinity);
    if (sides.length === 0) return null;
    // Another side can come about by chance. The one it was built on is done before the end and underneath then,
    // and it stays there, or comes on top after an algorithm that turns the cube over.
    const belowAt = (at: number) => wholeSides(states[at]).find(({ side }) => side === 3)?.colour;
    const below = belowAt(states.length - 1);
    const solved = firstOf(states, 0, isSolved2);
    const signsOf = ({ own, at }: { own: number; at: number }) =>
      // Lining up at the end is no step after it.
      (at < solved && (solved === Infinity || countTurns(moves.slice(at, solved)) > 1) ? 1.5 : 0) + Number(below !== undefined && (own === below || own === opposite(below))) + Number(belowAt(at) === own);
    const [{ own: bottom, at }] = sides.sort((a, b) => signsOf(b) - signsOf(a) || a.at - b.at || Number(b.own === below) - Number(a.own === below));
    const top = opposite(bottom);
    const isFlat = (state: Stickers) => hasSide(state, bottom) && hasSide(state, top);
    const isLayer = hasLayer(states[at], bottom);
    // With a corner twisted until the last algorithm, there is no finished side on the way.
    if (at === solved) return { bottom, marks: [{ title: 'Whole cube', part: 3, at, isDone: isSolved2, look: (own) => Math.min(countTurns(own), START_TURNS) * PLAN_TURN + (countTurns(own) > AT_ONCE ? LOOK.tcll! : 0) }] };
    const marks: Mark[] = [{ title: `${colour(bottom)} ${isLayer ? 'layer' : 'face'}`, part: 0, at, isDone: (state) => hasSide(state, bottom), look: (own) => countTurns(own) * PLAN_TURN }];
    let flat = firstOf(states, at, isFlat);
    // An algorithm for everything ends with lining up at the most.
    const isLinedUp = solved < Infinity && moves.slice(flat, solved).every((move) => isRotation(move) || move[0] === 'U' || move[0] === 'D');
    if (isLinedUp && flat > at) flat = Infinity;
    if (flat < Infinity && flat > at) marks.push({ title: 'OLL', part: 2, at: flat, isDone: isFlat, look: () => LOOK.ortega! });
    if (solved < Infinity) {
      const isOne = flat === Infinity;
      const isOnlyTop = moves.slice(isOne ? at : flat, solved).every((move) => isRotation(move) || move[0] === 'U' || move[0] === 'D');
      marks.push({
        title: isOnlyTop ? 'AUF' : !isOne ? 'PBL' : isLayer ? 'Last layer' : 'Both layers at once', part: 3, at: solved, isDone: isSolved2,
        look: () => (isOnlyTop ? 0 : isOne ? LOOK.cll! : LOOK.ortega!),
      });
    }
    return { bottom, marks };
  },
  coach(state, { bottom }, { sets, unknown }) {
    if (isSolved2(state)) return null;
    const cube = fromColours(upright(state))!;
    const solve = (unknown: readonly string[], own: ReadonlySet<SetId>) => solveTwo({ cube, bottoms: [bottom], unknown: new Set(unknown), wishes: [{ style: 'easy', sets: own }] })[0];
    return solve(unknown, new Set(sets)) ?? solve([], PLAIN);
  },
  foresight: Infinity,
  takes: (state, { hold }) => rotationBetween(holdIndexOf(state), hold),
  toil: (moves) => effort(inside(moves)) + dislike(inside(moves)),
  look: ({ set, moves, part }) => (part === 0 ? countTurns(moves) * PLAN_TURN : set ? LOOK[set]! : 0),
};

/* Pyraminx */

const homeOf = onceEach((sides: string) => PYRAMINX_HOLDS.findIndex(({ turns }) => pyraminxSides(applyPyraminx(PYRAMINX, turns.join(' '))).join() === sides));
const holdOfPyraminx = (state: Stickers) => homeOf(pyraminxSides(state).join());
const uprightPyraminx = (state: Stickers) =>
  parsePyraminx(PYRAMINX_HOLDS[holdOfPyraminx(state)].turns.join(' ')).reverse().reduce((held, turn) => turnPyraminx(held, { ...turn, way: turn.way === 1 ? -1 : 1 }), state);
const isTip = (move: string) => /^[ulrb]/.test(move);
const isSolvedPyraminx = (state: Stickers) => isSolvedAs('pyram', state);

const MOST_FOR_AN_EDGE = 5;

const pyraminx: Game = {
  real: (state) => uprightPyraminx(state).join(''),
  cycle: 3,
  courseOf(states, moves) {
    const far = states.map((state) => pyraminxProgress(uprightPyraminx(state)));
    // Another side can come about by chance, but the one it was built on ends up underneath.
    const [below] = pyraminxSides(states.at(-1)!);
    const reach = [0, 1, 2, 3].map((top) => {
      const v = firstOf(states, 0, (_, i) => far[i][top].stage >= 1);
      const layer = v === Infinity ? v : firstOf(states, v, (_, i) => far[i][top].stage >= 2);
      return { top, v, layer, solved: v === Infinity ? v : firstOf(states, layer === Infinity ? v : layer, (_, i) => far[i][top].stage >= 3) };
    }).filter(({ v }) => v < Infinity);
    if (reach.length === 0) return null;
    const isBelow = ({ top }: { top: number }) => Number(SIDE_COLOURS[top] === below);
    reach.sort((a, b) => isBelow(b) - isBelow(a) || (a.layer === b.layer ? 0 : a.layer - b.layer) || a.v - b.v);
    const [{ top, v, layer, solved }] = reach;
    const bottom = SIDE_COLOURS[top];
    const stage = (state: Stickers) => pyraminxProgress(uprightPyraminx(state))[top].stage;
    const marks: Mark[] = [];
    // The tips may come first, last or in between.
    const begun = moves.findIndex((move) => !isRotation(move));
    let tips = begun;
    while (tips < moves.length && isTip(moves[tips])) tips++;
    if (tips > begun) marks.push({ title: 'Tips', part: -1, at: tips, isDone: () => true, isPlain: true });
    marks.push({ title: `${colour(bottom)} ${layer === v ? 'layer' : 'V'}`, part: 0, at: v, isDone: (state) => stage(state) >= 1, look: (own) => planning(own.filter((move) => !isRotation(move) && !isTip(move)).length) });
    // The edge at the back may go in before the last three, with the V still there.
    const own = (state: Stickers) => pyraminxProgress(uprightPyraminx(state))[top];
    const isBack = (state: Stickers) => own(state).stage >= 2 || Boolean(own(state).back?.isDone);
    const back = layer > v ? firstOf(states, v, (state, i) => i < Math.min(solved, layer) && isBack(state)) : Infinity;
    /** Turning the top to match is part of what came before it. */
    const isTopTurn = (move: string) => move[0] === 'U' || isRotation(move) || isTip(move);
    const isLast = layer >= solved || moves.slice(layer, solved).every(isTopTurn);
    const goesByBack = back < layer && isLast;
    // An edge that goes in by itself takes no more turns than this.
    const isFour = layer > v && layer < Infinity && !goesByBack && (layer === solved || (isLast && moves.slice(v, layer).filter((move) => !isRotation(move) && !isTip(move)).length > MOST_FOR_AN_EDGE));
    if (layer > v && layer < solved && !goesByBack && !isFour) {
      const missing = far[v][top].missing[0] ?? [bottom];
      marks.push({ title: `${colour(missing[0])} and ${COLOURS[missing[1]]} edge`, part: 1, at: layer, isDone: (state) => stage(state) >= 2, look: () => PYRAMINX_LOOK.edge });
    }
    if (goesByBack && back > v) {
      const [one, other] = far[back][top].back!.colours;
      marks.push({ title: `${colour(one)} and ${COLOURS[other]} edge`, part: 1, at: back, isDone: isBack, look: () => PYRAMINX_LOOK.edge });
    }
    if (solved < Infinity) {
      const last = marks.at(-1)!.at;
      const isOnlyTop = moves.slice(last, solved).every(isTopTurn);
      marks.push({
        title: isFour ? 'Last four edges' : isOnlyTop ? 'AUF' : 'Last three edges', part: isFour ? 3 : 2, at: solved, isDone: (state) => stage(state) >= 3,
        look: () => (isFour ? PYRAMINX_LOOK['pyraminx-l4e'] : isOnlyTop ? 0 : PYRAMINX_LOOK[goesByBack ? 'pyraminx-l3e' : 'pyraminx-last-layer']),
      });
      const all = firstOf(states, solved, isSolvedPyraminx);
      if (all > solved && all < Infinity) marks.push({ title: 'Tips', part: -1, at: all, isDone: isSolvedPyraminx, isPlain: true });
    }
    return { bottom, marks };
  },
  coach: (state, { bottom }, { sets, unknown }) =>
    solvePyraminx({ event: 'pyram', cube: uprightPyraminx(state), colours: [bottom], sets, unknown }).plans[0] ?? null,
  takes(state, { hold }) {
    const from = PYRAMINX_HOLDS[holdOfPyraminx(state)].goes;
    return PYRAMINX_HOLDS.find(({ turns }) => from.every((corner, i) => parsePyraminx(turns.join(' ')).reduce((at, turn) => goesTo(turn, at), corner) === PYRAMINX_HOLDS[hold].goes[i]))!.turns;
  },
  foresight: Infinity,
  // The tips are the same for everybody, so they are left out.
  toil: (moves) => pyraminxEffort(inside(moves.filter((move) => !isTip(move))).map((move) => (isRotation(move) ? 'y' : move))),
  look: ({ id, part, moves, set }) => (part < 0 ? 0 : id === 'v' ? planning(countTurns(moves)) : id === 'edge' ? PYRAMINX_LOOK.edge : set ? PYRAMINX_LOOK[set as 'pyraminx-l4e'] : 0),
};

/* Skewb */

const isSolvedSkewb = (state: Stickers) => isSolvedAs('skewb', state);
const layersNow = (state: Stickers) => layersOf(uprightSkewb(state)!.state);
/** Whether the side across from a finished one has its colour all over as well. */
const isTopDone = (state: Stickers, bottom: number) => {
  const { state: upright } = uprightSkewb(state)!;
  const top = opposite(bottom);
  return layersOf(upright).includes(bottom) && [0, 1, 2, 3, 4].every((n) => Math.floor(upright[top * 5 + n] / 5) === top);
};
const ACROSS = [6, 7, 4, 5];

const skewb: Game = {
  real: (state) => uprightSkewb(state)!.state.join(),
  cycle: 3,
  axisOf(move) {
    const corner = SKEWB_CORNERS.indexOf(move[0]);
    return corner < 4 ? corner : ACROSS.indexOf(corner);
  },
  courseOf(states, moves) {
    const sides = ALL.map((own) => ({ own, at: firstOf(states, 0, (state) => layersNow(state).includes(own)) })).filter(({ at }) => at < Infinity);
    if (sides.length === 0) return null;
    // Two can only come together. Then it is the one that is underneath.
    const [{ own: bottom, at }] = sides.sort((a, b) => a.at - b.at || Number(states[b.at][15] === b.own) - Number(states[a.at][15] === a.own));
    const solved = firstOf(states, at, isSolvedSkewb);
    const isLayer = (state: Stickers) => layersNow(state).includes(bottom);
    if (at === solved) return { bottom, marks: [{ title: 'Whole puzzle', part: 3, at, isDone: isSolvedSkewb, look: (own) => planningSkewb(countTurns(own)) }] };
    const marks: Mark[] = [{ title: `${colour(bottom)} layer`, part: 0, at, isDone: isLayer, look: (own) => planningSkewb(countTurns(own)) }];
    const flat = firstOf(states, at, (state) => isTopDone(state, bottom));
    if (flat > at && flat < Infinity) marks.push({ title: 'OLL', part: 2, at: flat, isDone: (state) => isTopDone(state, bottom), look: () => SKEWB_LOOK.top });
    if (solved > flat && solved < Infinity) marks.push({ title: 'PLL', part: 3, at: solved, isDone: isSolvedSkewb, look: () => SKEWB_LOOK.centres });
    // All at once leaves nothing after the top, and so does luck.
    const last = marks.at(-1)!;
    if (last.title === 'OLL' && flat === solved && countTurns(moves.slice(at, solved)) > 4) Object.assign(last, { title: 'Top and centres', part: 3, look: () => SKEWB_LOOK.all });
    return { bottom, marks };
  },
  coach: (state, { bottom }, { sets, unknown }) => solveSkewb({ event: 'skewb', cube: state, colours: [bottom], sets, unknown }).plans[0] ?? null,
  foresight: Infinity,
  takes: (_, { hold }) => split(HOLDS[hold].name),
  toil: (moves) => skewbEffort(inside(moves)),
  look: ({ id, moves }) => (id === 'layer' ? planningSkewb(countTurns(moves)) : id === 'oll' ? SKEWB_LOOK.top : id === 'pll' ? SKEWB_LOOK.centres : SKEWB_LOOK.all),
};

/* 4x4 */

const isSolved4 = (state: Stickers) => isSolvedAs('444', state);
const middles = (three: Stickers) => ALL.map((face) => three[face * 9 + 4]).join('');
const CENTRES3 = new Set(HOLDS.map(({ turns }) => middles(turns.reduce(applyTurn, SOLVED))));
/** The 3x3 it is by now, held with a colour underneath and without its parity. Null while it is none, or no cube. */
function threeOf(state: Stickers, bottom: number) {
  const three = asCube3(state);
  if (!three || !CENTRES3.has(middles(three))) return null;
  const cube = mended(three, paritiesOf(three), opposite(bottom));
  return { three, stage: stageOf(fromColours(upright(cube))!, bottom), cube };
}
const topIsFlat = (three: Stickers, bottom: number) => ALL.some((face) => isUniform(three, Array.from({ length: 9 }, (_, i) => face * 9 + i)) && three[face * 9] === opposite(bottom));
/** A move of a 4x4 as one of the 3x3 it is by then. Null if it takes its edges or centres apart. */
const onCube3 = (move: string) => (/^3[URFDLB]w/.test(move) ? move[1].toLowerCase() + move.slice(3) : /^\d|w/.test(move) ? null : move);

const four: Game = {
  real: (state) => HOLDS.map(({ name }) => applyAlg4(state, name).join('')).sort()[0],
  cycle: 4,
  courseOf(states, moves, question) {
    const pairs = [0, 1, 2].map((a) => ({ a, at: firstOf(states, 0, (state) => hasCentres(state, [a, opposite(a)])) })).filter(({ at }) => at < Infinity).sort((x, y) => x.at - y.at);
    if (pairs.length === 0) return null;
    const [{ a, at: two }] = pairs;
    const both = [a, opposite(a)];
    const [one, first] = both.map((own) => [firstOf(states, 0, (state) => hasCentres(state, [own])), own]).sort((x, y) => x[0] - y[0])[0];
    const second = opposite(first);
    const centres = firstOf(states, two, (state) => hasCentres(state, ALL));
    // Whoever has edges beside a centre before the other centres are done does Yau.
    const until = Math.min(centres, states.length - 1);
    const ready = both.map((own) => ({ own, n: Math.max(...states.slice(two, until + 1).map((state) => crossEdges(state, own))) })).sort((x, y) => y.n - x.n)[0];
    const isYau = ready.n >= 3;
    const course = (bottom: number, marks: Mark[]): Course => ({ bottom, marks: marks.filter(({ at }) => at < Infinity), method: isYau ? 'yau' : 'redux' });
    const marks: Mark[] = [
      { title: `${colour(first)} centre`, part: 4, at: one, isDone: (state) => hasCentres(state, [first]) },
      { title: `${colour(second)} centre`, part: 4, at: two, isDone: (state) => hasCentres(state, both) },
    ];
    const least = (n: number) => (state: Stickers) => hasCentres(state, both) && crossEdges(state, ready.own) >= n;
    if (isYau) marks.push({ title: `Three ${COLOURS[ready.own]} edges`, part: 0, at: firstOf(states, two, least(3)), isDone: least(3) });
    // The other four: one, the next, and the last two together, by the colours they were made in.
    const isReady = least(isYau ? 3 : 0);
    const others = ALL.filter((own) => !both.includes(own));
    const from = isYau ? firstOf(states, two, isReady) : two;
    const madeAt = (own: readonly number[]) => (from < Infinity ? firstOf(states, from, (state) => isReady(state) && hasCentres(state, own)) : Infinity);
    const made = (n: number) => (state: Stickers) => isReady(state) && others.filter((own) => hasCentres(state, [own])).length >= n;
    // One that is whole for a moment does not count, so the first is one of the two that are there together.
    const [pair] = others.flatMap((a, i) => others.slice(i + 1).map((b) => ({ own: [a, b], at: madeAt([a, b]) }))).sort((x, y) => x.at - y.at);
    const [early, late] = (pair.at < centres ? pair.own : others).map((own) => ({ own, at: madeAt([own]) })).sort((x, y) => x.at - y.at);
    marks.push({ title: `${colour(early.own)} centre`, part: 4, at: early.at < centres ? early.at : Infinity, isDone: made(1) });
    if (pair.at < centres) marks.push({ title: `${colour(late.own)} centre`, part: 4, at: pair.at, isDone: made(2) });
    const last = others.filter((own) => !(pair.at < centres ? pair.own : early.at < centres ? [early.own] : []).includes(own));
    marks.push({ title: last.length === 2 ? `${colour(last[0])} and ${COLOURS[last[1]]} centres` : 'The other centres', part: 4, at: centres, isDone: made(4) });
    if (centres === Infinity) return course(isYau ? ready.own : first, marks);
    const edges = firstOf(states, centres, (state) => asCube3(state) !== null);
    if (isYau) {
      const all = (state: Stickers) => hasCentres(state, ALL) && crossEdges(state, ready.own) === 4;
      const last = firstOf(states, centres, all);
      if (last < edges) marks.push({ title: 'Last cross edge', part: 0, at: last, isDone: all });
    }
    marks.push({ title: isYau ? 'The other edges' : 'Edges', part: 5, at: edges, isDone: (state) => asCube3(state) !== null });
    if (edges === Infinity) return course(isYau ? ready.own : first, marks);

    // From here on it is a 3x3, and its cross can be on any side unless it is there already.
    const layers = (isYau ? [ready.own] : ALL).map((bottom) => {
      const stages = states.map((state, i) => (i < edges ? -1 : threeOf(state, bottom)?.stage ?? -1));
      const done = stages.findIndex((stage) => stage >= 5);
      return { bottom, done: done < 0 ? Infinity : done, best: Math.max(...stages) };
    }).sort((x, y) => (x.done === y.done ? 0 : x.done - y.done) || y.best - x.best);
    const [{ bottom, done }] = layers;
    const isLayered = (state: Stickers) => (threeOf(state, bottom)?.stage ?? -1) >= 5;
    const start = threeOf(states[edges], bottom);
    if (!start) return course(bottom, marks);
    const small = moves.slice(edges, done === Infinity ? undefined : done).map(onCube3);
    const known = small.includes(null) ? small.slice(0, small.indexOf(null)) : small;
    if (known.length > 0) {
      const taken = split(HOLDS[holdIndexOf(start.three)].name);
      const own = review({ cube: upright(start.cube), solve: { moves: [...taken, ...(known as string[])] }, sets: question.sets.filter((set) => !set.startsWith('4x4')), unknown: question.unknown });
      const shift = edges - (own.moves.length - known.length);
      const big = (step?: PlanStep) => step && { ...step, moves: step.moves.map(onCube4) };
      const parts = own.steps.filter(({ id }) => id === 'cross' || id === 'pair' || id === 'f2l');
      if (own.bottom === bottom && parts.length > 0 && !own.taken) {
        const steps = parts.map((step) => ({ ...step, from: Math.max(edges, step.from + shift), to: step.to + shift, misplaced: step.misplaced && { ...step.misplaced, after: step.misplaced.after + shift }, same: big(step.same), best: big(step.best) }));
        marks.push({ title: '', part: 1, at: steps.at(-1)!.to, isDone: isLayered, own: steps });
      }
    }
    if (done === Infinity) return course(bottom, marks);
    if (!marks.at(-1)!.own || marks.at(-1)!.at < done) marks.push({ title: 'First two layers', part: 1, at: done, isDone: isLayered });
    const isFlat = (state: Stickers) => isLayered(state) && topIsFlat(asCube3(state)!, bottom);
    const flat = firstOf(states, done, isFlat);
    const parity = paritiesOf(asCube3(states[done])!).flipped;
    if (flat > done) marks.push({ title: parity ? 'OLL with parity' : 'OLL', part: 2, at: flat, isDone: isFlat });
    if (flat < Infinity) {
      const { swapped } = paritiesOf(asCube3(states[flat])!);
      const solved = firstOf(states, flat, isSolved4);
      const isOnlyTop = moves.slice(flat, solved).every((move) => move[0] === 'U' || isRotation(move));
      marks.push({ title: isOnlyTop ? 'AUF' : swapped ? 'PLL with parity' : 'PLL', part: 3, at: solved, isDone: isSolved4 });
    }
    return course(bottom, marks);
  },
  // Yau does its cross before the centres, so with the centres done and no cross it goes on like reduction.
  coach: (state, { bottom, method }, { sets, unknown, inRounds, firstSlice, centreOrder }) =>
    solveFour({ event: '444', cube: state, colours: [bottom], sets, unknown, method: hasCentres(state, ALL) && crossEdges(state, bottom) < 3 ? 'redux' : method, inRounds, firstSlice, centreOrder }).plans[0] ?? null,
  // Whether a hundred turns get a little shorter is luck, and nobody can see it coming.
  foresight: 3,
  takes: (_, { hold }) => split(HOLDS[hold].name),
  toil: (moves) => beatsOf(inside(moves)),
  look: () => 0,
};

const GAMES: Record<Exclude<CoachEvent, '333' | '333oh'>, Game> = { '222': two, '444': four, pyram: pyraminx, skewb };
/** Tips are counted on their own. */
const turnsOf = (moves: readonly string[], isTips = moves.every((move) => isRotation(move) || isTip(move))) => moves.filter((move) => !isRotation(move) && (isTips || !isTip(move))).length;

/** Steps longer than this are graded by how long they are. */
const USUAL_BEATS = 8;

export function reviewStages(question: ReviewQuestion): Review {
  const event = question.event as Exclude<CoachEvent, '333' | '333oh'>;
  const game = GAMES[event];
  const isEnd = (state: Stickers) => isSolvedAs(event, state);
  const apply = (state: Stickers, move: string) => afterMoves(event, state, [move]);
  const written = 'moves' in question.solve ? question.solve.moves : [];
  const { cube } = question;
  const taken = takenFor(event, cube, written) ?? [];
  const moves = [...taken, ...written];
  const states = moves.reduce((all, move) => [...all, apply(all.at(-1)!, move)], [cube]);
  const course = game.courseOf(states, moves, question);
  const isSolved = isEnd(states.at(-1)!);
  const lead = Math.max(0, moves.findIndex((move) => !isRotation(move)));

  const base = {
    method: null, moves, turns: countTurns(moves), rotations: inside(moves).filter(isRotation).length, isSolved, bottom: course?.bottom ?? 3, taken: taken.length > 0 ? taken : undefined,
  };
  const steps: ReviewStep[] = [];
  const reals = states.map((state) => ({ real: game.real(state) }));
  const marks = course?.marks ?? [];
  const waste = wasteOf(moves, reals, marks.flatMap(({ at, own }) => [...(own ?? []).map(({ to }) => to), at]), game.cycle, game.axisOf);
  if (!course) return { ...base, steps, waste, accuracy: 0 };

  const ways = new Map<number, Way | null>();
  const wayFrom = (at: number): Way | null => {
    let way = ways.get(at);
    if (way === undefined) {
      const plan = isEnd(states[at]) ? null : game.coach(states[at], course, question);
      if (plan) {
        const takes = game.takes(states[at], plan);
        const begun = (steps: PlanStep[]) => steps.map((step, i) => (i === 0 ? { ...step, moves: [...takes, ...step.moves] } : step));
        way = { plan, steps: begun(plan.steps.filter(({ id }) => id !== 'tips')), next: begun(plan.steps)[0] };
      } else way = null;
      ways.set(at, way);
    }
    return way;
  };
  const costOf = (list: readonly PlanStep[]) => list.reduce((sum, step) => sum + game.toil(step.moves) + game.look(step), 0);

  let [bestSum, lostSum] = [0, 0];
  let at = lead;
  for (const { title, part, at: to, isDone, look, isPlain, own } of marks) {
    if (to <= at) continue;
    if (own) {
      for (const step of own) {
        if (step.to <= at) continue;
        // Turning the whole cube before the cross belongs to what came before.
        if (steps.length > 0) steps.at(-1)!.to = step.from;
        steps.push({ ...step, title: undefined });
        bestSum += USUAL_BEATS;
        lostSum += Math.max(0, step.lost);
      }
      at = to;
      continue;
    }
    const list = moves.slice(at, to);
    const step = { id: 'stage' as const, title, part, pairs: [], from: at, to, turns: turnsOf(list), rotations: inside(list).filter(isRotation).length, outlook: 0, lost: 0 };
    const way = isPlain ? null : wayFrom(at);
    if (!way || way.steps.length === 0) {
      steps.push({ ...step, grade: null });
      at = to;
      continue;
    }
    let state = states[at];
    let count = 0;
    while (count < way.steps.length && (count === 0 || !isDone(state))) state = way.steps[count++].moves.reduce(apply, state);
    const done = way.steps.slice(0, count).filter(({ moves }) => moves.length > 0);
    const [first, later] = [costOf(done), costOf(way.steps.slice(count))];
    const cost = game.toil(list) + (look?.(list) ?? 0);
    const left = FORESEEN * (costOf(wayFrom(to)?.steps ?? []) - later);
    const outlook = Math.sign(left) * Math.min(Math.abs(left), game.foresight);
    const lost = cost + outlook - first;
    // There are many ways to pair edges, so a long part forgives more. An algorithm is right or it is not.
    const size = Math.max(1, first / USUAL_BEATS);
    const weight = part === 2 || part === 3 ? Math.sqrt(size) : size;
    const coached = done.flatMap((own) => own.moves);
    const isOther = coached.filter((move) => !isRotation(move)).join(' ') !== list.filter((move) => !isRotation(move)).join(' ');
    steps.push({
      ...step, lost, outlook, grade: gradeOf(lost / weight), coachTurns: turnsOf(coached),
      best: lost / weight > WORTH_SAYING && isOther ? { ...done[0], ...((done.length > 1 || event === '444') && { id: 'll', name: '', set: undefined, caseName: undefined, facts: {} }), moves: coached, part } : undefined,
    });
    bestSum += first;
    lostSum += Math.max(0, lost);
    at = to;
  }
  if (isSolved && steps.length > 0) steps.at(-1)!.to = moves.length;
  const onward = isSolved ? null : wayFrom(at);
  if (onward) {
    steps.push({
      id: 'rest', part: -1, pairs: [], from: at, to: moves.length, turns: countTurns(moves.slice(at)), rotations: 0, lost: 0, outlook: 0, grade: null, best: onward.next,
    });
  }
  return { ...base, steps, waste, accuracy: bestSum > 0 ? Math.round((100 * bestSum) / (bestSum + lostSum)) : 0, whole: wayFrom(lead)?.plan, rest: onward?.plan };
}
