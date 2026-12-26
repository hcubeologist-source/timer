import { SIDE_COLOURS } from '../core/pyraminx';
import { recall, remember } from '../core/settings';
import { LiveState } from '../core/liveState';
import type { Hand } from './hands';
import type { CentreOrder, FirstSlice, Method } from './reduce';
import { basics, COACH_EVENTS, LEVELS, OPTIONAL, type CoachEvent, type SetId } from './sets';

export interface Choices {
  /** Colours to build on, as faces. At least one. */
  colours: number[];
  /** The same for a Pyraminx: the sides to begin on. */
  sides: number[];
  sets: Record<CoachEvent, SetId[]>;
  /** Cases left out of the sets, as "list:name". */
  unknown: string[];
  /** The one that solves one-handed. */
  hand: Hand;
  /** How to get to a 3x3 on a 4x4. */
  method: Method;
  /** 4x4: pair the last eight edges as three, two and three, and not in whatever order is easiest. */
  inRounds: boolean;
  /** 4x4: which way the upper half goes first for that. */
  firstSlice: FirstSlice;
  /** 4x4: which colour comes after which in the last four centres. */
  centreOrder: CentreOrder;
  /** How fast solutions play, 1 being normal. */
  speed: number;
  /** Solutions stay covered, step by step, until asked for. */
  covered: boolean;
  /** What to do with a smart cube: show each turn, help only after a pause, or nothing. */
  help: 'guide' | 'hint' | 'off';
  /** Say each step out loud. */
  spoken: boolean;
  /** What there was to choose from when this was kept. */
  version: number;
}

export const SPEEDS = [0.5, 1, 1.5, 2];

const setsAt = (event: CoachEvent, level: string) => [...LEVELS[event].find(({ id }) => id === level)!.sets];
const DEFAULTS: Choices = {
  colours: [0],
  // Few people begin on the same side every time.
  sides: [...SIDE_COLOURS],
  sets: { '333': setsAt('333', 'full'), '333oh': setsAt('333oh', 'full'), '222': setsAt('222', 'cll'), '444': setsAt('444', 'full'), pyram: setsAt('pyram', 'intuitive'), skewb: setsAt('skewb', 'intermediate') },
  unknown: [],
  hand: 'left',
  method: 'yau',
  inRounds: true,
  firstSlice: 'any',
  centreOrder: 'any',
  speed: 1,
  covered: false,
  help: 'guide',
  spoken: false,
  version: 2,
};

/** Keeps what is valid and falls back to the default for the rest. */
export function readChoices(value: unknown): Choices {
  const given = { ...(typeof value === 'object' ? value : null) } as Record<string, unknown>;
  const list = (from: unknown) => (Array.isArray(from) ? from : []);
  const colours = [...new Set(list(given.colours).filter((face): face is number => [0, 1, 2, 3, 4, 5].includes(face)))];
  const sides = SIDE_COLOURS.filter((colour) => list(given.sides).includes(colour));
  const setsOf = (event: CoachEvent): SetId[] => {
    const own = (given.sets as Record<string, unknown> | undefined)?.[event];
    // Whoever chose before one-handed was there knows the same cases with one hand.
    if (own === undefined && event === '333oh') return setsOf('333');
    if (!Array.isArray(own)) return DEFAULTS.sets[event];
    // Whoever chose before intuitive L4E was there gets it like everybody else.
    const isNew = (set: SetId) => set === 'pyraminx-l3e' && given.version === undefined;
    return [...basics(event), ...OPTIONAL[event].filter((set) => own.includes(set) || isNew(set))];
  };
  return {
    colours: colours.length > 0 ? colours : DEFAULTS.colours,
    sides: sides.length > 0 ? sides : DEFAULTS.sides,
    sets: Object.fromEntries(COACH_EVENTS.map((event) => [event, setsOf(event)])) as Choices['sets'],
    unknown: list(given.unknown).filter((name) => typeof name === 'string'),
    hand: given.hand === 'right' ? 'right' : 'left',
    method: given.method === 'redux' ? 'redux' : 'yau',
    inRounds: given.inRounds !== false,
    firstSlice: given.firstSlice === 'Uw' || given.firstSlice === "Uw'" ? given.firstSlice : 'any',
    centreOrder: given.centreOrder === 'BOGR' || given.centreOrder === 'BRGO' ? given.centreOrder : 'any',
    speed: SPEEDS.includes(given.speed as number) ? (given.speed as number) : 1,
    covered: given.covered === true,
    help: ['guide', 'hint', 'off'].includes(given.help as string) ? (given.help as Choices['help']) : DEFAULTS.help,
    spoken: given.spoken === true,
    version: DEFAULTS.version,
  };
}

/** What somebody told the coach about themselves, kept in this browser. */
export const choices = new LiveState<Choices>(readChoices(recall('coach')));

/** Marks cases as known or not. */
export function know(ids: readonly string[], isKnown: boolean) {
  const others = choices.get().unknown.filter((id) => !ids.includes(id));
  choose({ unknown: isKnown ? others : [...others, ...ids] });
}

export function choose(change: Partial<Choices>) {
  choices.set(change);
  remember('coach', choices.get());
}
