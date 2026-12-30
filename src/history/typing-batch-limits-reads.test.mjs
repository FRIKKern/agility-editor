// One reader per call: built-ins taken at load, each key described once, a record's keys charged before any is
// described, refusals kept so a value met again runs no trap, and a read budget and depth cap past which nothing
// more is read. Defaults stand in for undefined only, and what main accepted reads the same.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack, PERSON } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';

/** @typedef {import('./typing-batch.js').Options} Options */
/** @typedef {import('./typing-batch.js').TypingEdit} TypingEdit */
/** @typedef {{ title: string }} Doc */

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });
/** @param {unknown} value @returns {Options} */
const asOptions = (value) => /** @type {Options} */ (value);
/** @param {unknown} value @returns {TypingEdit} */
const asEdit = (value) => /** @type {TypingEdit} */ (value);
const DOC = { title: 'Draft' };

test('getters are refused unrun: in options, a stack method, an edit and an apply result', () => {
  let runs = 0;
  const getter = () => { runs++; return 'x'; };
  const stack = createStack({ apply });
  const options = Object.defineProperty({ apply, stack }, 'maxChars', { get: getter, enumerable: true });
  assert.throws(() => createTypingBatcher(options), /plain data/);
  const hostile = Object.defineProperty({ ...stack }, 'begin', { get: getter, enumerable: true });
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: hostile })), /apply function and a history/);
  const typing = createTypingBatcher({ apply, stack });
  const edit = Object.defineProperty({ ...EDIT }, 'actor', { get: getter, enumerable: true });
  assert.throws(() => typing.update(DOC, edit, 0), /plain data/);
  const rich = createTypingBatcher({ stack: createStack({ apply }),
    apply: () => /** @type {{ section: unknown, inverse: unknown }} */ (
      Object.defineProperty({ inverse: null }, 'section', { get: getter }))});
  assert.throws(() => rich.update(DOC, EDIT, 0),
    (error) => error instanceof TypeError && /readable/.test(error.message));
  assert.equal(runs, 0);
});

test('defaults stand in for undefined only, never for an explicit null', () => {
  const stack = createStack({ apply });
  const typing = createTypingBatcher(asOptions({ apply, stack, windowMs: undefined, maxChars: undefined,
    splitOnNewline: undefined }));
  typing.update(DOC, { ...EDIT, actor: undefined }, 0);
  assert.equal(/** @type {{ actor: string }} */ (typing.flush()).actor, PERSON);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, windowMs: null })), RangeError);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, maxChars: null })), RangeError);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack, splitOnNewline: null })), TypeError);
  assert.throws(() => typing.update(DOC, asEdit({ ...EDIT, actor: null }), 0), /names its section/);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: { ...stack, commit: null } })), /history stack/);
});
