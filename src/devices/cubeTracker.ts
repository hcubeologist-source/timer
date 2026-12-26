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
  scramblePaths,
  SOLVED_FACELET,
  turn,
  turnName,
} from './cubeState';

/**
 * free: connected, but the current event has no scramble the cube can follow
 * unsolved: the cube is neither solved nor part-way through the scramble
 */
export type CubeStage = 'free' | 'unsolved' | 'scrambling' | 'scrambled' | 'solving';

export interface CubeStatus {
  stage: CubeStage;
  solved: boolean;
  /** Scramble moves already made. */
  done: number;
  /** Turns that would undo a mistake in the scramble. */
  undo: string[];
}

export type CubeChange = { type: 'turn'; move: string } | { type: 'sync' };

interface Handlers {
  onScrambled: () => void;
  onStart: (time: number) => void;
  onSolved: (ms: number) => void;
  /** The cube was solved while its connection was down, so nobody knows when. */
  onSolvedUnseen: () => void;
  /** The scrambled cube was turned while its connection was down, so nobody knows when. */
  onStartedUnseen: () => void;
  onStatus: (status: CubeStatus) => void;
  /** For the on-screen cube: one turn to animate, or a new position to show. */
  onCube: (change: CubeChange) => void;
}

type Move = Pick<
  SmartCubeMoveEvent,
  'face' | 'direction' | 'move' | 'localTimestamp' | 'cubeTimestamp'
>;

/**
 * Time from the first turn to the last.
 *
 * Bluetooth delivers turns late and unevenly, so the cube's own clock is the better ruler, but it
 * drifts. Fitting it to the computer's clock (a method first used in csTimer) gets the best of
 * both. If the fit disagrees wildly with the computer, the computer wins.
 */
export function solveDuration(moves: readonly Move[]): number {
  const heard = moves.filter((m) => m.localTimestamp !== null);
  if (heard.length < 2) return 0;
  const measured = heard.at(-1)!.localTimestamp! - heard[0].localTimestamp!;
  if (moves.filter((m) => m.cubeTimestamp !== null && m.localTimestamp !== null).length < 2) return measured;
  const fitted = cubeTimestampLinearFit(moves.map((m) => ({ ...m }))).at(-1)!.cubeTimestamp!;
  const trusted = Number.isFinite(fitted) && Math.abs(fitted - measured) <= 250 + measured * 0.05;
  return trusted ? fitted : measured;
}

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
  private paths: Map<string, number>[] | null = null;
  /** The hold the user scrambles in. Kept between solves. */
  private hold = 0;
  private scrambleLength = 0;
  private done = 0;
  /** Turns made since the cube left the scramble. Null when it was never on it. */
  private astray: [number, number][] | null = null;
  private moves: Move[] = [];
  private serial: number | undefined;
  /** The connection was lost during this solve. */
  private interrupted = false;
  /** And no turn has been heard since. */
  private unheard = false;
  /** The connection was lost with the cube scrambled and the solve about to start. */
  private lostReady = false;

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
      done: this.done,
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
   * timed to the last turn. Returns the claim, to be remembered for this cube.
   */
  markSolved(): string {
    this.correction = invert(this.reported);
    this.handlers.onCube({ type: 'sync' });
    if (this.stage === 'solving') this.finish();
    else this.locate();
    return this.reported.toFaceCube();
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
    else if (event.type === 'FACELETS') this.onReport(event.facelets, event.serial);
  }

  private onMove(event: SmartCubeMoveEvent & { timestamp: number }) {
    const amount = event.direction === 0 ? 1 : 3;
    // A turn recovered late may already be part of a position the cube reported since.
    const alreadyCounted =
      event.serial !== undefined && this.serial !== undefined && !isNewer(event.serial, this.serial);
    if (!alreadyCounted) {
      this.reported = turn(this.reported, event.face, amount);
      this.serial = event.serial;
      this.handlers.onCube({ type: 'turn', move: event.move });
    }

    if (this.stage === 'solving') {
      this.unheard = false;
      this.moves.push(event);
    } else if (this.stage === 'scrambled') {
      this.moves = [event];
      this.lostReady = false;
      this.moveTo('solving');
      this.handlers.onStart(event.localTimestamp ?? event.timestamp);
    } else if (!alreadyCounted) {
      this.locate([event.face, amount]);
    }
    this.finishIfSolved();
  }

  private onReport(facelets: string, serial: number | undefined) {
    const claim = fromFacelets(facelets);
    if (!claim) return;
    if (serial !== undefined) {
      if (this.serial !== undefined && isNewer(this.serial, serial)) return; // out of date
      this.serial = serial;
    }
    const { lostReady } = this;
    this.lostReady = false;
    // Claiming to be exactly solved cannot happen by chance, so the cube has been reset.
    const wasReset = this.correction !== null && facelets === SOLVED_FACELET;
    if (wasReset) this.correction = null;
    if (!wasReset && facelets === this.reported.toFaceCube()) return;
    this.reported = claim;
    this.handlers.onCube({ type: 'sync' });
    if (this.stage === 'solving') this.finishIfSolved();
    else this.locate();
    if (lostReady && this.stage !== 'scrambled') this.handlers.onStartedUnseen();
  }

  /** Works out where the cube is on the way from solved to scrambled. */
  private locate(latest?: [number, number]) {
    if (!this.paths) {
      this.done = 0;
      this.astray = null;
      this.moveTo('free');
      return;
    }
    const done = this.movesDone(this.paths);
    if (done !== undefined) {
      this.done = done;
      this.astray = [];
      const wasScrambled = this.stage === 'scrambled';
      const isScrambled = done === this.scrambleLength;
      this.moveTo(isScrambled ? 'scrambled' : 'scrambling');
      if (isScrambled && !wasScrambled) this.handlers.onScrambled();
      return;
    }
    this.astray = latest && this.astray ? addTurn(this.astray, ...latest) : null;
    if (!this.astray) this.done = 0;
    this.moveTo(this.astray ? 'scrambling' : 'unsolved');
  }

  /**
   * After one or two turns, a mistake in the usual hold looks the same as a correct start in another
   * one. So the hold only changes once three moves in a row fit a different one.
   */
  private movesDone(paths: Map<string, number>[]): number | undefined {
    const { facelets } = this;
    const done = paths[this.hold].get(facelets);
    if (done !== undefined) return done;
    const sure = Math.min(3, this.scrambleLength);
    const hold = paths.findIndex((path) => (path.get(facelets) ?? 0) >= sure);
    if (hold < 0) return undefined;
    this.hold = hold;
    return paths[hold].get(facelets);
  }

  private finishIfSolved() {
    if (this.stage === 'solving' && this.facelets === SOLVED_FACELET) this.finish();
  }

  private finish() {
    const { interrupted, unheard } = this;
    const ms = solveDuration(interrupted ? this.moves.map((move) => ({ ...move, cubeTimestamp: null })) : this.moves);
    this.reset();
    if (unheard) this.handlers.onSolvedUnseen();
    else this.handlers.onSolved(ms);
  }

  private moveTo(stage: CubeStage) {
    this.stage = stage;
    this.handlers.onStatus(this.status);
  }
}
