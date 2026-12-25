import type { EventId } from './types';

/**
 * Loaded on demand, which also keeps it in its own file. cubing.js runs that file in a worker, and a
 * worker crashes if it contains any of the app's page code. vite.config.ts checks this on each build.
 */
async function generateScramble(event: EventId): Promise<string> {
  const { randomScrambleForEvent } = await import('cubing/scramble');
  return (await randomScrambleForEvent(event)).toString();
}

/** Multi-Blind uses ordinary blindfolded scrambles, one for each cube. */
export const scrambleSource = (event: EventId): EventId => (event === '333mbf' ? '333bf' : event);

const savedKey = (event: EventId) => `cube-timer:next-scrambles:${event}`;
const AHEAD = 3;

function load(event: EventId): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(savedKey(event)) ?? '[]');
    return Array.isArray(saved) ? saved.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

/** Keeps a few scrambles ready, and saved, so the next one appears at once even offline. */
export class ScrambleQueue {
  private ready: string[];
  private filling: Promise<void> | null = null;

  constructor(
    private readonly event: EventId,
    private readonly generate = () => generateScramble(event),
  ) {
    this.ready = load(event);
  }

  async next(): Promise<string> {
    if (this.ready.length === 0) await this.fill(1);
    const scramble = this.ready.shift()!;
    this.save();
    // A failure here is retried, and reported, the next time a scramble is needed.
    this.fill(AHEAD).catch(() => {});
    return scramble;
  }

  private fill(target: number): Promise<void> {
    this.filling ??= (async () => {
      try {
        while (this.ready.length < target) {
          this.ready.push(await this.generate());
          this.save();
        }
      } finally {
        this.filling = null;
      }
    })();
    return this.filling;
  }

  private save() {
    try {
      localStorage.setItem(savedKey(this.event), JSON.stringify(this.ready));
    } catch {
      // Without storage the queue still works; it just starts empty next time.
    }
  }
}
