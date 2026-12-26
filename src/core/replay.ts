import { applyTurn, takes, type Stickers } from './cube3';
import { isRotation, type Move } from './recording';

/** The cube at one moment: its stickers, and how far each layer along one axis has turned from there. */
export interface Pose {
  stickers: Stickers;
  axis: number;
  /** Radians for each layer along it, from the far end to the near one. */
  angles: number[];
}

export const still = (stickers: Stickers, layers = 3): Pose => ({ stickers, axis: 0, angles: Array(layers).fill(0) });

/** How long a quarter turn is shown to take. The cube reports only when one is done. */
const TURN_MS = 130;
const ROTATION_MS = 260;
const ease = (p: number) => (p < 0.5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2);

/** Works out the cube at any moment of a solve, so a replay can be played, slowed down or dragged about. */
export class Timeline {
  private readonly cubes: Stickers[];
  private readonly begins: number[] = [];

  constructor(start: Stickers, readonly moves: readonly Move[]) {
    this.cubes = [start];
    moves.forEach((move, i) => {
      this.cubes.push(applyTurn(this.cubes[i], move));
      const before = moves[i - 1];
      // Two layers side by side can turn at once. Anything else waits for the turn before it.
      const together = before?.axis === move.axis && Math.abs((before.layer ?? move.layer ?? 0) - (move.layer ?? 0)) >= 1;
      const earliest = !before ? -Infinity : together ? this.begins[i - 1] : before.at;
      this.begins.push(Math.max(move.at - (isRotation(move) ? ROTATION_MS : TURN_MS), earliest));
    });
  }

  /** How many moves are finished at this time. */
  movesDone(time: number): number {
    let low = 0;
    let high = this.moves.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.moves[middle].at <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  at(time: number): Pose {
    const done = this.movesDone(time);
    const pose = still(this.cubes[done]);
    for (let i = done; i < this.moves.length && this.begins[i] < time; i++) {
      const { axis, layer, way, at } = this.moves[i];
      if (i > done && axis !== pose.axis) break;
      pose.axis = axis;
      const angle = way * (Math.PI / 2) * ease((time - this.begins[i]) / (at - this.begins[i]));
      pose.angles = pose.angles.map((old, place) => (takes(layer, place - 1) ? angle : old));
    }
    return pose;
  }
}
