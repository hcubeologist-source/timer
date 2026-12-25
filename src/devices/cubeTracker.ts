import {
  cubeTimestampLinearFit,
  type SmartCubeEvent,
  type SmartCubeMoveEvent,
} from 'smartcube-web-bluetooth';
import { CubieCube, SOLVED_FACELET } from '../../vendor/smartcube-web-bluetooth/src/smartcube/cubie-cube';

export type CubeStage = 'waiting for scramble' | 'scrambled' | 'solving';

interface Handlers {
  onStart: (time: number) => void;
  onSolved: (ms: number) => void;
  onChange: () => void;
}

type Move = Pick<
  SmartCubeMoveEvent,
  'face' | 'direction' | 'move' | 'localTimestamp' | 'cubeTimestamp'
>;

function turn(cube: CubieCube, face: number, quarterTurns: number): CubieCube {
  const next = new CubieCube();
  CubieCube.CubeMult(cube, CubieCube.moveCube[face * 3 + quarterTurns - 1], next);
  return next;
}

/** The sticker layout after a scramble such as "R U2 F'", starting from solved. */
export function faceletsAfter(alg: string): string {
  let cube = new CubieCube();
  for (const token of alg.trim().split(/\s+/).filter(Boolean)) {
    const match = /^([URFDLB])(2'?|')?$/.exec(token);
    if (!match) throw new Error(`Cannot follow the move "${token}" on a smart cube`);
    const quarterTurns = !match[2] ? 1 : match[2] === "'" ? 3 : 2;
    cube = turn(cube, 'URFDLB'.indexOf(match[1]), quarterTurns);
  }
  return cube.toFaceCube();
}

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

/** Follows a smart cube from scrambled to solved. */
export class CubeTracker {
  stage: CubeStage = 'waiting for scramble';
  private cube = new CubieCube();
  private target: string | null = null;
  private moves: Move[] = [];
  private lastSerial: number | undefined;

  constructor(private readonly handlers: Handlers) {}

  get facelets() {
    return this.cube.toFaceCube();
  }

  get isSolved() {
    return this.facelets === SOLVED_FACELET;
  }

  /** Null when the current puzzle is not one a smart cube can follow. */
  setScramble(alg: string | null) {
    this.target = alg === null ? null : faceletsAfter(alg);
    if (this.stage !== 'solving') this.checkScramble();
  }

  /** For a cube scrambled some other way: the next turn starts the clock. */
  arm() {
    if (this.stage === 'solving' || this.isSolved) return;
    this.setStage('scrambled');
  }

  /** The user says the cube in their hands is solved, whatever we thought. */
  markSolved() {
    this.cube = new CubieCube();
    this.moves = [];
    this.setStage('waiting for scramble');
  }

  /** Gives up on the current solve. */
  reset() {
    this.moves = [];
    this.setStage('waiting for scramble');
  }

  handle(event: SmartCubeEvent) {
    if (event.type === 'MOVE') this.onMove(event);
    else if (event.type === 'FACELETS') this.onFacelets(event.facelets, event.serial);
  }

  private onMove(event: SmartCubeMoveEvent & { timestamp: number }) {
    this.lastSerial = event.serial;
    this.cube = turn(this.cube, event.face, event.direction === 0 ? 1 : 3);
    if (this.stage === 'scrambled') {
      this.moves = [event];
      this.setStage('solving');
      this.handlers.onStart(event.localTimestamp ?? event.timestamp);
    } else if (this.stage === 'solving') {
      this.moves.push(event);
    } else {
      this.checkScramble();
    }
    this.checkSolved();
  }

  private onFacelets(facelets: string, serial: number | undefined) {
    // A report numbered differently from our latest turn is out of date, so our own count is better.
    if (serial !== undefined && this.lastSerial !== undefined && serial !== this.lastSerial) return;
    if (facelets.length !== 54 || facelets === this.facelets) return;
    const reported = new CubieCube().fromFacelet(facelets);
    if (reported === -1) return;
    this.cube = reported;
    if (this.stage === 'waiting for scramble') this.checkScramble();
    this.checkSolved();
    this.handlers.onChange();
  }

  private checkScramble() {
    const matches = this.target !== null && this.facelets === this.target;
    this.setStage(matches ? 'scrambled' : 'waiting for scramble');
  }

  private checkSolved() {
    if (this.stage !== 'solving' || !this.isSolved) return;
    const ms = solveDuration(this.moves);
    this.moves = [];
    this.setStage('waiting for scramble');
    this.handlers.onSolved(ms);
  }

  private setStage(stage: CubeStage) {
    this.stage = stage;
    this.handlers.onChange();
  }
}
