// Step labels are read from each stack's own data: a hostile stack names no step, a spoofed length is never walked, and
// a count is never coerced. Caller code counts each run in `calls`, so a throw the module catches can never hide it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HISTORY_ROWS, labelOf as label, stepNames as names, titleOf } from './labels.js';

// Hostile stacks are the point here, so the checked signatures are widened.
/** @type {(stack: any) => string} */ const labelOf = label;
/** @type {(stack: any, n?: any) => string[]} */ const stepNames = names;

// Every getter, coercion or trap the caller wrote counts its run before throwing.
let calls = 0;
const fail = () => {
  calls++;
  throw new Error('caller code ran');
};
/** A test whose caller code must never run. @param {string} name @param {() => void} body */
const quiet = (name, body) => test(name, () => {
  calls = 0;
  body();
  assert.equal(calls, 0, 'caller code ran');
});
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** A list whose `length` read runs code. @param {unknown} [length] @returns {any} */
const spoofed = (length = { [Symbol.toPrimitive]: fail }) =>
  new Proxy([], { get: (target, key) => key === 'length' ? length : key === 'at' ? target.at : { label: 'ghost' } });

quiet('a hostile, revoked or length-spoofing stack names no step and never throws', () => {
  for (const stack of [revoked(), spoofed(), spoofed(3), spoofed(2 ** 32 - 1)]) {
    assert.equal(labelOf(stack), '');
    assert.deepEqual(stepNames(stack, 3), []);
  }
});

quiet('a count is a nonnegative safe integer or Infinity, never coerced, and own labels name steps as before', () => {
  const steps = [{ label: 'Moved a block' }, { label: '' }, Object.assign(Object.create(null), { label: 'Typed' })];
  assert.equal(labelOf(steps), 'Typed');
  assert.equal(labelOf([]), '');
  assert.deepEqual(stepNames(steps), ['Typed', 'Edit', 'Moved a block']);
  assert.deepEqual(stepNames(steps, 2), ['Typed', 'Edit']);
  assert.deepEqual(stepNames(steps, Infinity), ['Typed', 'Edit', 'Moved a block']);
  assert.equal(stepNames(Array.from({ length: 40 }, () => ({ label: 'x' }))).length, HISTORY_ROWS);
  assert.equal(titleOf('undo', 'Moved a block'), 'Undo Moved a block');
  assert.equal(titleOf('redo', ''), 'Redo');
  const stack = [{ label: 'a' }, { label: 'b' }, { label: 'c' }];
  for (const n of [{ valueOf: fail }, 1.5, -1, '2', NaN, null]) {
    assert.deepEqual(stepNames(stack, /** @type {any} */ (n)), []);
  }
  assert.deepEqual(stepNames(stack, 0), []);
  assert.deepEqual(stepNames(stack, 1), ['c']);
});
