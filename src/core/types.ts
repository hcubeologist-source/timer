import type { EventId } from './events';

export type { EventId };

export type Source =
  | 'keyboard'
  | 'touch'
  | 'four-key'
  | 'smart-cube'
  | 'gan-timer'
  | 'qiyi-timer';

/** Extra milliseconds, or a did-not-finish. */
export type Penalty = 0 | 2000 | 'dnf';

/** Which window the user was in when the solve finished. */
export type Where = 'main' | 'pop-out' | 'another app' | 'another app, tab hidden';

export interface Session {
  id: string;
  name: string;
  event: EventId;
  createdAt: number;
}

export interface Solve {
  id: string;
  session: string;
  event: EventId;
  /** Raw time in milliseconds, before any penalty and before truncation. */
  ms: number;
  penalty: Penalty;
  /** For Multi-Blind, one scramble per line. */
  scramble: string;
  /** When the solve finished, in milliseconds since 1970. */
  at: number;
  source: Source | 'typed' | 'csTimer';
  /** Missing for typed and imported solves. */
  where?: Where | null;
  comment?: string;
  /** Fewest Moves only. */
  moves?: number;
  /** How long inspection took, in milliseconds. */
  inspection?: number;
  /** Every turn, as "R@0 U'@134", when a smart cube was used and none of them was missed. */
  turns?: string;
  /**
   * From lifting the hands to the first turn, in milliseconds, when a timer timed the solve and a smart cube
   * recorded it. What is left after the last turn was putting the cube down and stopping the timer.
   */
  pickup?: number;
  /** The colours of a recorded solve that ended unsolved, as face letters in the order URFDLB. */
  end?: string;
  /** Multi-Blind only. */
  multi?: { solved: number; attempted: number };
}
