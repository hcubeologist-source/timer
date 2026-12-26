import type { Stickers } from '../core/cube3';
import type { Act, CentreOrder, FirstSlice, Method, ReduceStep } from './reduce';
import type { Hand } from './hands';
import type { CoachEvent, SetId } from './sets';

export interface Question {
  event: CoachEvent;
  /** The colours as they are now: faces in the order URFDLB, 96 of them for a 4x4, or the stickers of a Pyraminx or a Skewb. */
  cube: Stickers;
  /** Colours to build on, as faces. */
  colours: readonly number[];
  sets: readonly SetId[];
  /** Cases somebody does not know, as "set:name". */
  unknown: readonly string[];
  /** The way the cube is held, as a place in HOLDS, when a solve is under way. Otherwise the best one is chosen. */
  hold?: number;
  /** One-handed: which hand it is. The left one, unless told otherwise. */
  hand?: Hand;
  /** 4x4: Yau, unless told otherwise. */
  method?: Method;
  /** 4x4: pairs the last eight edges as three, two and three, unless told otherwise. */
  inRounds?: boolean;
  /** 4x4: which way the upper half goes first for that. Either, unless told otherwise. */
  firstSlice?: FirstSlice;
  /** 4x4: which colour comes after which in the last four centres. */
  centreOrder?: CentreOrder;
}

/** What can be said about a step, for a person to learn from. */
export interface Facts {
  /** Cross: the fewest turns it could have been done in. */
  shortest?: number;
  /** The colours of the edges a start on a Pyraminx puts in. */
  edges?: number[][];
  /** Cross: how many pairs came along with it. */
  extra?: number;
  /** Where the corner and the edge of the pair are, as they lie in the hands. */
  corner?: Spot;
  edge?: Spot;
  /** The slot the pair goes to, seen in the hands. */
  slot?: string;
  /** A piece was stuck in a slot and is taken out first. */
  stuck?: boolean;
  /** The piece that is home already, when only the other one goes in, and the open slot that makes room for it. */
  keyhole?: { home: 'corner' | 'edge'; through: string };
  /** 4x4: how many came before it of the same kind. */
  before?: number;
  /** 4x4: the last of its kind. */
  isLast?: boolean;
  /** 4x4: the upper half is still turned after it. */
  isTurned?: boolean;
  /** 4x4: how a round of pairing goes, and its parts. */
  round?: ReduceStep['round'];
  acts?: Act[];
  method?: Method;
  /** Skewb: the algorithm by its hammers, S and H. */
  hammers?: string;
  /** One look does what usually takes two. */
  skips?: 'oll' | 'edges';
}
/** A place on the cube in the hands, such as "top, back right". */
export interface Spot {
  where: string;
  hidden: boolean;
}

export interface PlanStep {
  /** `hold` is turning the whole puzzle before the first turn. */
  id: 'hold' | 'cross' | 'pair' | 'oll' | 'pll' | 'll' | 'face' | 'layer' | 'tips' | 'v' | 'edge' | 'centre' | 'cross-edge' | 'edges' | 'last-edges' | 'parity';
  /** Its place among the parts of a solve, for the colour. -1 for none of them. */
  part: number;
  name: string;
  /** The case and the list it is from, as "set:name". */
  caseId?: string;
  caseName?: string;
  set?: SetId;
  /** The moves as they are done, turns of the whole cube included. */
  moves: string[];
  /** Colours of the pair, as faces. */
  colours?: number[];
  /** 4x4: the centres or edges that are done in it, each by its colours. */
  pieces?: number[][];
  /** What it takes in beats, looking included. See judge.ts. */
  cost?: number;
  facts: Facts;
}

export type Style = 'easy' | 'short' | 'next';

export interface Plan {
  style: Style;
  /** How to take the puzzle before the first move, as a place in HOLDS or PYRAMINX_HOLDS. */
  hold: number;
  /** The colour underneath. */
  bottom: number;
  steps: PlanStep[];
  turns: number;
  rotations: number;
  /** Beats of turning, see fingers.ts. */
  beats: number;
  /** What it was ranked by, looking included. */
  price: number;
  /** For the next level: the sets it uses that are new. */
  fresh: SetId[];
}

export interface Answer {
  /** Easiest first. Empty for a solved cube. */
  plans: Plan[];
}
