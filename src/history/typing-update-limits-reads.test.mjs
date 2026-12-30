// A failed update moves neither the history nor the clock: the apply result is read, and refused, before either
// changes, a call past the read budget included. Lists are refused as a stack and as an apply result before any key
// of them is listed or described.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';
import { STEPS } from './typing-read.js';

/** @typedef {import('./typing-batch.js').Options} Options */
/** @typedef {{ section: unknown, inverse: unknown }} Result */

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });
const DOC = { title: 'Draft' };

test('an update that runs past the budget at its apply result commits no step and keeps the clock', () => {
  // The edit's record spends 2 + 2 * keys steps; at 49999 keys that is all of STEPS, so the result's read stops.
  const keys = (STEPS - 2) / 2, edit = { ...EDIT, after: 'Draft\n' };
  for (let i = Object.keys(edit).length; i < keys; i++) Reflect.set(edit, `k${i}`, i);
  const stack = createStack({ apply });
  const typing = createTypingBatcher({ apply, stack });
  assert.throws(() => typing.update(DOC, edit, 100), (error) => error instanceof TypeError);
  assert.equal(stack.steps().length, 0);
  assert.equal(typing.flush(), null);
  assert.equal(typing.update(DOC, EDIT, 0).title, 'Draft a');
});
