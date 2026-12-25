export type Source =
  | 'keyboard'
  | 'touch'
  | 'four-key'
  | 'smart-cube'
  | 'gan-timer'
  | 'qiyi-timer';

/** Events on this first page. The rest of the WCA list arrives with stage 2. */
export type EventId = '333' | 'fto';

/** Extra milliseconds, or a did-not-finish. */
export type Penalty = 0 | 2000 | 'dnf';

/** Which window the user was in when the solve finished. This is the evidence stage 1 is after. */
export type Where = 'main' | 'pop-out' | 'another app' | 'another app, tab hidden';

export interface Solve {
  id: string;
  event: EventId;
  /** Raw time in milliseconds, before any penalty and before truncation. */
  ms: number;
  penalty: Penalty;
  scramble: string;
  /** When the solve finished, in milliseconds since 1970. */
  at: number;
  source: Source | 'csTimer';
  /** Null for imported solves. */
  where: Where | null;
  comment?: string;
}
