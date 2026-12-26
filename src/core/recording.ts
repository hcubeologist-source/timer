import {
  applyAlg, applyTurn, faceTurn, HOLDS, opposite, parseAlg, SOLVED, turnedFace, type LayerTurn, type Stickers,
} from './cube3';
import { FACES, NORMALS } from './cubeNet';

/** One quarter turn of an outer layer, as a smart cube reports it. Faces are told apart by their centre. */
export interface Turn {
  face: number;
  amount: 1 | -1;
  /** Milliseconds since the first turn of the solve. */
  at: number;
}

/** Written the way csTimer writes them, such as "R@0 U'@134", so both can read each other's recordings. */
export const writeTurns = (turns: readonly Turn[]) =>
  turns.map(({ face, amount, at }) => `${FACES[face]}${amount === 1 ? '' : "'"}@${Math.round(at)}`).join(' ');

/** Null when the text is not a recording. A half turn becomes two quarter turns. */
export function readTurns(text: string): Turn[] | null {
  const turns: Turn[] = [];
  for (const token of text.replaceAll(' @', '@').split(/\s+/).filter(Boolean)) {
    const [, letter, amount, at] = /^([URFDLB])(2'?|')?@(\d+)$/.exec(token) ?? [];
    if (!letter) return null;
    const turn: Turn = { face: FACES.indexOf(letter), amount: amount === "'" ? -1 : 1, at: Number(at) };
    if (turns.length > 0 && turn.at < turns.at(-1)!.at) return null;
    turns.push(turn);
    if (amount?.startsWith('2')) turns.push({ ...turn });
  }
  return turns.length > 0 ? turns : null;
}

/** The cube before the first turn and after each one, worked out from how it was in the end. */
export function positions(turns: readonly Turn[], end: Stickers = SOLVED): Stickers[] {
  const start = turns.reduceRight(
    (cube, { face, amount }) => applyTurn(cube, faceTurn(face, amount === 1 ? -1 : 1)),
    end,
  );
  const all = [start];
  for (const { face, amount } of turns) all.push(applyTurn(all.at(-1)!, faceTurn(face, amount)));
  return all;
}

/** A quarter turn as a person would name it, seen from outside the cube. */
export interface Move extends LayerTurn {
  /** One letter, with ' for anticlockwise. Small letters are wide turns, and x, y and z the whole cube. */
  name: string;
  at: number;
  /** How many reported turns are done once this one is. Turns of the whole cube count for a half. */
  done: number;
}

export const isRotation = (move: LayerTurn) => move.layer === null;

/** Both halves of a slice turn are reported within this time of each other. */
const SLICE_MS = 80;
const SLICES = ['M', 'E', 'S'];
const SLICE_LEADERS = ['L', 'D', 'F'].map((letter) => FACES.indexOf(letter));

/** One turn of the hand: an outer layer, or a slice, which a cube reports as both layers beside it. */
interface Action extends Turn {
  isSlice: boolean;
  done: number;
  /** What a slice was reported as. Two hands turning both layers at once look the same. */
  halves?: Action[];
}

/** Both layers around the `apart` face are taken as turned by two hands, never as a slice. */
function actionsOf(turns: readonly Turn[], apart?: number): Action[] {
  const paired = new Set<number>();
  const actions: Action[] = [];
  turns.forEach((turn, i) => {
    if (paired.has(i)) return;
    let j = i + 1;
    while (
      j < turns.length && turns[j].at - turn.at <= SLICE_MS && turns[j].face % 3 === turn.face % 3 &&
      (paired.has(j) || turns[j].face !== opposite(turn.face) || turns[j].amount === turn.amount)
    ) j++;
    const other = turns[j];
    const isSlice = other && turn.face % 3 !== (apart ?? NaN) % 3 && other.at - turn.at <= SLICE_MS
      && other.face === opposite(turn.face) && other.amount !== turn.amount;
    if (isSlice) paired.add(j);
    // The second half of a slice can come in after the start of the next turn.
    const last = actions.at(-1);
    const single = (own: Turn, place: number): Action =>
      ({ ...own, isSlice: false, at: Math.max(own.at, last?.at ?? 0), done: Math.max(place + 1, last?.done ?? 0) });
    if (!isSlice) return void actions.push(single(turn, i));
    const whole = single(other, j);
    actions.push({ ...turn, isSlice, at: whole.at, done: whole.done, halves: [single(turn, i), whole] });
  });
  return actions;
}

/** Where each centre is now. */
type Faces = readonly number[];
const turnFaces = (faces: Faces, turn: Pick<LayerTurn, 'axis' | 'way'>) => faces.map((face) => turnedFace(face, turn));
const mark = (amount: number) => (amount === 1 ? '' : "'");

/** The action seen by someone holding the cube this way, and where the centres are afterwards. */
function nameAction({ face, amount, at, isSlice, done }: Action, faces: Faces): { move: Move; faces: Faces } {
  const shown = faces[face];
  const outer = faceTurn(shown, amount);
  if (!isSlice) return { move: { ...outer, name: FACES[shown] + mark(amount), at, done }, faces };
  // Both outer layers went one way round the centres, so the centres and the slice went the other way.
  const { axis } = outer;
  const way = outer.way === 1 ? -1 : 1;
  const clockwise = way === NORMALS[SLICE_LEADERS[axis]][axis];
  return { move: { axis, layer: 0, way, name: SLICES[axis] + (clockwise ? '' : "'"), at, done }, faces: turnFaces(faces, { axis, way }) };
}

/**
 * Two hands turning opposite layers report their quarter turns mixed up, such as U D' U for U2 D'. The
 * order makes no difference to the cube, so equal ones are put next to each other, unless a step starts there.
 */
function sortOpposite(moves: Move[], starts: readonly number[] = []): Move[] {
  const isOuter = ({ layer }: Move) => layer === 1 || layer === -1;
  for (let from = 0, to; from < moves.length; from = to) {
    to = from + 1;
    while (to < moves.length && isOuter(moves[from]) && isOuter(moves[to]) && moves[to].axis === moves[from].axis && !starts.includes(moves[to - 1].done)) to++;
    const run = moves.slice(from, to);
    const sorted = [...run.filter(({ layer }) => layer === run[0].layer), ...run.filter(({ layer }) => layer !== run[0].layer)];
    sorted.forEach((move, i) => (moves[from + i] = { ...move, at: run[i].at, done: run[i].done }));
  }
  return moves;
}

/**
 * Turns the reports into moves. A smart cube knows its turns only relative to its own centres, so it
 * reports M as L' and R at the same moment, and every turn after that under another name, because the
 * centres have moved. This puts both right. `hold` is how the cube is held at the start, and nothing is
 * read as a slice next to the face `apart`.
 */
export function movesOf(turns: readonly Turn[], hold = HOLDS[0], apart?: number): Move[] {
  let faces: Faces = hold.faces;
  return sortOpposite(actionsOf(turns, apart).map((action) => {
    const named = nameAction(action, faces);
    faces = named.faces;
    return named.move;
  }));
}

/*
 * Reading a recording the way it was done. A cube cannot feel the difference between L and a wide r,
 * which differ only by a turn of the whole cube, and it never reports turning the whole cube either. But
 * hands have habits: they like R and U, avoid B, and have the cube upright again at the end of a step. So
 * of all the readings that lead to the same cube, this takes the one that is easiest to do.
 */

/** How awkward each turn is, by face in the order URFDLB. */
const AWKWARD = [0, 0, 0.6, 0.7, 0.35, 1.3];
const AWKWARD_WIDE = [2, 0.5, 1.35, 2, 0.9, 3];
/** In the first step people turn any face, but hardly ever two layers. */
const AWKWARD_FIRST = [0, 0, 0.3, 0.2, 0.2, 0.7];
const WIDE_FIRST = 1;
/** M, E and S. Turning U and D at once is common and E is not, so E is for when nothing after it makes sense without. */
const AWKWARD_SLICE = [0.1, 3, 0.8];
/** Beginning another way than white on top, green in front, or that turned over. */
const OTHER_START = 0.5;
/** The base of the solve is not underneath at the end of a step. */
const NOT_UPRIGHT = 2;
/** Turning the whole cube takes about this long, so it needs a pause. */
const ROTATE_MS = 200;

const holdIndex = new Map(HOLDS.map(({ faces }, i) => [faces.join(), i]));
const ROTATIONS = [
  ['y', 1.5], ["y'", 1.5], ['y2', 2], ['x', 2.5], ["x'", 2.5], ['z', 2.5], ["z'", 2.5], ['x2', 4], ['z2', 4],
].map(([name, cost]) => {
  const turns = parseAlg(name as string);
  return {
    cost: cost as number,
    moves: turns.map((turn) => ({ ...turn, name: turns.length > 1 ? (name as string)[0] : (name as string) })),
    /** For each hold, the one it leads to. */
    to: HOLDS.map(({ faces }) => holdIndex.get(turns.reduce(turnFaces, faces as Faces).join())!),
  };
});

interface Reading {
  cost: number;
  /** How the cube is held now, as a place in HOLDS. */
  hold: number;
  /** One, or two for opposite layers turned at once. */
  moves?: Move[];
  /** Whole-cube turns just before the move. */
  rotation?: (typeof ROTATIONS)[number];
  before?: Reading;
}

/**
 * The most natural reading of a solve. `bottom` is the colour it was built on, when known, and `starts`
 * are the turns that begin a step, where people look around and take the cube in another way. `upright`
 * says whether that colour's centre stays underneath, which Roux does not do.
 */
export function readNaturally(turns: readonly Turn[], bottom: number | null, starts: readonly number[], upright = bottom !== null) {
  const usual = HOLDS.indexOf(holdWithBottom(bottom ?? 3));
  const down = FACES.indexOf('D');
  const lies = HOLDS.map(({ faces }) => bottom === null || faces[bottom] === down);
  /** The best reading for each way the cube can be held by now. */
  let best: (Reading | undefined)[] = HOLDS.map((_, hold) =>
    lies[hold] ? { cost: hold === usual ? 0 : bottom === null ? 2 : OTHER_START, hold } : undefined,
  );
  const keep = (among: (Reading | undefined)[], reading: Reading) => {
    if (reading.cost < (among[reading.hold]?.cost ?? Infinity)) among[reading.hold] = reading;
  };
  const settle = () => {
    if (upright) best = best.map((reading, hold) => reading && (lies[hold] ? reading : { ...reading, cost: reading.cost + NOT_UPRIGHT }));
  };
  const firstEnd = starts.find((start) => start > 0) ?? 0;
  let doneBefore = 0;
  let last = 0;
  for (const action of actionsOf(turns)) {
    if (doneBefore > 0) {
      const isStart = starts.includes(doneBefore);
      if (isStart) settle();
      const ease = action.at - last < ROTATE_MS ? 3 : isStart ? 0.6 : 1;
      for (const before of [...best]) {
        for (const rotation of before ? ROTATIONS : []) {
          keep(best, { cost: before!.cost + rotation.cost * ease, hold: rotation.to[before!.hold], rotation, before });
        }
      }
    }
    const isFirst = doneBefore < firstEnd;
    const next: typeof best = HOLDS.map(() => undefined);
    for (const before of best) {
      if (!before) continue;
      const held = HOLDS[before.hold].faces;
      const { move, faces } = nameAction(action, held);
      const shown = held[action.face];
      const awkward = isFirst ? AWKWARD_FIRST : AWKWARD;
      if (action.halves) {
        keep(next, { cost: before.cost + AWKWARD_SLICE[move.axis], hold: holdIndex.get(faces.join())!, moves: [move], before });
        keep(next, {
          cost: before.cost + awkward[shown] + awkward[opposite(shown)],
          hold: before.hold, moves: action.halves.map((half) => nameAction(half, held).move), before,
        });
        continue;
      }
      keep(next, { cost: before.cost + awkward[shown], hold: before.hold, moves: [move], before });
      // The same, as a wide turn of the other two layers: the centres go along with the hand.
      const other = opposite(shown);
      const wide = faceTurn(other, action.amount);
      keep(next, {
        cost: before.cost + AWKWARD_WIDE[other] + (isFirst ? WIDE_FIRST : 0),
        hold: holdIndex.get(turnFaces(held, wide).join())!,
        moves: [{ ...wide, layer: wide.layer === 1 ? 0.5 : -0.5, name: FACES[other].toLowerCase() + mark(action.amount), at: action.at, done: action.done }],
        before,
      });
    }
    best = next;
    doneBefore = action.done;
    last = action.at;
  }
  settle();

  let ending = best.reduce((a, b) => (!a || (b && b.cost < a.cost) ? b : a))!;
  const path = [ending];
  while (ending.before) path.unshift((ending = ending.before));
  const moves: Move[] = [];
  path.forEach(({ moves: own, rotation }, i) => {
    if (own) moves.push(...own);
    else if (rotation) {
      const { at, done } = moves.at(-1)!;
      const gap = (path[i + 1].moves![0].at - at) / (rotation.moves.length + 1);
      rotation.moves.forEach((turn, k) => moves.push({ ...turn, at: at + gap * (k + 1), done: done + 0.5 }));
    }
  });
  return { hold: HOLDS[path[0].hold], moves: sortOpposite(moves, starts) };
}

/** The hold with the given face underneath, turned as little as possible from white on top, green in front. */
export function holdWithBottom(face: number) {
  const down = FACES.indexOf('D');
  const front = FACES.indexOf('F');
  const fits = HOLDS.filter((hold) => hold.faces[face] === down);
  return fits.find((hold) => hold.faces[front] === front) ?? fits[0];
}

export interface Word {
  text: string;
  from: number;
  to: number;
  /** How many moves are finished after it. */
  done: number;
  /** The same for the first half of a half turn. */
  half?: number;
}

/** Moves as text, with two equal quarter turns in a row written as one half turn. */
export function writeMoves(moves: readonly Move[]): Word[] {
  const words: Word[] = [];
  moves.forEach((move, i) => {
    const last = words.at(-1);
    if (last && moves[i - 1].name === move.name && last.text === move.name) {
      words[words.length - 1] = { ...last, text: `${move.name[0]}2`, to: move.at, done: move.done, half: last.done };
    } else words.push({ text: move.name, from: move.at, to: move.at, done: move.done });
  });
  return words;
}

/** Whether a recording from elsewhere really solves the scramble, in some hold, in about the time given. */
export function isRecordingOf(text: string, scramble: string, ms: number): boolean {
  const turns = readTurns(text);
  if (!turns || Math.abs(turns.at(-1)!.at - ms) > 1000 + ms * 0.05) return false;
  try {
    const wanted = positions(turns)[0].join();
    const scrambled = applyAlg(SOLVED, scramble);
    return HOLDS.some(({ turns: hold, faces }) => {
      // Scrambled in another hold, every sticker is in another place and has the colour of another face.
      const held = hold.reduce(applyTurn, scrambled);
      return held.map((colour) => faces[colour]).join() === wanted;
    });
  } catch {
    return false; // a scramble in another notation
  }
}
