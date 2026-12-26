/** How a result is measured: a time, a number of moves, or cubes solved out of cubes tried. */
export type Kind = 'time' | 'moves' | 'multi';

interface EventInfo {
  name: string;
  /** For places with little room. Only set where it differs from `name`. */
  short?: string;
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
  puzzle: string,
  rest: Partial<EventInfo> = {},
): EventInfo => ({ name, puzzle, kind: 'time', inspection: true, average: 5, ...rest });

/** Every WCA event for 2027, FTO included, by its WCA id. */
export const EVENTS = {
  '333': event('3x3', '3x3x3'),
  '222': event('2x2', '2x2x2'),
  '444': event('4x4', '4x4x4'),
  '333oh': event('3x3 One-Handed', '3x3x3', { short: '3x3 OH' }),
  '555': event('5x5', '5x5x5'),
  '666': event('6x6', '6x6x6', { average: 3 }),
  '777': event('7x7', '7x7x7', { average: 3 }),
  fto: event('FTO', 'fto'),
  pyram: event('Pyraminx', 'pyraminx'),
  skewb: event('Skewb', 'skewb'),
  minx: event('Megaminx', 'megaminx'),
  sq1: event('Square-1', 'square1'),
  clock: event('Clock', 'clock'),
  '333bf': event('3x3 Blindfolded', '3x3x3', { short: '3BLD', inspection: false, average: 3 }),
  '444bf': event('4x4 Blindfolded', '4x4x4', { short: '4BLD', inspection: false, average: 3 }),
  '555bf': event('5x5 Blindfolded', '5x5x5', { short: '5BLD', inspection: false, average: 3 }),
  '333mbf': event('Multi-Blind', '3x3x3', { kind: 'multi', inspection: false, average: 3 }),
  '333fm': event('Fewest Moves', '3x3x3', { short: 'FMC', kind: 'moves', inspection: false, average: 3 }),
} satisfies Record<string, EventInfo>;

export type EventId = keyof typeof EVENTS;

/** The order to list them in. Six to a row or three, each row holds events that belong together. */
export const EVENT_IDS: readonly EventId[] = [
  '333', '222', '444', '555', '666', '777',
  'pyram', 'skewb', 'minx', 'clock', 'sq1', 'fto',
  '333oh', '333bf', '444bf', '555bf', '333mbf', '333fm',
];

export const isEvent = (value: unknown): value is EventId =>
  typeof value === 'string' && Object.hasOwn(EVENTS, value);
export const eventInfo = (id: EventId): EventInfo => EVENTS[id];
export const shortName = (id: EventId) => eventInfo(id).short ?? eventInfo(id).name;

/** Events a 3x3 smart cube can time. */
export const isSmartCubeEvent = (id: EventId) => ['333', '333oh', '333bf'].includes(id);
