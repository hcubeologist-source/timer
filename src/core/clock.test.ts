import { expect, it } from 'vitest';
import { eventTime } from './clock';

const windowAt = (now: number) => ({ performance: { now: () => now } }) as unknown as Window;

it('converts pop-out timestamps to the main clock', () => {
  const main = windowAt(100_000);
  const popOut = windowAt(5_000); // opened 95 seconds later, so its clock reads less
  expect(eventTime({ timeStamp: 4_990, view: popOut } as never, main)).toBe(99_990);
  expect(eventTime({ timeStamp: 99_980, view: main } as never, main)).toBe(99_980);
});
