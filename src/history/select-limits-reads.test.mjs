// One reader per call: built-ins taken at load, each key described once, functions refused before any trap, a
// read budget and depth cap past which nothing more is read, and refusals kept so a value met again runs no trap.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copySel, selFor } from './select.js';

/** @typedef {import('./select.js').Selection} Selection */

/** Hands a runtime value to the boundary as the declared type, as a hostile caller can.
 * @param {unknown} value @returns {Selection} */
const asSel = (value) => /** @type {Selection} */ (value);
/** @param {unknown} value @returns {{ before: Selection | null, after: Selection | null, text?: boolean }} */
const asEntry = (value) => /** @type {{ before: Selection | null, after: Selection | null }} */ (value);

test('text is tested by truth alone: no coercion of an object, and an explicit null is no text', () => {
  const boom = () => { throw new Error('coerced'); };
  const sel = { section: 's', ids: ['a'] };
  const loud = { [Symbol.toPrimitive]: boom, valueOf: boom, toString: boom };
  assert.equal(selFor('undo', asEntry({ text: loud, before: sel, after: null })), undefined);
  assert.deepEqual(selFor('undo', asEntry({ text: null, before: sel, after: null })), sel);
  assert.equal(copySel(asSel({ section: null, ids: ['a'] })), null);
  assert.equal(copySel(asSel({ section: 's', ids: null })), null);
});
