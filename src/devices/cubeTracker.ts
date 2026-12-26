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
  type Step,
} from './cubeState';
import { writeTurns } from '../core/recording';

/**
 * free: connected, but the current event has no scramble the cube can follow
 * unsolved: the cube is neither solved nor part-way through the scramble
 */
export type CubeStage = 'free' | 'unsolved' | 'scrambling' | 'scrambled' | 'solving';

/** `done` counts the scramble moves already made. */
export interface CubeStatus extends Step {
  stage: CubeStage;
  solved: boolean;
  /** Turns that would undo a mistake in the scramble. */
  undo: string[];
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

export const solveDuration = (moves: readonly Move[]): number => turnTimes(moves).at(-1) ?? 0;

/** A turn nobody heard, but that must have been made. */
const ghost = (face: number, amount: 1 | 3) => ({
  face, direction: amount === 1 ? 0 : 1, move: turnName(face, amount), localTimestamp: null, cubeTimestamp: null,
});

const START: Step = { done: 0, half: false };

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

  constructor(private readonly handlers: Handlers) {}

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
      undo: (this.astray ?? []).map(([face, amount]) => turnName(face, 4 - amount)).reverse(),
    };
  }

  /** Begins with a fresh connection. `solvedAs` is what this cube reported when it was last solved. */
  connect(solvedAs: string | null) {
    this.reported = new CubieCube();
    this.serial = undefined;
    this.moves = [];
    const claim = solvedAs ? fromFacelets(solvedAs) : null;
    this.correction = claim ? invert(claim) : null;
    this.toldSolved = false;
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
    if (this.stage === 'solving') this.interrupted = this.unheard = true;
    this.lostReady = this.stage === 'scrambled';
  }

  /** Null when the current event is not one a smart cube can follow. */
  setScramble(alg: string | null) {
    this.paths = null;
    if (alg !== null) {
      try {
        this.paths = scramblePaths(alg);
        this.scrambleLength = alg.trim().split(/\s+/).length;
      } catch {
        // Blindfolded scrambles end in wide turns, which a cube cannot report. It is shown but not followed.
      }
    }
    if (this.stage !== 'solving') this.locate();
  }

  /** For a cube scrambled some other way: the next turn starts the clock. */
  arm() {
    if (this.stage === 'solving' || this.stage === 'scrambled' || this.status.solved) return;
    this.moveTo('scrambled');
    this.handlers.onScrambled();
  }

  /**
   * The cube in the user's hands is solved, whatever it claims. During a solve this also finishes it,
   * timed to the last turn.
   */
  markSolved() {
    this.toldSolved = true;
    this.correct();
    this.handlers.onCube({ type: 'sync' });
    if (this.stage === 'solving') this.finish();
    else this.locate();
  }

  /**
   * For when the cube has been still for a moment during a solve and nothing is on its way any more. If it
   * would be solved had it not missed `most` turns or fewer, it did miss them, and the solve is over.
   */
  repair(most: 1 | 2) {
    if (this.stage !== 'solving' || this.unheard) return;
    const made = this.moves.map(({ face, direction }): [number, number] => [face, direction === 0 ? 1 : 3]);
    const missed = missedTurns(this.began, made, most);
    if (!missed) return;
    const back = missed.flatMap(({ after, face, amount }) => {
      const move: Move = { ...ghost(face, amount === 3 ? 3 : 1), serial: undefined };
      return amount === 2 ? [{ after, move }, { after, move }] : [{ after, move }];
    });
    this.moves = this.moves.flatMap((move, i) => [...back.filter(({ after }) => after === i).map((b) => b.move), move]);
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

  /** Gives up on the current solve. */
  reset() {
    this.moves = [];
    this.interrupted = this.unheard = false;
    this.stage = 'free';
    this.locate();
  }

  handle(event: SmartCubeEvent) {
    if (event.type === 'MOVE') this.onMove(event);
    else if (event.type === 'FACELETS') this.onReport(event.facelets, event.serial, event.timestamp);
  }

  private onMove(event: SmartCubeMoveEvent & { timestamp: number; foundAt?: number }) {
    const amount = event.direction === 0 ? 1 : 3;
    const before = this.cube;
    // A turn recovered late may already be part of a position the cube reported since.
    if (event.serial !== undefined && this.serial !== undefined && !isNewer(event.serial, this.serial)) {
      if (this.stage !== 'solving') return;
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

    if (this.stage === 'solving') {
      this.unheard = false;
      this.moves.push(event);
    } else if (this.stage === 'scrambled') {
      this.moves = [event];
      this.began = before;
      this.lostReady = false;
      this.moveTo('solving');
      this.handlers.onStart(event.localTimestamp ?? event.timestamp);
    } else {
      this.locate([event.face, amount]);
    }
    this.finishIfSolved();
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
    const lost = isUnbroken && (made !== undefined || this.stage === 'solving') ? turnsBetween(this.reported, claim) : null;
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
    this.changed();
    if (lostReady && this.stage !== 'scrambled') this.handlers.onStartedUnseen();
  }

  /** The cube turned out to be somewhere else than thought. */
  private changed() {
    this.handlers.onCube({ type: 'sync' });
    if (this.stage === 'solving') this.finishIfSolved();
    else this.locate();
  }

  /** Works out where the cube is on the way from solved to scrambled. */
  private locate(latest?: [number, number]) {
    if (!this.paths) {
      this.step = START;
      this.astray = null;
      this.moveTo('free');
      return;
    }
    const step = this.findStep(this.paths);
    if (step) {
      this.step = step;
      this.astray = [];
      const wasScrambled = this.stage === 'scrambled';
      const isScrambled = step.done === this.scrambleLength;
      this.moveTo(isScrambled ? 'scrambled' : 'scrambling');
      if (isScrambled && !wasScrambled) this.handlers.onScrambled();
      return;
    }
    this.astray = latest && this.astray ? addTurn(this.astray, ...latest) : null;
    if (!this.astray) this.step = START;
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
    if (this.stage === 'solving' && this.facelets === SOLVED_FACELET) this.finish();
  }

  private finish() {
    const { interrupted, unheard, moves, began } = this;
    const times = turnTimes(interrupted ? moves.map((move) => ({ ...move, cubeTimestamp: null })) : moves);
    const turns = moves.map((move, i) => ({ face: move.face, amount: move.direction === 0 ? 1 as const : -1 as const, at: times[i] }));
    const end = turns.reduce((cube, { face, amount }) => turn(cube, face, amount === 1 ? 1 : 3), began);
    const isWhole = end.toFaceCube() === SOLVED_FACELET;
    this.reset();
    if (unheard) this.handlers.onSolvedUnseen();
    else this.handlers.onSolved(times.at(-1) ?? 0, isWhole ? writeTurns(turns) : undefined);
  }

  private moveTo(stage: CubeStage) {
    this.stage = stage;
    this.handlers.onStatus(this.status);
  }
}
