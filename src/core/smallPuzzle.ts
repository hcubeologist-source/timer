import { randomBelow } from './random';

/** One turn, as where each piece comes from and what is added to its twist when it arrives. */
export interface Turn {
  name: string;
  from: readonly number[];
  twist: readonly number[];
}

type State = readonly number[];

/** Something about a puzzle that can be followed by itself, with what each turn does to it. */
export interface Aspect {
  solved: State;
  turns: ((state: State) => number[])[];
}

export const whichPiece = (turns: readonly Turn[]): Aspect => ({
  solved: turns[0].from.map((_, i) => i),
  turns: turns.map(({ from }) => (state) => from.map((place) => state[place])),
});

export const whichTwist = (turns: readonly Turn[], twists: number): Aspect => ({
  solved: turns[0].from.map(() => 0),
  turns: turns.map(({ from, twist }) => (state) => from.map((place, i) => (state[place] + twist[i]) % twists)),
});

/**
 * Two aspects as one. Needed when some pairs of their states cannot happen, and faster to solve because it
 * knows more about how far from home a state is.
 */
export const together = (a: Aspect, b: Aspect): Aspect => ({
  solved: [...a.solved, ...b.solved],
  turns: a.turns.map((turn, i) => (state) => [
    ...turn(state.slice(0, a.solved.length)),
    ...b.turns[i](state.slice(a.solved.length)),
  ]),
});

/** An aspect with every state it can be in listed once. */
interface Part {
  /** `next[state][move]`. A move is a turn done `move % powers + 1` times. */
  next: number[][];
  /** The fewest moves that bring this part home, whatever the rest of the puzzle does. */
  distance: number[];
}

/** Lists every state by turning outwards from the solved one. */
function explore({ solved, turns }: Aspect, powers: number): Part {
  const states = [solved];
  const index = new Map([[solved.join(), 0]]);
  const part: Part = { next: [], distance: [0] };
  for (let i = 0; i < states.length; i++) {
    const next: number[] = [];
    for (const turn of turns) {
      let state = states[i];
      for (let power = 0; power < powers; power++) {
        state = turn(state);
        const key = state.join();
        if (!index.has(key)) {
          index.set(key, states.length);
          states.push(state);
          part.distance.push(part.distance[i] + 1);
        }
        next.push(index.get(key)!);
      }
    }
    part.next.push(next);
  }
  return part;
}

/**
 * Random states for puzzles small enough to solve in a few milliseconds.
 *
 * Every state is equally likely, and its scramble has exactly the length official ones have. That is
 * how the WCA's scramble program does it too.
 */
export class SmallPuzzle {
  private readonly parts: Part[];
  private readonly moveCount: number;

  /**
   * `powers` is how many different turns a layer has: 3 on a cube, 2 where a turn is a third. The
   * aspects must be independent: every mix of their states has to be a state of the puzzle.
   */
  constructor(
    private readonly names: readonly string[],
    private readonly powers: 2 | 3,
    aspects: Aspect[],
  ) {
    this.moveCount = names.length * powers;
    this.parts = aspects.map((aspect) => explore(aspect, powers));
  }

  /** How many states the puzzle has. */
  get size() {
    return this.parts.reduce((product, part) => product * part.distance.length, 1);
  }

  randomState = (): number[] => this.parts.map((part) => randomBelow(part.distance.length));

  /** Whether some solution has at most this many moves. */
  isWithin(state: readonly number[], moves: number): boolean {
    for (let length = 0; length <= moves; length++) if (this.search(state, length, -1)) return true;
    return false;
  }

  /** A sequence of exactly `length` moves from solved to `state`. */
  scramble(state: readonly number[], length: number): string[] {
    const solution = this.search(state, length, -1);
    if (!solution) throw new Error(`No scramble of ${length} moves`);
    return solution.reverse().map((move) => {
      const undo = this.powers - 1 - (move % this.powers);
      return this.names[Math.floor(move / this.powers)] + (undo === 0 ? '' : undo === this.powers - 1 ? "'" : '2');
    });
  }

  private search(state: readonly number[], left: number, lastTurn: number): number[] | null {
    if (left === 0) return state.every((s) => s === 0) ? [] : null;
    if (this.parts.some((part, i) => part.distance[state[i]] > left)) return null;
    const start = randomBelow(this.moveCount); // so equal states do not always get the same scramble
    for (let i = 0; i < this.moveCount; i++) {
      const move = (start + i) % this.moveCount;
      const turn = Math.floor(move / this.powers);
      if (turn === lastTurn) continue;
      const rest = this.search(state.map((s, p) => this.parts[p].next[s][move]), left - 1, turn);
      if (rest) return [move, ...rest];
    }
    return null;
  }
}
