// save() while the first save of a page without a draft is on its way (src/element/save-turns.js), when that one's
// answer is lost.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mountAgilityEditor } from '@agility/editor';
import { barkpark, fullPage } from '../test-support/barkpark-rows.mjs';
import '../test-support/paper-app.mjs';

/** The first save arrives, its answer is lost, and the next call waits meanwhile. @param {any} t
 * @param {boolean} live whether the save goes public, since the type has become one without drafts */
async function twice(t, live) {
  const server = barkpark(), host = document.body.appendChild(document.createElement('div'));
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply({ op: 'patch-block', id: 'p1', set: { text } }, 'Edited'));
  /** @type {(value?: unknown) => void} */ let go = () => {};
  const held = new Promise((done) => { go = done; });
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || call.dry) return run();
    server.hooks.answer = null;
    server.hooks.live = live;
    await run();
    await held;
    throw new TypeError('Failed to fetch');
  };
  write('First');
  const first = app.save();
  write('Next');
  const next = [app.save(), app.save()].map((each) => each.then(() => 'saved', ({ message }) => message));
  go();
  await assert.rejects(first, /Could not reach Barkpark/);
  return { server, app, ends: await Promise.all(next),
    wordsOf: (/** @type {any} */ row) => row.sections[0].blocks[1].text };
}

test('the waiting save finds the draft that arrived, and stores the rest', async (t) => {
  const { server, app, ends, wordsOf } = await twice(t, false);
  assert.deepEqual(ends, ['saved', 'saved']);
  assert.equal(wordsOf(server.rows.draft), 'Next');
  assert.deepEqual(server.rows.published, fullPage());
  assert.equal(server.saves().length, 2);
  assert.equal(app.unsaved, false);
});

test('when the first one went public, the waiting save sends nothing, and every caller hears why', async (t) => {
  const { server, app, ends, wordsOf } = await twice(t, true);
  assert.equal(ends.length, 2);
  for (const said of ends) assert.match(said, /^An edit you saved here is public/);
  assert.equal(wordsOf(server.rows.published), 'First');
  assert.equal(server.rows.draft, null);
  assert.equal(server.saves().length, 1);
  assert.equal(app.unsaved, true);
});
