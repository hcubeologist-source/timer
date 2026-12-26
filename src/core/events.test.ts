import { expect, it } from 'vitest';
import { EVENT_IDS, EVENTS } from './events';

it('lists every event once', () => {
  expect([...EVENT_IDS].sort()).toEqual(Object.keys(EVENTS).sort());
});
