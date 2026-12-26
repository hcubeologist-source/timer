import data from './algs.json';
import type { SetId } from './sets';

/** What a list is for: the pieces that tell its cases apart. */
export type Looks = 'face' | 'layer' | 'corners' | 'slot';

/** The lists as they are stored. scripts/import-algs.mjs makes the file. */
export type ListId = keyof typeof data;

export interface Case {
  name: string;
  group: string;
  /** The one to learn first, then others worth knowing. */
  algs: string[];
}

const lists = data as Record<ListId, string[][]>;
export const is4x4 = (list: ListId): list is '4x4-oll-parity' | '4x4-pll-parity' => list.startsWith('4x4');
export const is5x5 = (list: ListId): list is '5x5-last-two-edges' | '5x5-edge-parity' => list.startsWith('5x5');
/** The lists for cubes of 2 and 3. */
export const LIST_IDS = (Object.keys(data) as ListId[]).filter((list) => !isPyraminx(list) && !is4x4(list) && !is5x5(list) && !isSkewb(list));
export type SkewbList = 'skewb-intermediate' | 'skewb-advanced' | 'skewb-ns';
export function isSkewb(list: ListId): list is SkewbList {
  return list.startsWith('skewb');
}
export type PyraminxList = 'pyraminx-last-layer' | 'pyraminx-l3e' | 'pyraminx-l4e';
export function isPyraminx(list: ListId): list is PyraminxList {
  return list.startsWith('pyraminx');
}
export const casesOf = (list: ListId): Case[] => lists[list].map(([name, group, ...algs]) => ({ name, group, algs }));

/** The lists a set is made of. */
export const listsOf = (set: SetId): ListId[] =>
  set === 'ortega' ? ['ortega-oll', 'pbl'] : set === 'tcll' ? ['tcll-plus', 'tcll-minus'] : set === 'xcross' || set === 'keyhole' ? [] : [set];

export const looksOf = (list: ListId): Looks =>
  ['2-look-oll', 'full-oll', 'ortega-oll'].includes(list) ? 'face' : ['wv', 'sv', 'vls', 'zbls', 'f2l'].includes(list) ? 'slot' : list === 'coll' ? 'corners' : 'layer';
/** Told apart by the corners alone, on a cube without anything else. */
export const isSmall = (list: ListId) => ['ortega-oll', 'pbl', 'cll', 'eg-1', 'eg-2', 'leg-1', 'tcll-plus', 'tcll-minus'].includes(list);

export const caseId = (list: ListId, name: string) => `${list}:${name}`;
