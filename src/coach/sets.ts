import type { EventId } from '../core/events';

/** The lists of algorithms the coach can use, by the names they have in algs.json. */
export const SETS = {
  '2-look-oll': '2-look OLL',
  'full-oll': 'Full OLL',
  '2-look-pll': '2-look PLL',
  'full-pll': 'Full PLL',
  coll: 'COLL',
  wv: 'Winter Variation',
  sv: 'Summer Variation',
  vls: 'VLS',
  zbls: 'ZBLS',
  zbll: 'ZBLL',
  xcross: 'X-cross',
  ortega: 'Ortega',
  cll: 'CLL',
  'eg-1': 'EG-1',
  'eg-2': 'EG-2',
  'leg-1': 'LEG-1',
  tcll: 'TCLL',
} as const;
export type SetId = keyof typeof SETS;

export interface Level {
  id: string;
  name: string;
  /** In a few words, what somebody at this level does. */
  about: string;
  sets: readonly SetId[];
}

export type CoachEvent = '333' | '222';
export const isCoachEvent = (event: EventId): event is CoachEvent => event === '333' || event === '222';

const TWO_LOOK: SetId[] = ['2-look-oll', '2-look-pll'];
const FULL: SetId[] = [...TWO_LOOK, 'full-oll', 'full-pll'];
const ADVANCED: SetId[] = [...FULL, 'coll', 'wv', 'sv', 'xcross'];

export const LEVELS: Record<CoachEvent, readonly Level[]> = {
  '333': [
    { id: 'beginner', name: 'Beginner', about: '2-look OLL and PLL', sets: TWO_LOOK },
    { id: 'middle', name: 'Intermediate', about: '2-look OLL, full PLL', sets: [...TWO_LOOK, 'full-pll'] },
    { id: 'full', name: 'Full CFOP', about: 'Full OLL and PLL', sets: FULL },
    { id: 'advanced', name: 'Advanced', about: 'Adds x-cross, COLL, Winter and Summer Variation', sets: ADVANCED },
    { id: 'expert', name: 'Expert', about: 'Adds ZBLL, ZBLS and VLS', sets: [...ADVANCED, 'zbll', 'zbls', 'vls'] },
  ],
  '222': [
    { id: 'ortega', name: 'Ortega', about: 'A face, then OLL and PBL', sets: ['ortega'] },
    { id: 'cll', name: 'CLL', about: 'A layer, then the rest in one go', sets: ['ortega', 'cll'] },
    { id: 'eg', name: 'EG', about: 'Any face, then the rest in one go', sets: ['ortega', 'cll', 'eg-1', 'eg-2'] },
    { id: 'all', name: 'Everything', about: 'Adds LEG-1 and TCLL', sets: ['ortega', 'cll', 'eg-1', 'eg-2', 'leg-1', 'tcll'] },
  ],
};

/** Sets that can be switched off. The others are what everything else falls back on. */
export const OPTIONAL: Record<CoachEvent, readonly SetId[]> = {
  '333': ['full-oll', 'full-pll', 'xcross', 'coll', 'wv', 'sv', 'zbls', 'zbll', 'vls'],
  '222': ['cll', 'eg-1', 'eg-2', 'leg-1', 'tcll'],
};
export const basics = (event: CoachEvent): readonly SetId[] => LEVELS[event][0].sets;

const holds = (sets: readonly SetId[], all: readonly SetId[]) => all.every((set) => sets.includes(set));

/** The level these sets make up, or null for a choice of one's own. */
export const levelOf = (event: CoachEvent, sets: readonly SetId[]): Level | null =>
  LEVELS[event].find((level) => holds(sets, level.sets) && holds(level.sets, sets)) ?? null;

/** What comes after the sets somebody knows. Empty at the top. */
export function nextSets(event: CoachEvent, sets: readonly SetId[]): SetId[] {
  const level = LEVELS[event].find((other) => !holds(sets, other.sets));
  return level ? level.sets.filter((set) => !sets.includes(set)) : [];
}
