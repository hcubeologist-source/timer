import { EVENT_IDS, type EventId } from './events';
import { INSTANT, randomOrientation } from './instantScrambles';
import { scrambleProblem } from './scrambleRules';
import { forget, recall, remember } from './settings';
import { solve, TEAMS, type Source } from './solver';

/** How many of each to keep ready. The 3x3 is quick to solve and Multi-Blind uses many at once. */
const AHEAD: Record<Source, number> = { '333': 24, '222': 10, pyram: 10, skewb: 10, sq1: 10, '444': 5, fto: 5 };
const SOURCES = Object.keys(AHEAD) as Source[];
/** How many to make for an event before it is ever opened. */
const EARLY = 2;

type Ready = Record<Source, string[]>;

interface Options {
  /** Another scramble was finished. */
  onReady: () => void;
  onFail: () => void;
  generate?: (source: Source) => Promise<string>;
}

/**
 * Gives out scrambles, each made on this device and used once.
 *
 * Most puzzles are scrambled the moment one is asked for. The rest need a solver, so a few of those are
 * made in the background and saved for the next visit too.
 */
export class Scrambler {
  /** Only used where the browser does not allow saving. */
  private unsaved: Partial<Ready> = {};
  /** Sources used in this visit, the latest first. */
  private wanted: Source[] = [];
  private early = false;
  private mostCubes = 1;
  private readonly busy = new Set<readonly Source[]>();
  private readonly generate: (source: Source) => Promise<string>;

  constructor(private readonly options: Options) {
    this.generate = options.generate ?? solve;
    this.adoptOldOnes();
  }

  /**
   * A new scramble, or null when the first ones are still being made: `onReady` then says when to ask
   * again. `cubes` is only for Multi-Blind, which gets one line for each.
   */
  next(event: EventId, cubes = 1): string | null {
    const instant = INSTANT[event];
    if (instant) return instant();
    const source = event.startsWith('444') ? '444' : event in AHEAD ? (event as Source) : '333';
    if (event === '333mbf') this.mostCubes = Math.max(this.mostCubes, cubes);
    this.wanted = [source, ...this.wanted.filter((s) => s !== source)];

    const ready = this.ready();
    const lines = Array.from({ length: event === '333mbf' ? cubes : 1 }, () => compose(event, ready[source]));
    const complete = lines.every((line) => line !== null);
    if (complete || event === '333fm') this.save(ready);
    this.fill();
    return complete ? lines.join('\n') : null;
  }

  /** Makes a few for the other events too, so that even the first 4x4 or FTO scramble is waiting. */
  prepareAll() {
    this.early = true;
    this.fill();
  }

  /** The first version saved each event by itself. Some of its scrambles were not official ones. */
  private adoptOldOnes() {
    const ready = this.ready();
    let found = false;
    for (const event of EVENT_IDS) {
      const old = recall(`next-scrambles:${event}`);
      if (old === null) continue;
      found = true;
      forget(`next-scrambles:${event}`);
      if (event in AHEAD && Array.isArray(old)) ready[event as Source].push(...old);
    }
    if (found) this.save(ready); // reading them back leaves out the wrong ones
  }

  /** Read each time, so that two open tabs never give out the same scramble. */
  private ready(): Ready {
    const saved = (recall('scrambles') ?? this.unsaved) as Record<string, unknown>;
    const read = (source: Source) => {
      const list = Array.isArray(saved[source]) ? saved[source] : [];
      return list.filter((s): s is string => typeof s === 'string' && scrambleProblem(source, s) === null);
    };
    return Object.fromEntries(SOURCES.map((source) => [source, read(source)])) as Ready;
  }

  private save(ready: Ready) {
    this.unsaved = ready;
    remember('scrambles', ready);
  }

  private shortOf(team: readonly Source[]): Source | undefined {
    const ready = this.ready();
    const isShort = (source: Source) =>
      ready[source].length < (source === '333' ? Math.max(AHEAD[source], this.mostCubes + 8) : AHEAD[source]);
    return (
      this.wanted.find((source) => team.includes(source) && isShort(source)) ??
      (this.early ? team.find((source) => ready[source].length < EARLY) : undefined)
    );
  }

  private fill() {
    for (const team of TEAMS) void this.fillTeam(team);
  }

  /** Tops up one scramble at a time, always for the event used last. */
  private async fillTeam(team: readonly Source[]) {
    if (this.busy.has(team)) return;
    this.busy.add(team);
    try {
      let refused = 0;
      for (let source = this.shortOf(team); source; source = this.shortOf(team)) {
        const scramble = await this.generate(source);
        const problem = scrambleProblem(source, scramble);
        if (problem) {
          if (++refused === 10) throw new Error(`The solver's ${source} scrambles are wrong. The last one ${problem}: ${scramble}`);
          continue;
        }
        const ready = this.ready();
        ready[source].push(scramble);
        this.save(ready);
        this.options.onReady();
      }
    } catch (error) {
      // The next request tries again.
      console.error(error);
      this.options.onFail();
    } finally {
      this.busy.delete(team);
    }
  }
}

/** Takes a scramble that suits the event out of the ready ones, and adds what the event needs. */
function compose(event: EventId, ready: string[]): string | null {
  const lastFace = (scramble: string) => scramble.split(' ').at(-1)![0];

  if (event === '333fm') {
    // Official ones are padded so the scramble gives no useful start, and nothing may cancel with it.
    const found = ready.findIndex((s) => !/^[FB]/.test(s) && !/[RL]/.test(lastFace(s)));
    // The ones passed over go too. Kept, they would pile up until none of the ready ones suits.
    const scramble = ready.splice(0, found < 0 ? ready.length : found + 1).at(-1);
    return found < 0 ? null : `R' U' F ${scramble} R' U' F`;
  }
  if (event === '333bf' || event === '333mbf') {
    while (ready.length > 0) {
      const turn = randomOrientation(['Rw', 'Uw', 'Fw']);
      // As in official ones, the last turn is not about the same axis as the one that follows it.
      const axis = { R: 'RL', F: 'FB', U: 'UD' }[turn[0]?.[0] ?? ''] ?? '';
      const found = ready.findIndex((s) => !axis.includes(lastFace(s)));
      if (found >= 0) return [...ready.splice(found, 1), ...turn].join(' ');
    }
    return null;
  }
  const scramble = ready.shift() ?? null;
  return scramble && event === '444bf' ? [scramble, ...randomOrientation(['x', 'y', 'z'])].join(' ') : scramble;
}
