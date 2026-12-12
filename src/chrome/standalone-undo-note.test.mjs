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

const FULL = "Your edit is saved. Undo can't be kept after a reload: the browser has no room left for it.";
const BLOCKED = "Your edit is saved. Undo can't be kept after a reload: the browser doesn't let this page store it.";
const LOST = 'Undo starts over: the browser had no room to keep your steps through the reload.';
const quota = () => { throw new DOMException('Full', 'QuotaExceededError'); };

/** @param {import('node:test').TestContext} t @param {Record<string, string>} [kept] */
async function boot(t, kept = {}, blocked = false) {
  const setup = standaloneFixture(t);
  const stack = createStack();
  const store = new Map(Object.entries(kept));
  const room = { full: false };
  const sessionStorage = {
    getItem: (key) => store.get(key) ?? null, removeItem: (key) => store.delete(key),
    setItem: (key, value) => (room.full ? quota() : store.set(key, value)),
  };
  Object.defineProperty(setup.doc.defaultView, 'sessionStorage', { configurable: true, get: () => {
    if (blocked) throw new DOMException('Denied', 'SecurityError');
    return sessionStorage;
  } });
  Object.assign(setup.editor, { [STANDALONE_HISTORY]: () => stack, undo: () => false, redo: () => false });
  await bootStandalone(setup.editor);
  const status = setup.elements.get('reset-status');
  let said = status.textContent;
  const writes = [];
  Object.defineProperty(status, 'textContent', {
    get: () => said, set: (value) => { writes.push(value); said = value; },
  });
  const text = (/** @type {string} */ id) => setup.elements.get(id).textContent;
  const edit = async () => {
    stack.restoreSnapshot({ undo: [STEP], redo: [] });
    setup.editor.dispatchEvent(new CustomEvent('bp-agility:ops'));
    await setImmediate();
    await setImmediate();
  };
  return { ...setup, stack, store, text, room, writes, edit };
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
  assert.equal(text('reset-status'), 'The page is back to its 4 blocks. Undo reset brings back your 3 blocks.'
    + ' ⌘Z (or Ctrl+Z) works too.');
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

test('a full browser says once that Undo is not kept, in plain colour, until a save keeps it', async (t) => {
  const { store, room, text, writes, edit } = await boot(t);
  room.full = true;
  await edit();
  assert.equal(text('draft-error'), '', 'the page itself saved: nothing to act on');
  assert.equal(text('reset-status'), FULL);
  assert.equal(store.has(KEY), false, 'no older steps are left to come back wrong');
  await edit();
  assert.deepEqual(writes, [FULL], 'a second failed save leaves the note as it is, so it is announced once');
  room.full = false;
  await edit();
  assert.equal(text('reset-status'), '');
  room.full = true;
  await edit();
  assert.equal(text('reset-status'), '', 'once told, a later failure stays quiet');
});

test('blocked storage gets its own plain note', async (t) => {
  const { text, edit } = await boot(t, {}, true);
  await edit();
  assert.equal(text('draft-error'), '');
  assert.equal(text('reset-status'), BLOCKED);
});

test('a reload after the steps did not fit says Undo starts over', async (t) => {
  const { store, text } = await boot(t, { [KEY]: JSON.stringify({ rev: '1', lost: true }) });
  assert.equal(text('draft-error'), '');
  assert.equal(text('reset-status'), LOST);
  assert.equal(store.has(KEY), false);
});
