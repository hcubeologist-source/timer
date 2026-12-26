import { SIDE_COLOURS } from '../core/pyraminx';
import { recall, remember } from '../core/settings';
import { LiveState } from '../core/liveState';
import { basics, LEVELS, OPTIONAL, type CoachEvent, type SetId } from './sets';

export interface Choices {
  /** Colours to build on, as faces. At least one. */
  colours: number[];
  /** The same for a Pyraminx: the sides to begin on. */
  sides: number[];
  sets: Record<CoachEvent, SetId[]>;
  /** Cases left out of the sets, as "list:name". */
  unknown: string[];
  /** Solutions stay covered, step by step, until asked for. */
  covered: boolean;
  /** What to do with a smart cube: show each turn, help only after a pause, or nothing. */
  help: 'guide' | 'hint' | 'off';
  /** Say each step out loud. */
  spoken: boolean;
}

const setsAt = (event: CoachEvent, level: string) => [...LEVELS[event].find(({ id }) => id === level)!.sets];
const DEFAULTS: Choices = {
  colours: [0],
  // Few people begin on the same side every time.
  sides: [...SIDE_COLOURS],
  sets: { '333': setsAt('333', 'full'), '222': setsAt('222', 'cll'), '444': setsAt('444', 'full'), pyram: setsAt('pyram', 'layer') },
  unknown: [],
  covered: false,
  help: 'guide',
  spoken: false,
};

/** Keeps what is valid and falls back to the default for the rest. */
export function readChoices(value: unknown): Choices {
  const given = { ...(typeof value === 'object' ? value : null) } as Record<string, unknown>;
  const list = (from: unknown) => (Array.isArray(from) ? from : []);
  const colours = [...new Set(list(given.colours).filter((face): face is number => [0, 1, 2, 3, 4, 5].includes(face)))];
  const sides = SIDE_COLOURS.filter((colour) => list(given.sides).includes(colour));
  const setsOf = (event: CoachEvent) => {
    const own = (given.sets as Record<string, unknown> | undefined)?.[event];
    if (!Array.isArray(own)) return DEFAULTS.sets[event];
    return [...basics(event), ...OPTIONAL[event].filter((set) => own.includes(set))];
  };
  return {
    colours: colours.length > 0 ? colours : DEFAULTS.colours,
    sides: sides.length > 0 ? sides : DEFAULTS.sides,
    sets: { '333': setsOf('333'), '222': setsOf('222'), '444': setsOf('444'), pyram: setsOf('pyram') },
    unknown: list(given.unknown).filter((name) => typeof name === 'string'),
    covered: given.covered === true,
    help: ['guide', 'hint', 'off'].includes(given.help as string) ? (given.help as Choices['help']) : DEFAULTS.help,
    spoken: given.spoken === true,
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
