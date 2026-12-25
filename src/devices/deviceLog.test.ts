import { describe, expect, it } from 'vitest';
import { addToLog, clock, describe as lineFor, type LogEntry } from './deviceLog';

describe('the device log', () => {
  it('shows the full time of day', () => {
    expect(clock(new Date(2026, 11, 26, 2, 23, 57, 45).getTime())).toBe('02:23:57.045');
  });
  it('puts the same report in a row on one line, with the times in between', () => {
    let log: LogEntry[] = [];
    [0, 1150, 2310, 2700].forEach((time) => (log = addToLog(log, { device: 'qiyi-timer', text: 'idle', at: time, time })));
    log = addToLog(log, { device: 'smart-cube', text: 'R', at: 3000, time: 3000 });
    expect(log.map(lineFor)).toEqual(['R', 'idle, then again after 1150, 1160, 390 ms']);
  });
});
