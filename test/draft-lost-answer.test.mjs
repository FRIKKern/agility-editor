// A save of a draft whose answer never came (src/chrome/barkpark-lost-answer.js). The author's own save is known by its
// key and version, never by its words alone, and somebody else's version always stands. The cases are in test-support.
import assert from 'node:assert/strict';
import test from 'node:test';
import '../test-support/paper-app.mjs';
import { mountAgilityEditor } from '../src/element/sdk.js';
import { barkpark, fullPage } from '../test-support/barkpark-rows.mjs';
import { CASES as LOST, STORED } from '../test-support/lost-answer-cases.mjs';
import { CASES as LIMIT } from '../test-support/lost-answer-limit.mjs';
import { CASES as MORE } from '../test-support/lost-answer-more.mjs';
import { CASES as NO_KEYS } from '../test-support/lost-answer-no-keys.mjs';

for (const [name, run] of Object.entries({ ...LOST, ...LIMIT, ...MORE, ...NO_KEYS })) test(name, run);

test('in an app with a time limit: the page is saved once what was too much for the line is out', async (t) => {
  const server = barkpark({ published: null, draft: { ...fullPage(), _id: 'drafts.story', _rev: 'd1' } });
  const host = document.body.appendChild(document.createElement('div'));
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text } }), 'Edited'));
  /** @type {AbortController} */ let limit;
  const save = () => app.save((limit = new AbortController()).signal);
  server.hooks.answer = async (/** @type {any} */ call, /** @type {any} */ run) => {
    if (call.method === 'GET' || !JSON.stringify(call.patch).includes('Too much')) return run();
    limit.abort(new DOMException('The operation timed out.', 'TimeoutError'));
    return new Promise(() => {});
  };
  write('Too much');
  await assert.rejects(save(), /^Error: The save was stopped before Barkpark answered/);
  write('One');
  for (const says of [/Save again/, /Save again/, /copy your words, then try again/])
    await assert.rejects(save(), says);
  assert.equal(app.unsaved, true);
  await save();
  assert.deepEqual([app.unsaved, server.rows.draft.sections[0].blocks[1].text], [false, 'One']);
});

test('in an app: the author writes on after a lost answer, and nothing counts as saved before it is', async (t) => {
  const server = barkpark({ published: null, draft: { ...fullPage(), _id: 'drafts.story', _rev: 'd1' } });
  const host = document.body.appendChild(document.createElement('div'));
  const app = await mountAgilityEditor(host, { barkpark: server.options });
  t.after(() => { app.destroy(); host.remove(); });
  const write = (/** @type {string} */ text) =>
    assert.ok(app.editor.apply(/** @type {any} */ ({ op: 'patch-block', id: 'p1', set: { text } }), 'Edited'));
  const words = () => server.rows.draft.sections[0].blocks[1].text;
  write('One');
  server.hooks.answer = STORED;
  await assert.rejects(app.save(), { unconfirmed: true });
  server.hooks.answer = null;
  app.undo();
  assert.deepEqual([app.dirty, app.unsaved, words()], [false, true, 'One']);
  await assert.rejects(app.save(), /^Error: Your last save is in Barkpark, but/);
  assert.equal(app.unsaved, true, 'the undo isn’t saved');
  await app.save();
  assert.deepEqual([app.unsaved, words()], [false, fullPage().sections[0].blocks[1].text]);
});
