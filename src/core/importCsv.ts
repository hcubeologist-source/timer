import type { EventId, Penalty, Solve } from './types';

export interface CsvImport {
  /** Oldest first, as in the file. */
  solves: Solve[];
  event: EventId | null;
  /** Lines that could not be understood, by their number in the file's first column. */
  skipped: string[];
}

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

/** Reads "12.34", "1:23.45" or "1:02:03.45" as milliseconds. */
function parseClock(text: string): number | null {
  if (!/^(\d+:){0,2}\d+(\.\d{1,3})?$/.test(text)) return null;
  const seconds = text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  return Math.round(seconds * 1000);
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

/** The file does not say which puzzle it is, but the moves do. */
export function guessEvent(scrambles: readonly string[]): EventId | null {
  const moves = scrambles.flatMap((s) => s.split(/\s+/).filter(Boolean));
  // Scrambles of only R, U and F are most likely 2x2, which this first page does not have yet.
  if (moves.every((m) => /^[RUF](2|')?$/.test(m))) return null;
  if (moves.every((m) => /^(BL|BR|[URFDLB])'?$/.test(m)) && moves.some((m) => m.length > 1 && m[0] === 'B' && m[1] !== "'")) {
    return 'fto';
  }
  return moves.every((m) => /^[URFDLB](2|')?$/.test(m)) ? '333' : null;
}

/** Reads the CSV file that csTimer saves for one session. */
export function readCsTimerCsv(text: string): CsvImport {
  const [header, ...rows] = parseRows(text.replace(/^\uFEFF/, ''));
  if (header?.slice(0, 5).join(';') !== 'No.;Time;Comment;Scramble;Date') {
    throw new Error('This is not a csTimer CSV file.');
  }
  const event = guessEvent(rows.map((row) => row[3] ?? ''));
  const skipped: string[] = [];
  const solves: Solve[] = [];
  let previous = 0;
  for (const [number, time, comment, scramble = '', date = ''] of rows) {
    const parsed = parseTime(time ?? '');
    const startedAt = parseDate(date);
    if (!parsed || startedAt === null) {
      skipped.push(number);
      continue;
    }
    // csTimer's date is the moment of saving minus the solve time, in whole seconds. For results typed
    // in quickly that runs backwards, so go back to the moment of saving, which keeps the real order.
    // The rounding can still put neighbours up to a second out, so those are nudged into line.
    let at = startedAt + parsed.ms;
    if (at <= previous && previous - at <= 1000) at = previous + 1;
    previous = at;
    solves.push({
      // Built from the solve itself, so importing the same file twice adds nothing.
      id: `cstimer:${startedAt}:${parsed.ms}`,
      event: event ?? '333',
      ...parsed,
      scramble: scramble.trim(),
      at,
      source: 'csTimer',
      where: null,
      ...(comment ? { comment } : {}),
    });
  }
  return { solves, event, skipped };
}
