// Every chosen file gets an answer: the author is told, the mark for "not saved yet" goes, and leaving is free again,
// also when the browser never answers, something in the page fails, or the page can't be edited any more.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout } from 'node:timers/promises';
import { mount, picture, sources, url } from '../../test-support/picture-panel.mjs';
import { FAILED, REFUSED } from './picture-jobs.js';
import { TOO_SLOW } from './picture-line.js';

/** What the author has when it is over. @param {ReturnType<typeof mount>} i */
const over = (i) => [i.said(), i.window.document.querySelectorAll('[data-agility-unsaved]').length, i.leave(),
  i.calls.length];
/** Waits pass at once, but in their order. @param {ReturnType<typeof mount>} i */
function hurry(i) {
  const real = i.window.setTimeout.bind(i.window);
  i.window.setTimeout = (/** @type {() => void} */ then, /** @type {number} */ ms = 0) => real(then, ms / 1000);
}

test('a browser that never opens the picture: the author is told, and the next file works', async () => {
  const i = mount();
  hurry(i);
  const at = await i.choose(picture(1));
  await setTimeout(200);
  assert.deepEqual(over(i), [TOO_SLOW, 0, false, 0]);
  await i.open(at);
  assert.deepEqual(over(i), [TOO_SLOW, 0, false, 0], 'an answer that comes later is not used');
  await i.open(await i.choose(picture(2)));
  assert.deepEqual(sources(i), [url(picture(2))]);
});

test('something that fails on the way', async () => {
  const i = mount(), at = await i.choose(picture(1));
  const { window } = i, FileReader = window.FileReader;
  await i.open(at);
  assert.equal(i.calls.length, 1);
  window.FileReader = /** @type {any} */ (class { constructor() { throw new Error('broken'); } });
  await i.choose(picture(2));
  assert.deepEqual(over(i), [FAILED, 0, false, 1]);
  window.FileReader = FileReader;
  const next = await i.choose(picture(3));
  i.breaks();
  await i.open(next);
  const [said, ...rest] = over(i);
  assert.ok(said && !said.includes('Getting'), said);
  assert.deepEqual(rest, [0, false, 1]);
});

test('a page made read-only while another block is chosen', async () => {
  const i = mount(), at = await i.choose(picture(1));
  i.select('two');
  hurry(i);
  i.editor.setAttribute('readonly', '');
  i.editor.readOnly = true;
  await i.open(at);
  await setTimeout(300);
  i.select('img');
  assert.deepEqual(over(i), [REFUSED, 0, false, 0]);
});
