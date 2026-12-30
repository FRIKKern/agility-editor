// A page with no blocks loses none to Reset, so the dialog and the status line never count "0 blocks".
import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { pressReset, standaloneFixture } from '../../test-support/standalone-shell.mjs';
import { bootStandalone } from './standalone-shell.js';

test('Reset on an empty page says none are removed, and Undo reset brings back the empty page', async (t) => {
  const { editor, elements } = standaloneFixture(t);
  await bootStandalone(editor);
  const text = (/** @type {string} */ id) => elements.get(id).textContent;
  editor.section = { ...structuredClone(editor.section), blocks: [] };
  // No block, so no place either: a place for a block that is gone is a page the editor can't read.
  for (const frame of Object.values(editor.section.layout.frames)) frame.places = {};
  pressReset(elements);
  assert.equal(text('reset-detail'), 'The page has no blocks, so none are removed. Undo reset empties it again.');
  await setImmediate();
  assert.equal(editor.section.blocks.length, 4);
  assert.equal(text('reset-status'), 'The page is back to its 4 blocks. Undo reset brings the empty page'
    + ' back until you reload.');
  elements.get('undo-reset').dispatchEvent(new Event('action'));
  await setImmediate();
  await setImmediate();
  assert.equal(editor.section.blocks.length, 0);
  assert.equal(text('reset-status'), 'Reset undone: the page is empty again.');
});
