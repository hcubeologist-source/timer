/** How a result is measured: a time, a number of moves, or cubes solved out of cubes tried. */
export type Kind = 'time' | 'moves' | 'multi';

interface EventInfo {
  name: string;
  /** For places with little room. Only set where it differs from `name`. */
  short?: string;
  group: 'Cubes' | 'Big cubes' | 'Other puzzles' | 'Special';
  kind: Kind;
  /** False where the WCA gives no separate inspection time. */
  inspection: boolean;
  /** The average official rounds use. */
  average: 3 | 5;
  /** cubing.js's name for the puzzle, used to draw the scrambled state. */
  puzzle: string;
}

const event = (
  name: string,
  group: EventInfo['group'],
  puzzle: string,
  rest: Partial<EventInfo> = {},
): EventInfo => ({ name, group, puzzle, kind: 'time', inspection: true, average: 5, ...rest });

/** Every WCA event for 2027, FTO included, by its WCA id. */
export const EVENTS = {
  '333': event('3x3', 'Cubes', '3x3x3'),
  '222': event('2x2', 'Cubes', '2x2x2'),
  '444': event('4x4', 'Cubes', '4x4x4'),
  '333oh': event('3x3 One-Handed', 'Cubes', '3x3x3', { short: '3x3 OH' }),
  '555': event('5x5', 'Big cubes', '5x5x5'),
  '666': event('6x6', 'Big cubes', '6x6x6', { average: 3 }),
  '777': event('7x7', 'Big cubes', '7x7x7', { average: 3 }),
  fto: event('FTO', 'Other puzzles', 'fto'),
  pyram: event('Pyraminx', 'Other puzzles', 'pyraminx'),
  skewb: event('Skewb', 'Other puzzles', 'skewb'),
  minx: event('Megaminx', 'Other puzzles', 'megaminx'),
  sq1: event('Square-1', 'Other puzzles', 'square1'),
  clock: event('Clock', 'Other puzzles', 'clock'),
  '333bf': event('3x3 Blindfolded', 'Special', '3x3x3', { short: '3BLD', inspection: false, average: 3 }),
  '444bf': event('4x4 Blindfolded', 'Special', '4x4x4', { short: '4BLD', inspection: false, average: 3 }),
  '555bf': event('5x5 Blindfolded', 'Special', '5x5x5', { short: '5BLD', inspection: false, average: 3 }),
  '333mbf': event('Multi-Blind', 'Special', '3x3x3', { kind: 'multi', inspection: false, average: 3 }),
  '333fm': event('Fewest Moves', 'Special', '3x3x3', { short: 'FMC', kind: 'moves', inspection: false, average: 3 }),
} satisfies Record<string, EventInfo>;

export type EventId = keyof typeof EVENTS;

export const EVENT_IDS = Object.keys(EVENTS) as EventId[];
export const GROUPS = ['Cubes', 'Big cubes', 'Other puzzles', 'Special'] as const;

export const isEvent = (value: unknown): value is EventId =>
  typeof value === 'string' && Object.hasOwn(EVENTS, value);
export const eventInfo = (id: EventId): EventInfo => EVENTS[id];
export const shortName = (id: EventId) => eventInfo(id).short ?? eventInfo(id).name;

/** Events a 3x3 smart cube can time. */
export const isSmartCubeEvent = (id: EventId) => ['333', '333oh', '333bf'].includes(id);
