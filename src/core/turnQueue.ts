import { applyTurn, takes, type LayerTurn, type Stickers } from './cube3';
import { still, type Pose } from './replay';

const QUARTER = Math.PI / 2;
/** Slows down over this long towards the end of a turn. */
const SETTLE_MS = 42;
/** And never turns slower than a quarter in this time. */
const SLOWEST_MS = 105;
/** How quickly a layer gets up to speed. */
const START_MS = 14;
/** How much faster it goes for each further turn that is waiting. */
const HURRY = 1.4;
/** With more turns than this waiting, for instance after the page was in the background, the oldest are skipped. */
const MOST_WAITING = 6;

interface Sweep {
  axis: 0 | 1 | 2;
  turns: LayerTurn[];
  /** Radians for the layers at -1, 0 and 1. */
  goal: [number, number, number];
}

/**
 * Turns the cube on screen after the real one. A cube reports a turn when it is done, and at speed the next
 * report comes before the last turn could be shown. So turns wait their turn, everything goes faster while
 * some are waiting, and turns of the same or the opposite side run on into each other without stopping.
 */
export class TurnQueue {
  private sweeps: Sweep[] = [];
  private angles: Pose['angles'] = [0, 0, 0];
  private speeds: Pose['angles'] = [0, 0, 0];

  constructor(private stickers: Stickers) {}

  /** Shows a position at once. */
  set(stickers: Stickers) {
    this.stickers = stickers;
    this.sweeps = [];
    this.stop();
  }

  add(turn: LayerTurn) {
    let sweep = this.sweeps.at(-1);
    if (sweep?.axis !== turn.axis) this.sweeps.push((sweep = { axis: turn.axis, turns: [], goal: [0, 0, 0] }));
    sweep!.turns.push(turn);
    sweep!.goal = sweep!.goal.map((goal, i) => (takes(turn.layer, i - 1) ? goal + turn.way * QUARTER : goal)) as Sweep['goal'];
    while (this.sweeps.length > MOST_WAITING) this.finish();
  }

  get isStill() {
    return this.sweeps.length === 0;
  }

  /** How many movements are under way or still to come. */
  get waiting() {
    return this.sweeps.length;
  }

  /** The position once every waiting turn is done. */
  get end(): Stickers {
    return this.sweeps.flatMap(({ turns }) => turns).reduce(applyTurn, this.stickers);
  }

  /** Lets time pass and says what to draw. */
  advance(ms: number): Pose {
    // In small steps, so a slow screen shows the same movement as a fast one.
    for (let left = Math.min(ms, 400); left > 0 && this.sweeps.length > 0; left -= 4) this.move(Math.min(4, left));
    const [sweep] = this.sweeps;
    return sweep ? { stickers: this.stickers, axis: sweep.axis, angles: [...this.angles] } : still(this.stickers);
  }

  private move(ms: number) {
    const [{ goal, turns }] = this.sweeps;
    // Two equal turns in one sweep are one half turn to the eye, but still two turns to get through.
    const hurry = 1 + HURRY * (this.sweeps.length - 1 + Math.max(0, turns.length - 2) / 2);
    let isDone = true;
    goal.forEach((end, i) => {
      const left = end - this.angles[i];
      if (left === 0) return;
      const wanted = Math.sign(left) * hurry * Math.max(Math.abs(left) / SETTLE_MS, QUARTER / SLOWEST_MS);
      this.speeds[i] += (wanted - this.speeds[i]) * Math.min(1, (ms / START_MS) * hurry);
      const step = this.speeds[i] * ms;
      if (Math.abs(step) >= Math.abs(left) && Math.sign(step) === Math.sign(left)) {
        this.angles[i] = end;
        this.speeds[i] = 0;
      } else {
        this.angles[i] += step;
        isDone = false;
      }
    });
    if (isDone) this.finish();
  }

  private finish() {
    this.stickers = this.sweeps.shift()!.turns.reduce(applyTurn, this.stickers);
    this.stop();
  }

  private stop() {
    this.angles = [0, 0, 0];
    this.speeds = [0, 0, 0];
  }
}
