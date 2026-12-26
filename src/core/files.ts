import { isEvent, type EventId } from './events';
import { DNF, formatShort, scoreOf } from './score';
import { isRecordingOf } from './recording';
import { formatMs, parseClock } from './time';
import type { Penalty, Session, Solve } from './types';

/** A group of solves found in a file, before the user has decided which event it belongs to. */
export interface ImportedSession {
  /** Null when the file holds one unnamed session. */
  name: string | null;
  /** The best guess from the file. */
  event: EventId | null;
  /** Oldest first. */
  solves: Omit<Solve, 'event' | 'session'>[];
  /** Entries that could not be understood. */
  skipped: number;
}

export type ImportedFile =
  | { from: 'csTimer'; sessions: ImportedSession[] }
  | { from: 'backup'; solves: Solve[]; sessions: Session[]; settings: unknown };

/** Splits semicolon-separated text, where a quoted field may hold semicolons, quotes or new lines. */
function parseRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ';' || c === '\n') {
      row.push(field);
      field = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else if (c !== '\r') field += c;
  }
  if (field !== '' || row.length > 0) rows.push([...row, field]);
  return rows.filter((r) => r.some((value) => value !== ''));
}

function parseTime(text: string): { ms: number; penalty: Penalty } | null {
  const dnf = /^DNF\((.+)\)$/.exec(text);
  if (dnf) {
    const ms = parseClock(dnf[1]);
    return ms === null ? null : { ms, penalty: 'dnf' };
  }
  if (text.endsWith('+')) {
    // csTimer writes the total with the penalty already included.
    const total = parseClock(text.slice(0, -1));
    return total === null || total < 2000 ? null : { ms: total - 2000, penalty: 2000 };
  }
  const ms = parseClock(text);
  return ms === null ? null : { ms, penalty: 0 };
}

/** csTimer writes dates in the computer's own time zone. */
function parseDate(text: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(text);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute, second).getTime();
}

/** Works out the event from the moves, since a csTimer CSV file does not name it. */
export function guessEvent(scrambles: readonly string[]): EventId | null {
  const filled = scrambles.filter((s) => s.trim() !== '');
  if (filled.length === 0) return null;
  const moves = filled.flatMap((s) => s.trim().split(/\s+/));
  const length = moves.length / filled.length;
  const all = (pattern: RegExp) => moves.every((m) => pattern.test(m));
  const some = (pattern: RegExp) => moves.some((m) => pattern.test(m));
  if (some(/^\/$/) || some(/^\(-?\d,/)) return 'sq1';
  if (some(/^(UR|DR|DL|UL|ALL)\d[+-]$/)) return 'clock';
  if (some(/^[RD](\+\+|--)$/)) return 'minx';
  if (all(/^(BL|BR|[URFDLB])'?$/) && some(/^(BL|BR)/)) return 'fto';
  if (all(/^[URFDLB](2'?|')?$/)) {
    if (all(/^[RUF]/)) return '222';
    if (all(/^[RULB]'?$/)) return 'skewb';
    return '333';
  }
  if (all(/^[RULBrulb]'?$/)) return 'pyram';
  if (all(/^(3?[URFDLB]w?|[urfdlb])(2'?|')?$/)) {
    if (length > 90) return '777';
    if (length > 70) return '666';
    if (length > 52) return '555';
    return length > 30 ? '444' : '333bf';
  }
  return null;
}

/** csTimer's own names for the official scrambles. */
const CSTIMER_TYPES: Record<string, EventId> = {
  '222so': '222', '222o': '222', '222': '222', '444wca': '444', '444m': '444', '555wca': '555', '555': '555',
  '666wca': '666', '666p': '666', '777wca': '777', '777p': '777', '333ni': '333bf', '333fm': '333fm',
  '333oh': '333oh', clkwca: 'clock', clk: 'clock', clko: 'clock', mgmp: 'minx', pyrso: 'pyram', pyro: 'pyram',
  skbso: 'skewb', skbo: 'skewb', ftoso: 'fto', sqrs: 'sq1', '444bld': '444bf', '555bld': '555bf', r3ni: '333mbf',
  '333': '333', '333o': '333',
};

/** Turns raw csTimer results into solves with stable ids and finish times that keep their order. */
function solveMaker() {
  let previous = 0;
  return (ms: number, penalty: Penalty, scramble: string, comment: string, startedAt: number, turns?: string) => {
    // csTimer's date is the moment of saving minus the solve time, in whole seconds. For results typed
    // in quickly that runs backwards, so go back to the moment of saving, which keeps the real order.
    // The rounding can still put neighbours up to a second out, so those are nudged into line.
    let at = startedAt + ms;
    if (at <= previous && previous - at <= 1000) at = previous + 1;
    previous = at;
    return {
      // Built from the solve itself, so importing it again, from either kind of file, adds nothing.
      id: `cstimer:${startedAt}:${Math.floor(ms / 10) * 10}`,
      ms,
      penalty,
      scramble: scramble.trim(),
      at,
      source: 'csTimer' as const,
      ...(comment ? { comment } : {}),
      ...(turns ? { turns } : {}),
    };
  };
}

function readCsv(text: string): ImportedSession {
  const [, ...rows] = parseRows(text);
  const make = solveMaker();
  const solves = rows.flatMap(([, time, comment, scramble = '', date = '']) => {
    const result = parseTime(time ?? '');
    const startedAt = parseDate(date);
    return result && startedAt !== null ? [make(result.ms, result.penalty, scramble, comment, startedAt)] : [];
  });
  return {
    name: null,
    event: guessEvent(solves.map((solve) => solve.scramble)),
    solves,
    skipped: rows.length - solves.length,
  };
}

function readCsTimerExport(data: Record<string, unknown>): ImportedSession[] {
  let details: Record<string, { name?: unknown; rank?: unknown; opt?: { scrType?: unknown } }> = {};
  try {
    details = JSON.parse((data.properties as { sessionData: string }).sessionData);
  } catch {
    // Without the details the solves are still there, just unnamed.
  }
  return Object.entries(data)
    .flatMap(([key, value]) => {
      const number = /^session(\d+)$/.exec(key)?.[1];
      if (!number) return [];
      const entries: unknown = typeof value === 'string' ? JSON.parse(value) : value;
      if (!Array.isArray(entries) || entries.length === 0) return [];
      const make = solveMaker();
      const solves = entries.flatMap((entry) => {
        const [result, scramble, comment, startedAt, extra] = Array.isArray(entry) ? entry : [];
        const [penalty, ms] = Array.isArray(result) ? result : [];
        if (typeof ms !== 'number' || ms <= 0 || ![0, 2000, -1].includes(penalty)) return [];
        const when = typeof startedAt === 'number' ? startedAt * 1000 : 0;
        // With a smart cube, csTimer keeps the turns next to the time.
        const [turns, puzzle] = Array.isArray(extra) ? extra : [];
        const recorded = typeof turns === 'string' && puzzle === '333' && isRecordingOf(turns, String(scramble ?? ''), ms);
        return [make(ms, penalty === -1 ? 'dnf' : penalty, String(scramble ?? ''), String(comment ?? ''), when, recorded ? turns : undefined)];
      });
      const detail = details[number];
      const type = detail?.opt?.scrType;
      const event =
        typeof type === 'string' && Object.hasOwn(CSTIMER_TYPES, type)
          ? CSTIMER_TYPES[type]
          : guessEvent(solves.map((solve) => solve.scramble));
      const rank = typeof detail?.rank === 'number' ? detail.rank : Number(number);
      const name = String(detail?.name ?? number);
      return [{ rank, session: { name, event, solves, skipped: entries.length - solves.length } }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ session }) => session);
}

const isSolve = (value: unknown): value is Solve => {
  const s = value as Partial<Solve> | null;
  return (
    typeof s?.id === 'string' && isEvent(s.event) && typeof s.session === 'string' &&
    Number.isFinite(s.ms) && Number.isFinite(s.at) && typeof s.scramble === 'string' &&
    (s.penalty === 0 || s.penalty === 2000 || s.penalty === 'dnf')
  );
};
const isSession = (value: unknown): value is Session => {
  const s = value as Partial<Session> | null;
  return typeof s?.id === 'string' && typeof s.name === 'string' && isEvent(s.event) && Number.isFinite(s.createdAt);
};

/** Reads a backup from this app, or a full or single-session export from csTimer. */
export function readFile(contents: string): ImportedFile {
  const text = contents.replace(/^\uFEFF/, '').trim();
  if (text.startsWith('No.;Time;Comment;Scramble;Date')) return { from: 'csTimer', sessions: [readCsv(text)] };
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    // Handled below, like any other file this cannot read.
  }
  if (typeof data === 'object' && data !== null) {
    const { app, solves, sessions, settings } = data as Record<string, unknown>;
    if (app === 'cube-timer' && Array.isArray(solves) && Array.isArray(sessions)) {
      return { from: 'backup', solves: solves.filter(isSolve), sessions: sessions.filter(isSession), settings };
    }
    if ('session1' in data || 'properties' in data) {
      return { from: 'csTimer', sessions: readCsTimerExport(data as Record<string, unknown>) };
    }
  }
  throw new Error('This file is neither a backup from this timer nor an export from csTimer.');
}

export const writeBackup = (solves: readonly Solve[], sessions: readonly Session[], settings: object) =>
  JSON.stringify({ app: 'cube-timer', version: 1, exportedAt: new Date().toISOString(), settings, sessions, solves });

const pad = (n: number) => String(n).padStart(2, '0');

/** csTimer's CSV layout, so other tools that read csTimer files can read this too. */
export function writeCsv(oldestFirst: readonly Solve[]): string {
  const quote = (text: string) => (/[;"\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
  const rows = oldestFirst.map((solve, i) => {
    const score = scoreOf(solve);
    const timed = !solve.moves && !solve.multi;
    const time = !timed
      ? formatShort(solve)
      : score === DNF
        ? `DNF(${formatMs(solve.ms)})`
        : formatMs(score) + (solve.penalty ? '+' : '');
    const d = new Date(solve.at - solve.ms);
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
    return [i + 1, time, quote(solve.comment ?? ''), quote(solve.scramble), date, timed ? formatMs(solve.ms) : ''].join(';');
  });
  return ['No.;Time;Comment;Scramble;Date;P.1', ...rows].join('\r\n');
}

