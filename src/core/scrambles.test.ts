import { expect, it, vi } from 'vitest';
import { ScrambleQueue } from './scrambles';

it('prepares scrambles ahead and never gives the same one twice', async () => {
  let n = 0;
  const generate = vi.fn(async () => `scramble ${++n}`);
  const queue = new ScrambleQueue('333', generate);
  expect(await queue.next()).toBe('scramble 1');
  await vi.waitFor(() => expect(generate).toHaveBeenCalledTimes(4));
  expect(await queue.next()).toBe('scramble 2');
  expect(await queue.next()).toBe('scramble 3');
});

it('recovers after a failed attempt', async () => {
  const generate = vi.fn(async () => 'R U');
  generate.mockRejectedValueOnce(new Error('offline'));
  const queue = new ScrambleQueue('fto', generate);
  await expect(queue.next()).rejects.toThrow('offline');
  expect(await queue.next()).toBe('R U');
});
