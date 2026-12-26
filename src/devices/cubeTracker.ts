import {
  cubeTimestampLinearFit,
  type SmartCubeEvent,
  type SmartCubeMoveEvent,
} from 'smartcube-web-bluetooth';
import {
  addTurn,
  combine,
  CubieCube,
  fromFacelets,
  invert,
  missedTurns,
  scramblePaths,
  SOLVED_FACELET,
  turn,
  turnName,
  turnsBetween,
  type MissedTurn,
  type Step,
  heldBy,
  namedAs,
  pathOf,
} from './cubeState';
import { writeTurns, type Turn } from '../core/recording';

/**
 * free: connected, but the current event has no scramble the cube can follow
 * unsolved: the cube is neither solved nor part-way through the scramble
 * unfinished: a timer stopped the clock, but the cube is not solved
 */
export type CubeStage = 'free' | 'unsolved' | 'scrambling' | 'scrambled' | 'solving' | 'unfinished';

/** `done` counts the scramble moves already made. */
export interface CubeStatus extends Step {
  stage: CubeStage;
  solved: boolean;
  /** Turns that would undo a mistake in the scramble. */
  undo: string[];
  /** Moves from where the cube was to the same scramble, when it did not start solved. `done` counts these then. */
  way: string | null;
  /** For an unfinished solve: whether one turn would have solved it, which is a +2. */
  isOneTurnShort: boolean;
  /** The scrambled cube was turned before the timer started, so the solve will be a DNF. */
  isTurnedTooSoon: boolean;
}

/** What a cube recorded of a solve that a timer timed. */
export interface Recording {
  turns: string;
  /** From the start of the clock to the first turn, in milliseconds. */
  pickup: number;
  /** The colours at the end, if it was not solved. */
  end?: string;
}

export type CubeChange = { type: 'turn'; move: string } | { type: 'sync' };

interface Handlers {
  onScrambled: () => void;
  onStart: (time: number) => void;
  /** `turns` is the recording of the solve. Missing if any turn of it was. */
  onSolved: (ms: number, turns?: string) => void;
  /** The cube was solved while its connection was down, so nobody knows when. */
  onSolvedUnseen: () => void;
  /** The scrambled cube was turned while its connection was down, so nobody knows when. */
  onStartedUnseen: () => void;
  onStatus: (status: CubeStatus) => void;
  /** For the on-screen cube: one turn to animate, or a new position to show. */
  onCube: (change: CubeChange) => void;
  /** What this cube says when it is really solved, to be remembered for next time. Null once it is right again. */
  onClaim: (claim: string | null) => void;
  /** The cube missed this many turns of the solve, which have been put back in. */
  onRepaired: (turns: number) => void;
}

/** What became of a solve that a timer stopped. */
export interface Outcome {
  /** The cube is solved. The recording is missing if some of its turns are. */
  onSolved: (recording: Recording | null) => void;
  /** The scrambled cube was turned before the clock started, which is a DNF. Comes before the others. */
  onTurnedTooSoon: () => void;
  /** It is not. One turn short is a +2, and more is a DNF. */
  onUnsolved: (isOneTurnShort: boolean, recording: Recording | null) => void;
}

type Move = Pick<
  SmartCubeMoveEvent,
  'face' | 'direction' | 'move' | 'localTimestamp' | 'cubeTimestamp' | 'serial'
> & {
  /** When a turn that nobody heard was found out about. */
  foundAt?: number;
};

/** What to go by when a turn was never timed. */
const USUAL_GAP_MS = 150;

/** Spreads turns that were never timed evenly between the ones that were, and past the last one at the usual pace. */
function fillIn(times: readonly (number | null)[]): number[] {
  const known = times.flatMap((time, i) => (time === null ? [] : [{ time, i }]));
  const gaps = known.slice(1).flatMap(({ time, i }, k) => (i === known[k].i + 1 ? [time - known[k].time] : []));
  const usual = gaps.length ? Math.min(400, Math.max(40, gaps.sort((a, b) => a - b)[gaps.length >> 1])) : USUAL_GAP_MS;
  return times.map((time, i) => {
    if (time !== null) return time;
    const before = known.findLast((k) => k.i < i);
    const after = known.find((k) => k.i > i);
    if (!before) return after!.time - (after!.i - i) * usual;
    if (!after) return before.time + (i - before.i) * usual;
    return before.time + ((after.time - before.time) * (i - before.i)) / (after.i - before.i);
  });
}

/**
 * When each turn was made, in milliseconds since the first. The last one is the time of the solve.
 *
 * Bluetooth delivers turns late and unevenly, so the cube's own clock is the better ruler, but it
 * drifts. Fitting it to the computer's clock (a method first used in csTimer) gets the best of
 * both. If the fit disagrees wildly with the computer, the computer wins.
 */
export function turnTimes(moves: readonly Move[]): number[] {
  const heard = moves.filter((m) => m.localTimestamp !== null);
  if (heard.length === 0) return moves.map(() => 0);
  const foundAt = moves.at(-1)!.foundAt ?? Infinity;
  const inOrder = (times: readonly (number | null)[]) => {
    const whole = fillIn(times);
    const longest = foundAt - heard[0].localTimestamp!;
    let latest = 0;
    return whole.map((time) => (latest = Math.min(longest, Math.max(latest, time - whole[0]))));
  };
  const byComputer = inOrder(moves.map((m) => m.localTimestamp));
  const measured = byComputer.at(-1)!;
  if (heard.filter((m) => m.cubeTimestamp !== null).length < 2) return byComputer;
  const clocked = moves.filter((m) => m.cubeTimestamp !== null);
  const fitted = cubeTimestampLinearFit(clocked.map((m) => ({ ...m }))).map((m) => m.cubeTimestamp!);
  const byCube = inOrder(moves.map((m) => (m.cubeTimestamp === null ? null : fitted[clocked.indexOf(m)])));
  const end = byCube.at(-1)!;
  return Number.isFinite(end) && Math.abs(end - measured) <= 250 + measured * 0.05 ? byCube : byComputer;
}

/** Messages from the timer and the cube can overtake each other. No hand is on the cube this shortly before the clock starts. */
const EARLY_MS = 300;
/** A turn heard longer after the clock stopped than this was made after it. */
const LATE_MS = 600;
/** The turns can seem to take a little longer than the whole solve did, since two radios are never exactly as fast. */
const OVERLAP_MS = 300;

/** Places the turns within the time of the timer. Null when they cannot belong together. */
function fitInto(ms: number, startedAt: number, turns: Turn[], heardAt: readonly (number | null)[]): Recording | null {
  const length = turns.at(-1)!.at;
  if (length > ms + OVERLAP_MS) return null;
  // Every turn heard says when the first one was, give or take its delay. The middle one is the best guess.
  const guesses = heardAt.flatMap((at, i) => (at === null ? [] : [at - turns[i].at])).sort((a, b) => a - b);
  const first = guesses[guesses.length >> 1] ?? startedAt;
  const fitted = length > ms ? turns.map((turn) => ({ ...turn, at: (turn.at * ms) / length })) : turns;
  const room = ms - fitted.at(-1)!.at;
  return { turns: writeTurns(fitted), pickup: Math.floor(Math.max(0, Math.min(room, first - startedAt))) };
}

export const solveDuration = (moves: readonly Move[]): number => turnTimes(moves).at(-1) ?? 0;

/** A turn nobody heard, but that must have been made. */
const ghost = (face: number, amount: 1 | 3) => ({
  face, direction: amount === 1 ? 0 : 1, move: turnName(face, amount), localTimestamp: null, cubeTimestamp: null,
});

const START: Step = { done: 0, half: false };
/** After more wrong turns than this, going on from there is easier than going back. */
const FEW_WRONG = 2;

const isNewer = (serial: number, than: number) => {
  const ahead = (serial - than) & 0xff;
  return ahead > 0 && ahead < 128;
};

/**
 * Follows a smart cube: solved, through the scramble, to solved again.
 *
 * A cube counts its own turns, and that count can be wrong, for example after a turn it missed or if
 * it was taken apart. So `reported` is what the cube claims, and `correction` turns the claim into
 * the real position. Telling us "my cube is solved" sets the correction, and it keeps working
 * however often the cube repeats its wrong claim.
 */
export class CubeTracker {
  private reported = new CubieCube();
  private correction: CubieCube | null = null;
  private stage: CubeStage = 'free';
  /** Positions along the scramble, one set for each way of holding the cube. */
  private paths: Map<string, Step>[] | null = null;
  /** The hold the user scrambles in. Kept between solves. */
  private hold = 0;
  private scrambleLength = 0;
  private step: Step = START;
  private way: { moves: string; path: Map<string, Step> } | null = null;
  /** Turns made since the cube left the scramble. Null when it was never on it. */
  private astray: [number, number][] | null = null;
  private moves: Move[] = [];
  /** The cube before the first of those moves. */
  private began = new CubieCube();
  private serial: number | undefined;
  /** The connection was lost during this solve. */
  private interrupted = false;
  /** And no turn has been heard since. */
  private unheard = false;
  /** The connection was lost with the cube scrambled and the solve about to start. */
  private lostReady = false;
  /** The user said the cube is solved and has not turned it since. */
  private toldSolved = false;
  /** Whether a timer starts and stops the clock. Then the cube only records what happens in between. */
  private isTimed = false;
  /** Nobody times the solve: the coach is teaching. */
  private isOnlyWatched = false;
  /** Blindfolded, a cube that is not solved in the end usually really is not. */
  private isBlind = false;
  private timerStartedAt = 0;
  private stopped: { ms: number; startedAt: number; at: number; outcome: Outcome } | null = null;
  /** The latest turns before the clock started, with the cube as it was before each. */
  private lately: { move: Move; before: CubieCube; at: number }[] = [];
  /** When the scrambled cube was turned while the timer had not started yet, which is not allowed. */
  private turnedAt: number | null = null;

  constructor(private readonly handlers: Handlers) {}

  /** A solve is being recorded, or one that a timer stopped is still waiting for its last turns. */
  get isOpen() {
    return this.stage === 'solving' || this.stage === 'unfinished';
  }

  get isStopped() {
    return this.stopped !== null;
  }

  get cube(): CubieCube {
    return this.correction ? combine(this.correction, this.reported) : this.reported;
  }

  get facelets() {
    return this.cube.toFaceCube();
  }

  get status(): CubeStatus {
    return {
      stage: this.stage,
      solved: this.facelets === SOLVED_FACELET,
      ...this.step,
      undo: namedAs((this.astray ?? []).map(([face, amount]) => turnName(face, 4 - amount)).reverse().join(' '), this.hold).split(' ').filter(Boolean),
      way: this.way?.moves ?? null,
      isOneTurnShort: this.stage === 'unfinished' && this.isOneTurnShort(),
      isTurnedTooSoon: this.turnedAt !== null,
    };
  }

  private isOneTurnShort() {
    const { cube } = this;
    return [0, 1, 2, 3, 4, 5].some((face) => [1, 2, 3].some((amount) => turn(cube, face, amount).toFaceCube() === SOLVED_FACELET));
  }

  /** Says who starts and stops the clock. */
  timeBy(who: 'cube' | 'timer', isBlind = false) {
    if (this.isTimed !== (who === 'timer') && this.isOpen) this.reset();
    this.isTimed = who === 'timer';
    this.isBlind = isBlind;
    this.lately = [];
  }

  /** Goes on following the cube, but without a solve ever starting. */
  watchOnly(on: boolean) {
    if (on === this.isOnlyWatched) return;
    this.isOnlyWatched = on;
    this.turnedAt = null;
    this.lately = [];
    if (this.isOpen) this.reset();
  }

  /** The timer started, so the turns from now on are a solve. */
  begin(time: number) {
    if (!this.isTimed || this.isOnlyWatched || this.stage === 'solving') return;
    this.began = this.cube;
    this.moves = [];
    this.takeFrom(time);
    if (this.began.toFaceCube() === SOLVED_FACELET) return; // solved with another cube
    this.interrupted = this.unheard = this.lostReady = false;
    this.stopped = null;
    this.timerStartedAt = time;
    this.moveTo('solving');
  }

  /** Turns heard shortly before the clock started belong to the solve. */
  private takeFrom(startedAt: number) {
    const from = startedAt - EARLY_MS;
    const early = this.lately.filter(({ at }) => at > from);
    this.lately = this.lately.filter(({ at }) => at <= from);
    this.began = early[0]?.before ?? this.began;
    this.moves.unshift(...early.map(({ move }) => move));
    if (this.turnedAt !== null && this.turnedAt > from) this.turnedAt = null;
  }

  /** Inspection begins. Whatever was done to the cube before is forgotten if it is scrambled as it should be. */
  startOver() {
    if (this.stage !== 'scrambled' || this.turnedAt === null) return;
    this.turnedAt = null;
    this.moveTo('scrambled');
  }

  /**
   * The timer stopped at `at` with a time of `ms`. The cube is usually solved by then, but its last turns can
   * still be on their way.
   */
  stop(ms: number, at: number, outcome: Outcome) {
    if (!this.isTimed || this.stage !== 'solving') return;
    // Both messages of the timer say when it started, and neither can come too early.
    const startedAt = Math.min(this.timerStartedAt, at - ms);
    this.stopped = { ms, at, startedAt, outcome };
    this.takeFrom(startedAt);
    if (this.turnedAt !== null) outcome.onTurnedTooSoon();
    this.turnedAt = null;
    this.finishIfSolved();
  }

  /** Nothing more is on its way for a solve that the timer stopped, so the cube really was not solved. */
  giveUp() {
    if (!this.stopped || this.stage !== 'solving') return;
    // Without a turn, or out of reach, it cannot tell: another cube may have been solved.
    if (this.moves.length === 0 || this.unheard) return this.reset();
    this.moveTo('unfinished');
    this.stopped.outcome.onUnsolved(this.isOneTurnShort(), this.recordTimed(this.stopped, this.facelets));
  }

  /** Begins with a fresh connection. `solvedAs` is what this cube reported when it was last solved. */
  connect(solvedAs: string | null) {
    this.reported = new CubieCube();
    this.serial = undefined;
    this.moves = [];
    const claim = solvedAs ? fromFacelets(solvedAs) : null;
    this.correction = claim ? invert(claim) : null;
    this.toldSolved = false;
    this.stopped = null;
    this.lately = [];
    this.turnedAt = null;
    this.stage = 'free';
    this.locate();
    this.handlers.onCube({ type: 'sync' });
  }

  /**
   * Carries on after the connection was lost and found again. The cube kept counting meanwhile, so its
   * next report says where it is. Its own clock may have started over, so it is no longer relied on.
   */
  resume() {
    this.serial = undefined;
    if (this.isOpen) this.interrupted = this.unheard = true;
    this.lostReady = this.stage === 'scrambled' && !this.isTimed && !this.isOnlyWatched;
  }

  /** The sides of the cube that are on top and in front, going by how it was scrambled last. */
  get held() {
    return heldBy(this.hold);
  }

  /** Where the cube is and where it should be, once it is too far from the way there to simply go back. */
  get astrayFrom(): { from: CubieCube; to: CubieCube } | null {
    if (!this.paths || this.isOpen || (this.stage !== 'unsolved' && !(this.stage === 'scrambling' && this.astray!.length > FEW_WRONG))) return null;
    const end = [...this.paths[this.hold].keys()].at(-1)!;
    return { from: this.cube, to: fromFacelets(end)! };
  }

  /** The way to the scramble from where the cube is, by the cube's own sides. */
  takeWay(moves: string) {
    if (!this.astrayFrom) return;
    const named = namedAs(moves, this.hold);
    this.way = { moves: named, path: pathOf(named, this.hold, this.cube) };
    this.locate();
  }

  /** Null when the current event is not one a smart cube can follow. */
  setScramble(alg: string | null) {
    this.paths = null;
    this.way = null;
    if (alg !== null) {
      try {
        this.paths = scramblePaths(alg);
        this.scrambleLength = alg.trim().split(/\s+/).length;
      } catch {
        // Blindfolded scrambles end in wide turns, which a cube cannot report. It is shown but not followed.
      }
    }
    if (this.isOpen) return;
    this.turnedAt = null;
    this.locate();
  }

  /** The user says the cube is scrambled, whichever way that was done. */
  arm() {
    if (this.isOpen || this.stage === 'scrambled' || this.status.solved) return;
    this.turnedAt = null;
    this.moveTo('scrambled');
    this.handlers.onScrambled();
  }

  /**
   * The cube in the user's hands is solved, whatever it claims. During a solve this also finishes it,
   * timed to the last turn.
   */
  markSolved() {
    this.toldSolved = true;
    // The turns it missed are worth finding, or there would be nothing to play back.
    const missed = this.stopped && !this.unheard ? this.lastTurns() ?? this.findMissed(2) : null;
    if (missed) return this.putBack(missed);
    this.correct();
    this.handlers.onCube({ type: 'sync' });
    if (this.isOpen) this.finish();
    else this.locate();
  }

  /** The turns that are left to a solved cube, if there are only a few. */
  private lastTurns(): MissedTurn[] | null {
    const left = turnsBetween(this.cube, new CubieCube());
    return left && left.length > 0 ? left.map(([face, amount]) => ({ after: this.moves.length, face, amount })) : null;
  }

  private findMissed(most: 1 | 2): MissedTurn[] | null {
    const made = this.moves.map(({ face, direction }): [number, number] => [face, direction === 0 ? 1 : 3]);
    return missedTurns(this.began, made, most);
  }

  /**
   * For when the cube has been still for a moment during a solve and nothing is on its way any more. If it
   * would be solved had it not missed `most` turns or fewer, it did miss them, and the solve is over.
   */
  repair(most: 1 | 2) {
    if (!this.isOpen || this.unheard) return;
    // A timer says itself when the solve is over.
    if (this.isTimed && (!this.stopped || this.isBlind)) return;
    const missed = this.findMissed(most);
    if (missed) this.putBack(missed);
  }

  /** Adds the turns the cube missed to the recording, which completes it. */
  private putBack(missed: readonly MissedTurn[]) {
    const back = missed.flatMap(({ after, face, amount }) => {
      const move: Move = { ...ghost(face, amount === 3 ? 3 : 1), serial: undefined };
      return amount === 2 ? [{ after, move }, { after, move }] : [{ after, move }];
    });
    const between = (after: number) => back.filter((b) => b.after === after).map((b) => b.move);
    this.moves = [...this.moves.flatMap((move, i) => [...between(i), move]), ...between(this.moves.length)];
    this.correct();
    this.handlers.onCube({ type: 'sync' });
    this.finish();
    this.handlers.onRepaired(back.length);
  }

  /** Takes the cube to be solved, whatever it claims. */
  private correct() {
    const claim = this.reported.toFaceCube();
    this.correction = claim === SOLVED_FACELET ? null : invert(this.reported);
    this.handlers.onClaim(this.correction && claim);
  }

  /** Somebody stops in the middle of a solve. Gives what they did so far, or null if some of the turns are missing. */
  leave(): { turns: string; end: string } | null {
    if (!this.isOpen) return null;
    const { turns, end } = this.record();
    const isWhole = turns.length > 0 && end === this.facelets;
    this.reset();
    return isWhole ? { turns: writeTurns(turns), end } : null;
  }

  /** Gives up on the current solve. */
  reset() {
    // Still scrambled as before a timer started, which is no news.
    const isUntouched = this.isTimed && this.isOpen && this.moves.length === 0;
    this.moves = [];
    this.lately = [];
    this.stopped = null;
    this.turnedAt = null;
    this.interrupted = this.unheard = false;
    this.stage = isUntouched ? 'scrambled' : 'free';
    this.locate();
  }

  handle(event: SmartCubeEvent) {
    if (event.type === 'MOVE') this.onMove(event);
    else if (event.type === 'FACELETS') this.onReport(event.facelets, event.serial, event.timestamp);
  }

  private onMove(event: SmartCubeMoveEvent & { timestamp: number; foundAt?: number }) {
    // The cube was not solved in time, and is now being turned for something else.
    if (this.stopped && event.localTimestamp !== null && event.localTimestamp > this.stopped.at + LATE_MS) {
      this.giveUp();
      this.reset();
    }
    const amount = event.direction === 0 ? 1 : 3;
    const before = this.cube;
    // A turn recovered late may already be part of a position the cube reported since.
    if (event.serial !== undefined && this.serial !== undefined && !isNewer(event.serial, this.serial)) {
      if (!this.isOpen) return;
      const known = this.moves.findIndex((move) => move.serial === event.serial);
      if (known < 0) this.moves.push(event);
      else if (this.moves[known].cubeTimestamp === null) this.moves[known] = event;
      return this.finishIfSolved();
    }
    this.reported = turn(this.reported, event.face, amount);
    this.serial = event.serial;
    this.toldSolved = false;
    this.handlers.onCube({ type: 'turn', move: event.move });
    this.trustIfSolved();

    if (this.isOpen) {
      this.unheard = false;
      this.moves.push(event);
    } else if (this.stage === 'scrambled' && !this.isTimed && !this.isOnlyWatched) {
      this.moves = [event];
      this.began = before;
      this.lostReady = false;
      this.moveTo('solving');
      this.handlers.onStart(event.localTimestamp ?? event.timestamp);
    } else {
      const at = event.localTimestamp ?? event.timestamp;
      this.noteTurn(at);
      if (this.isTimed) this.lately = [...this.lately.slice(-5), { move: event, before, at }];
      this.locate([event.face, amount]);
    }
    this.finishIfSolved();
  }

  /** A turn that does not start the clock was made at `at`. */
  private noteTurn(at: number) {
    if (this.isTimed && !this.isOnlyWatched && this.stage === 'scrambled') this.turnedAt ??= at;
  }

  /** Claiming to be exactly solved cannot happen by chance, so then the cube is right and the correction is not. */
  private trustIfSolved(): boolean {
    if (!this.correction || this.reported.toFaceCube() !== SOLVED_FACELET) return false;
    this.correction = null;
    this.handlers.onClaim(null);
    return true;
  }

  private onReport(facelets: string, serial: number | undefined, timestamp: number) {
    const claim = fromFacelets(facelets);
    if (!claim) return;
    const { lostReady, serial: latest } = this;
    if (serial !== undefined && latest !== undefined && isNewer(latest, serial)) return; // out of date
    this.lostReady = false;
    if (facelets === this.reported.toFaceCube()) {
      this.serial ??= serial;
      if (this.trustIfSolved()) this.changed();
      return;
    }
    // Turns that got lost on the way show in the position. Not after a break: then nobody knows when they were made.
    const isUnbroken = !lostReady && !this.unheard && !this.toldSolved;
    const made = latest !== undefined && serial !== undefined ? (serial - latest) & 0xff : undefined;
    // A cube that does not number its turns is only sure to have made these during a solve.
    const lost = isUnbroken && (made !== undefined || this.isOpen) ? turnsBetween(this.reported, claim) : null;
    if (lost && (made === undefined || lost.length === made)) {
      lost.forEach(([face, amount], i) =>
        this.onMove({
          ...ghost(face, amount), type: 'MOVE', timestamp, foundAt: timestamp,
          serial: made === undefined ? undefined : (latest! + i + 1) & 0xff,
        }),
      );
      return;
    }
    this.serial = serial ?? latest;
    this.reported = claim;
    if (!this.trustIfSolved() && this.toldSolved) this.correct();
    this.noteTurn(timestamp);
    this.changed();
    if (lostReady && this.stage !== 'scrambled') this.handlers.onStartedUnseen();
  }

  /** The cube turned out to be somewhere else than thought. */
  private changed() {
    this.handlers.onCube({ type: 'sync' });
    if (this.isOpen) this.finishIfSolved();
    else this.locate();
  }

  /** Works out where the cube is on the way from solved to scrambled. */
  private locate(latest?: [number, number]) {
    if (this.facelets === SOLVED_FACELET) this.turnedAt = null; // that scramble is done with
    if (!this.paths) {
      this.step = START;
      this.astray = null;
      this.moveTo('free');
      return;
    }
    const found = this.findStep(this.paths);
    if (found) this.way = null;
    const step = found ?? this.way?.path.get(this.facelets);
    if (step) {
      this.step = step;
      this.astray = [];
      const wasScrambled = this.stage === 'scrambled';
      const isScrambled = !this.way && step.done === this.scrambleLength;
      this.moveTo(isScrambled ? 'scrambled' : 'scrambling');
      if (isScrambled && !wasScrambled) this.handlers.onScrambled();
      return;
    }
    this.astray = latest && this.astray ? addTurn(this.astray, ...latest) : null;
    if (!this.astray) {
      this.step = START;
      this.way = null;
    }
    this.moveTo(this.astray ? 'scrambling' : 'unsolved');
  }

  /**
   * After one or two turns, a mistake in the usual hold looks the same as a correct start in another
   * one. So the hold only changes once three moves in a row fit a different one.
   */
  private findStep(paths: Map<string, Step>[]): Step | undefined {
    const { facelets } = this;
    const step = paths[this.hold].get(facelets);
    if (step) return step;
    const sure = Math.min(3, this.scrambleLength);
    const hold = paths.findIndex((path) => (path.get(facelets)?.done ?? 0) >= sure);
    if (hold < 0) return undefined;
    this.hold = hold;
    return paths[hold].get(facelets);
  }

  private finishIfSolved() {
    const isOver = this.isTimed ? this.stopped !== null : this.stage === 'solving';
    if (this.isOpen && isOver && this.facelets === SOLVED_FACELET) this.finish();
  }

  /** The turns so far with their times, and the cube they lead to. */
  private record() {
    const { interrupted, moves, began } = this;
    const times = turnTimes(interrupted ? moves.map((move) => ({ ...move, cubeTimestamp: null })) : moves);
    const turns = moves.map((move, i) => ({ face: move.face, amount: move.direction === 0 ? 1 as const : -1 as const, at: times[i] }));
    const end = turns.reduce((cube, { face, amount }) => turn(cube, face, amount === 1 ? 1 : 3), began);
    return { turns, end: end.toFaceCube() };
  }

  /** The recording of a solve that a timer timed. Null when some of its turns are missing. */
  private recordTimed({ ms, startedAt }: { ms: number; startedAt: number }, wanted: string): Recording | null {
    const { turns, end } = this.record();
    if (turns.length === 0 || end !== wanted) return null;
    const recording = fitInto(ms, startedAt, turns, this.moves.map((move) => move.localTimestamp));
    return recording && end !== SOLVED_FACELET ? { ...recording, end } : recording;
  }

  private finish() {
    const { unheard, stopped } = this;
    if (stopped) {
      const recording = this.recordTimed(stopped, SOLVED_FACELET);
      this.reset();
      return stopped.outcome.onSolved(recording);
    }
    const { turns, end } = this.record();
    this.reset();
    if (unheard) this.handlers.onSolvedUnseen();
    else this.handlers.onSolved(turns.at(-1)?.at ?? 0, end === SOLVED_FACELET ? writeTurns(turns) : undefined);
  }

  private moveTo(stage: CubeStage) {
    this.stage = stage;
    this.handlers.onStatus(this.status);
  }
}
