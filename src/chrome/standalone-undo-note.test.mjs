// When the Undo steps a tab kept cannot come back, the status says so plainly, never in the save error's colour.
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { createStack, PERSON, STANDALONE_HISTORY } from '../history/stack.js';
import { pressReset, standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

const KEY = 'agility:standalone-history:v1:/api/draft';
const STEP = { label: 'Rename heading', actor: PERSON, text: false, before: null, after: null, ops: [{}] };
const NOTE = 'Undo starts over: the page was changed outside this tab since your last edit here.';

/** @param {import('node:test').TestContext} t @param {Record<string, string>} [kept] */
async function boot(t, kept = {}) {
  const setup = standaloneFixture(t);
  const stack = createStack();
  const store = new Map(Object.entries(kept));
  Object.assign(setup.doc.defaultView, { sessionStorage: {
    getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  } });
  Object.assign(setup.editor, { [STANDALONE_HISTORY]: () => stack, undo: () => false, redo: () => false });
  await bootStandalone(setup.editor);
  const text = (/** @type {string} */ id) => setup.elements.get(id).textContent;
  return { ...setup, stack, store, text };
}

test('steps kept for an older page give a plain note on load, not a save error', async (t) => {
  const kept = JSON.stringify({ rev: '7', undo: [], redo: [], fields: [] });
  const { store, text } = await boot(t, { [KEY]: kept });
  assert.equal(text('draft-error'), '', 'the error line stays empty: nothing failed and nothing needs doing');
  assert.equal(text('reset-status'), NOTE);
  assert.equal(store.has(KEY), false);
});

test('steps kept for this page come back with no note', async (t) => {
  const kept = JSON.stringify({ rev: '1', undo: [], redo: [], fields: [] });
  const { text } = await boot(t, { [KEY]: kept });
  assert.equal(text('draft-error'), '');
  assert.equal(text('reset-status'), '');
});

test('Reset with Undo steps says only what Reset did', async (t) => {
  const { editor, elements, stack, text } = await boot(t);
  editor.section = { ...editor.section, blocks: editor.section.blocks.slice(1) };
  stack.restoreSnapshot({ undo: [STEP], redo: [] });
  pressReset(elements);
  await setImmediate();
  await setImmediate();
  assert.equal(text('draft-error'), '', 'pressing Reset is not an error');
  assert.equal(text('reset-status'), 'The page is back to its 4 blocks. Undo reset brings back your 3 blocks.');
});

test('the next saved edit clears the note', async (t) => {
  const kept = JSON.stringify({ rev: '7', undo: [], redo: [], fields: [] });
  const { editor, text } = await boot(t, { [KEY]: kept });
  assert.equal(text('reset-status'), NOTE);
  editor.dispatchEvent(new CustomEvent('bp-agility:ops'));
  await setImmediate();
  await setImmediate();
  assert.equal(text('reset-status'), '');
});
