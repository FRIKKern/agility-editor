import { equal, rejects } from 'node:assert/strict';
import { test } from 'node:test';
import { requestStandalone, UNREACHABLE } from './standalone-save-state.js';

const reply = (/** @type {number} */ status, /** @type {object} */ body) => async () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

test('an unreachable server is named as Check page names it, and keeps its cause', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new TypeError('Failed to fetch'); });
  await rejects(requestStandalone('/api/reset', { method: 'POST' }), (error) => {
    equal(/** @type {Error} */ (error).message, UNREACHABLE);
    equal(/** @type {Error} */ (error).cause instanceof TypeError, true, 'Check page tells it by its cause');
    return true;
  });
  equal(/save service/.test(UNREACHABLE), false);
});

test('a refusal the server words for authors is kept', async (t) => {
  t.mock.method(globalThis, 'fetch', reply(400, { error: 'Blocks need unique IDs.' }));
  await rejects(requestStandalone('/api/draft'), { message: 'Blocks need unique IDs.' });
  t.mock.method(globalThis, 'fetch', reply(503, { error: 'Check page needs Chrome to measure the page.' }));
  await rejects(requestStandalone('/api/proof'), { message: 'Check page needs Chrome to measure the page.' });
});
