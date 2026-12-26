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
  keyhole: 'Keyhole',
  ortega: 'Ortega',
  cll: 'CLL',
  'eg-1': 'EG-1',
  'eg-2': 'EG-2',
  'leg-1': 'LEG-1',
  tcll: 'TCLL',
  'pyraminx-last-layer': 'Last layer',
  'pyraminx-l3e': 'Intuitive L4E',
  'pyraminx-l4e': 'L4E',
  '4x4-oll-parity': 'OLL with parity',
  '4x4-pll-parity': 'PLL with parity',
  'skewb-intermediate': "Sarah's Intermediate",
  'skewb-advanced': "Sarah's Advanced",
  'skewb-ns': 'NS',
} as const;
export type SetId = keyof typeof SETS;

/** Sets that people learn one after the other. Nobody has to: any mix of them works. */
export interface Level {
  id: string;
  sets: readonly SetId[];
}

export const COACH_EVENTS = ['333', '222', '444', 'pyram', 'skewb', '333oh'] as const;
export type CoachEvent = (typeof COACH_EVENTS)[number];
export const isCoachEvent = (event: EventId): event is CoachEvent => (COACH_EVENTS as readonly EventId[]).includes(event);
/** Solved like a 3x3 because it is one, whichever hands do it. */
export const isCube3 = (event: EventId): event is '333' | '333oh' => event === '333' || event === '333oh';
/** Drawn and turned as a 3x3. A 2x2 is one with only corners. */
export const isLikeCube3 = (event: CoachEvent) => isCube3(event) || event === '222';

const TWO_LOOK: SetId[] = ['2-look-oll', '2-look-pll'];
const FULL: SetId[] = [...TWO_LOOK, 'full-oll', 'full-pll'];
const ADVANCED: SetId[] = [...FULL, 'coll', 'wv', 'sv', 'xcross', 'keyhole'];

const CFOP: readonly Level[] = [
  { id: 'two-look', sets: TWO_LOOK },
  { id: 'pll', sets: [...TWO_LOOK, 'full-pll'] },
  { id: 'full', sets: FULL },
  { id: 'advanced', sets: ADVANCED },
  { id: 'expert', sets: [...ADVANCED, 'zbll', 'zbls', 'vls'] },
];
export const LEVELS: Record<CoachEvent, readonly Level[]> = {
  '333': CFOP,
  '333oh': CFOP,
  '222': [
    { id: 'ortega', sets: ['ortega'] },
    { id: 'cll', sets: ['ortega', 'cll'] },
    { id: 'eg', sets: ['ortega', 'cll', 'eg-1', 'eg-2'] },
    { id: 'all', sets: ['ortega', 'cll', 'eg-1', 'eg-2', 'leg-1', 'tcll'] },
  ],
  '444': [
    { id: 'two-look', sets: TWO_LOOK },
    { id: 'pll', sets: [...TWO_LOOK, 'full-pll'] },
    { id: 'full', sets: FULL },
    { id: 'parity', sets: [...FULL, '4x4-oll-parity', '4x4-pll-parity'] },
  ],
  pyram: [
    { id: 'layer', sets: ['pyraminx-last-layer'] },
    { id: 'intuitive', sets: ['pyraminx-last-layer', 'pyraminx-l3e'] },
    { id: 'l4e', sets: ['pyraminx-last-layer', 'pyraminx-l3e', 'pyraminx-l4e'] },
  ],
  skewb: [
    { id: 'intermediate', sets: ['skewb-intermediate'] },
    { id: 'advanced', sets: ['skewb-intermediate', 'skewb-advanced'] },
  ],
};

const CFOP_EXTRAS: readonly SetId[] = ['full-oll', 'full-pll', 'keyhole', 'xcross', 'coll', 'wv', 'sv', 'zbls', 'zbll', 'vls'];
/** Sets that can be switched off. The others are what everything else falls back on. */
export const OPTIONAL: Record<CoachEvent, readonly SetId[]> = {
  '333': CFOP_EXTRAS,
  '333oh': CFOP_EXTRAS,
  '222': ['cll', 'eg-1', 'eg-2', 'leg-1', 'tcll'],
  '444': ['full-oll', 'full-pll', '4x4-oll-parity', '4x4-pll-parity'],
  pyram: ['pyraminx-l3e', 'pyraminx-l4e'],
  skewb: ['skewb-advanced', 'skewb-ns'],
};
export const basics = (event: CoachEvent): readonly SetId[] => LEVELS[event][0].sets;

const holds = (sets: readonly SetId[], all: readonly SetId[]) => all.every((set) => sets.includes(set));

/** What comes after the sets somebody knows. Empty at the top. */
export function nextSets(event: CoachEvent, sets: readonly SetId[]): SetId[] {
  const level = LEVELS[event].find((other) => !holds(sets, other.sets));
  return level ? level.sets.filter((set) => !sets.includes(set)) : [];
}
