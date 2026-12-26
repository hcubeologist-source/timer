import { applyTurn, takes, type LayerTurn, type Stickers } from './cube3';
import { still, type Pose } from './replay';

/** What the layers of a puzzle can do. */
export interface Mechanism<T> {
  /** How many layers lie along an axis. */
  layers: number;
  /** Radians of one turn. */
  angle: number;
  /** The same where it depends on the turn. */
  angleOf?(turn: T): number;
  /** Whether a layer, counted from the far end, moves along with a turn. */
  takes(turn: T, layer: number): boolean;
  apply(stickers: Stickers, turn: T): Stickers;
}
/** A turn about an axis, one way or the other. */
export interface AnyTurn {
  axis: number;
  way: 1 | -1;
}

export const CUBE: Mechanism<LayerTurn> = { layers: 3, angle: Math.PI / 2, takes: ({ layer }, place) => takes(layer, place - 1), apply: applyTurn };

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

interface Sweep<T> {
  axis: number;
  turns: T[];
  /** Radians for each layer. */
  goal: number[];
}

/**
 * Turns the cube on screen after the real one. A cube reports a turn when it is done, and at speed the next
 * report comes before the last turn could be shown. So turns wait their turn, everything goes faster while
 * some are waiting, and turns of the same or the opposite side run on into each other without stopping.
 */
export class TurnQueue<T extends AnyTurn> {
  private sweeps: Sweep<T>[] = [];
  private angles: number[] = [];
  private speeds: number[] = [];

  constructor(private stickers: Stickers, private readonly how: Mechanism<T>) {
    this.stop();
  }

  /** Shows a position at once. */
  set(stickers: Stickers) {
    this.stickers = stickers;
    this.sweeps = [];
    this.stop();
  }

  add(turn: T) {
    const far = turn.way * (this.how.angleOf?.(turn) ?? this.how.angle);
    let sweep = this.sweeps.at(-1);
    if (sweep?.axis !== turn.axis) this.sweeps.push((sweep = { axis: turn.axis, turns: [], goal: this.still() }));
    sweep!.turns.push(turn);
    sweep!.goal = sweep!.goal.map((goal, i) => (this.how.takes(turn, i) ? goal + far : goal));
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
    return this.sweeps.flatMap(({ turns }) => turns).reduce(this.how.apply, this.stickers);
  }

  /** Lets time pass and says what to draw. */
  advance(ms: number): Pose {
    // In small steps, so a slow screen shows the same movement as a fast one.
    for (let left = Math.min(ms, 400); left > 0 && this.sweeps.length > 0; left -= 4) this.move(Math.min(4, left));
    const [sweep] = this.sweeps;
    return sweep ? { stickers: this.stickers, axis: sweep.axis, angles: [...this.angles] } : still(this.stickers, this.how.layers);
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
    this.stickers = this.sweeps.shift()!.turns.reduce(this.how.apply, this.stickers);
    this.stop();
  }

  private stop() {
    this.angles = this.still();
    this.speeds = this.still();
  }

  private still = (): number[] => Array(this.how.layers).fill(0);
}
