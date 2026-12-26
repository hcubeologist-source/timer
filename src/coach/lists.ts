import data from './algs.json';
import type { SetId } from './sets';

/** The lists as they are stored. scripts/import-algs.mjs makes the file. */
export type ListId = keyof typeof data;

export interface Case {
  name: string;
  group: string;
  /** The one to learn first, then others worth knowing. */
  algs: string[];
}

const lists = data as Record<ListId, string[][]>;
export const LIST_IDS = Object.keys(data) as ListId[];
export const casesOf = (list: ListId): Case[] => lists[list].map(([name, group, ...algs]) => ({ name, group, algs }));

/** The lists a set is made of. */
export const listsOf = (set: SetId): ListId[] =>
  set === 'ortega' ? ['ortega-oll', 'pbl'] : set === 'tcll' ? ['tcll-plus', 'tcll-minus'] : set === 'xcross' ? [] : [set];

export const caseId = (list: ListId, name: string) => `${list}:${name}`;
