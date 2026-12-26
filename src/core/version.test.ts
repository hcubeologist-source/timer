import { expect, test } from 'vitest';
import { isReplaced } from './version';

const page = (script: string) => `<script type="module" src="${script}"></script><div id="root"></div>`;
const answer = (text: string, status = 200) => async () => new Response(text, { status });

test('knows an update from other trouble', async () => {
  const own = '/assets/index-old.js';
  expect(await isReplaced(own, answer(page('/assets/index-new.js')))).toBe(true);
  expect(await isReplaced(own, answer(page(own)))).toBe(false);
  expect(await isReplaced(own, answer('Sign in to this network'))).toBe(false);
  expect(await isReplaced(own, answer(page('/assets/index-new.js'), 503))).toBe(false);
  expect(await isReplaced(own, async () => { throw new TypeError('offline'); })).toBe(false);
});
