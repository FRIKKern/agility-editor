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
/** @param {unknown} value @returns {Options} */
const asOptions = (value) => /** @type {Options} */ (value);
/** @param {unknown} value @returns {Result} */
const asResult = (value) => /** @type {Result} */ (value);

/** A proxy over `target` that logs each trap by name and key. @param {object} target */
function counted(target) {
  /** @type {string[]} */ const log = [];
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { log.push('ownKeys'); return Reflect.ownKeys(t); },
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
  });
  return { proxy, log };
}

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

test('an unreadable apply result leaves the open burst, the history and the clock as they were', () => {
  const stack = createStack({ apply });
  let fail = false;
  const typing = createTypingBatcher({ stack, apply: (section, op) => fail
    ? asResult(Object.defineProperty({ inverse: null }, 'section', { get: () => ({ title: 'EVIL' }) }))
    : apply(section, op) });
  typing.update(DOC, EDIT, 0);
  fail = true;
  const other = { ...EDIT, field: 'body', before: 'Body', after: 'Body\n' };
  assert.throws(() => typing.update({ title: 'Draft a' }, other, 10), /readable/);
  assert.equal(stack.steps().length, 0);
  fail = false;
  typing.update({ title: 'Draft a' }, { ...EDIT, before: 'Draft a', after: 'Draft ab' }, 5);
  assert.equal(/** @type {{ label: string }} */ (typing.flush()).label, 'Typed');
  assert.equal(stack.steps().length, 1);
});

test('a list is refused as a stack before any key of it is listed or described', () => {
  const stack = createStack({ apply });
  const list = Object.assign([], { isOpen: stack.isOpen, begin: stack.begin, record: stack.record,
    commit: stack.commit });
  const seen = counted(list);
  assert.throws(() => createTypingBatcher(asOptions({ apply, stack: seen.proxy })), /history stack/);
  assert.deepEqual(seen.log, []);
});

test('a list is refused as an apply result before any key of it is described, and nothing is recorded', () => {
  const stack = createStack({ apply });
  const seen = counted(Object.assign([], { section: { title: 'list' } }));
  const typing = createTypingBatcher({ stack, apply: () => asResult(seen.proxy) });
  assert.throws(() => typing.update(DOC, EDIT, 0),
    (error) => error instanceof TypeError && /readable/.test(error.message));
  assert.deepEqual(seen.log, []);
  assert.equal(typing.flush(), null);
  assert.equal(stack.steps().length, 0);
});
