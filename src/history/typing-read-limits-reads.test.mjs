// The reader typing-batch.js reads through, on its own: it stops past STEPS or DEPTH before the read it would pay
// for, keeps a refusal so a value met again runs no trap, hands out records with no prototype, and keeps its stop
// token private to each call, so no marker a caller could forge is exported.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createStack } from './stack.js';
import { createTypingBatcher } from './typing-batch.js';
import * as readModule from './typing-read.js';
import { DEPTH, STEPS, withReader } from './typing-read.js';

const EDIT = { sectionId: 's1', blockId: 'b1', field: 'title', before: 'Draft', after: 'Draft a' };
/** @type {import('./stack.js').Apply} */
const apply = (section, op) => ({ section: { ...section, title: op.after }, inverse: { ...op } });
const DOC = { title: 'Draft' };
/** @param {unknown} value @returns {import('./typing-batch.js').Options} */
const asOptions = (value) => /** @type {import('./typing-batch.js').Options} */ (value);
/** @param {unknown} value @returns {import('./typing-batch.js').TypingEdit} */
const asEdit = (value) => /** @type {import('./typing-batch.js').TypingEdit} */ (value);

/** A proxy over `target` that counts each trap by name and key, in order. @param {object} target
 * @param {(keys: (string | symbol)[]) => (string | symbol)[]} [order] */
function counted(target, order = (keys) => keys) {
  /** @type {string[]} */ const log = [];
  const proxy = new Proxy(target, {
    getOwnPropertyDescriptor(t, key) {
      log.push(`describe:${String(key)}`);
      return Reflect.getOwnPropertyDescriptor(t, key);
    },
    ownKeys(t) { log.push('ownKeys'); return order(Reflect.ownKeys(t)); },
    get(t, key, r) { log.push(`get:${String(key)}`); return Reflect.get(t, key, r); },
    has(t, key) { log.push(`has:${String(key)}`); return Reflect.has(t, key); },
    getPrototypeOf(t) { log.push('getPrototypeOf'); return Reflect.getPrototypeOf(t); },
  });
  return { proxy, log };
}

test('the reader stops past STEPS or DEPTH before the read, a primitive and a memo hit too', () => {
  const traps = counted({ a: 1 });
  const spent = Symbol('spent');
  assert.equal(withReader((read) => read.record(traps.proxy, DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.own(traps.proxy, 'a', DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.record(5, DEPTH + 1), spent), spent);
  assert.equal(withReader((read) => read.own(5, 'a', DEPTH + 1), spent), spent);
  assert.deepEqual(traps.log, []);
  assert.equal(withReader((read) => {
    read.record(traps.proxy, 0);
    for (let i = 0; i < STEPS; i++) read.record(traps.proxy, 0);
    return 'ran';
  }, spent), spent);
  assert.equal(traps.log.filter((entry) => entry === 'ownKeys').length, 1);
  assert.equal(withReader((read) => read.record(traps.proxy, DEPTH - 1)?.a, spent), 1);
});

test('a refusal is kept, never left visiting, and asked before any live check', () => {
  const bad = counted(Object.defineProperty({}, 'x', { get() { return 1; }, enumerable: true }));
  const out = withReader((read) => [read.record(bad.proxy, 0), read.record(bad.proxy, 0), read.record(bad.proxy, 0)],
    null);
  assert.deepEqual(out, [null, null, null]);
  assert.deepEqual(bad.log, ['getPrototypeOf', 'ownKeys', 'describe:x']);
  const { proxy, revoke } = Proxy.revocable({}, {});
  revoke();
  assert.deepEqual(withReader((read) => [read.record(proxy, 0), read.record(proxy, 0)], null), [null, null]);
  const copy = withReader((read) => read.record({ a: 1 }, 0), null);
  assert.equal(Object.getPrototypeOf(copy), null);
  const got = withReader((read) => read.own({ a: 1 }, 'a', 0), null);
  assert.equal(Object.getPrototypeOf(got), null);
  assert.deepEqual({ ...got }, { ok: true, value: 1 });
});

test('the stop token is private to each call and no marker is exported', () => {
  assert.deepEqual(Object.keys(readModule).sort(), ['DEPTH', 'STEPS', 'withReader']);
  const thrown = Object.create(null);
  assert.throws(() => withReader(() => { throw thrown; }, 'spent'), (error) => error === thrown);
  const typing = createTypingBatcher({ stack: createStack({ apply }), apply: () => { throw thrown; } });
  assert.throws(() => typing.update(DOC, EDIT, 0), (error) => error === thrown);
});

test('a record with more keys than the budget is refused before any key is described', () => {
  /** @type {string[]} */ const keys = [];
  for (let i = 0; i < STEPS; i++) keys.push(`k${i}`);
  let describes = 0;
  const wide = new Proxy({}, { ownKeys: () => keys, getOwnPropertyDescriptor() { describes++; return undefined; } });
  assert.throws(() => createTypingBatcher(asOptions(wide)), /plain data/);
  const typing = createTypingBatcher({ apply, stack: createStack({ apply }) });
  assert.throws(() => typing.update(DOC, asEdit(wide), 0), /plain data/);
  assert.equal(describes, 0);
});

test('a key read by own sits a level below its value, and costs one step, a memo hit too', () => {
  const traps = counted({ a: 1 });
  const spent = Symbol('spent');
  assert.equal(withReader((read) => read.own(traps.proxy, 'a', DEPTH), spent), spent);
  assert.deepEqual(traps.log, []);
  assert.equal(withReader((read) => read.own(traps.proxy, 'a', DEPTH - 1).value, spent), 1);
  const value = { a: 1 };
  // The record spends 4: itself, its key list, its one key charged, and that key described.
  const reads = (/** @type {number} */ count) => withReader((read) => {
    read.record(value, 0);
    for (let i = 0; i < count; i++) if (!read.own(value, 'a', 0).ok) return 'refused';
    return 'ran';
  }, spent);
  assert.equal(reads(STEPS - 4), 'ran');
  assert.equal(reads(STEPS - 3), spent);
  assert.equal(withReader((read) => read.own(value, 'a', 0).value, spent), 1);
});

