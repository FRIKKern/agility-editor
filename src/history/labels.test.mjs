// Step labels are read from each stack's own data: Object.prototype, Array.prototype, a hole, a getter or a proxy trap
// never names a step, a spoofed length is never walked, and a label or a count is never coerced.
import assert from 'node:assert/strict';
import test from 'node:test';
import { HISTORY_ROWS, labelOf as label, stepNames as names, titleOf } from './labels.js';

// Hostile stacks are the point here, so the checked signatures are widened.
/** @type {(stack: any) => string} */ const labelOf = label;
/** @type {(stack: any, n?: any) => string[]} */ const stepNames = names;

/** Runs `check` with `target[key]` set to `value` (Object.prototype unless named), and always removes it again,
 * with Array.prototype's length. @param {Record<string, unknown>} values @param {() => void} check
 * @param {object} [target] */
function polluted(values, check, target = Object.prototype) {
  const length = Array.isArray(target) ? target.length : undefined;
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(target, key, { value, configurable: true, writable: true });
  }
  try { check(); } finally {
    for (const key of Object.keys(values)) delete (/** @type {any} */ (target))[key];
    if (length !== undefined) (/** @type {any[]} */ (target)).length = length;
  }
  for (const key of Object.keys(values)) assert.equal(Object.hasOwn(target, key), false);
  if (length !== undefined) assert.equal((/** @type {any[]} */ (target)).length, length);
}

const fail = () => assert.fail('caller code ran');
/** @returns {any} */
const revoked = () => {
  const { proxy, revoke } = Proxy.revocable([], {});
  revoke();
  return proxy;
};
/** A list whose `length` read runs code. @param {unknown} [length] @returns {any} */
const spoofed = (length = { [Symbol.toPrimitive]: fail }) =>
  new Proxy([], { get: (target, key) => key === 'length' ? length : key === 'at' ? target.at : { label: 'ghost' } });

test('an inherited label never names a step that has none', () => polluted({ label: 'Lure' }, () => {
  assert.equal(labelOf([{}]), '');
  assert.deepEqual(stepNames([{}, { label: 'Kept' }]), ['Kept', 'Edit']);
}));

test('Array.prototype never fills a hole in the stack', () => polluted({ 0: { label: 'Lure' } }, () => {
  assert.equal(labelOf([,]), '');
  assert.deepEqual(stepNames([, { label: 'Kept' }]), ['Kept']);
}, Array.prototype));

test('a getter on a step or a label that is no string never runs and names nothing', () => {
  const getter = { get label() { return fail(); } };
  const coerced = { label: { toString: fail } };
  for (const step of [getter, coerced, { label: 7 }]) {
    assert.equal(labelOf([step]), '');
    assert.equal(titleOf('undo', labelOf([step])), 'Undo');
    assert.deepEqual(stepNames([step]), ['Edit']);
  }
  assert.equal(titleOf('redo', /** @type {any} */ ({ toString: fail })), 'Redo');
  assert.equal(titleOf('undo', /** @type {any} */ (Symbol('label'))), 'Undo');
});

test('a hostile, revoked or length-spoofing stack names no step and never throws', () => {
  for (const stack of [revoked(), spoofed(), spoofed(3), spoofed(2 ** 32 - 1)]) {
    assert.equal(labelOf(stack), '');
    assert.deepEqual(stepNames(stack, 3), []);
  }
});

test('a count is a nonnegative safe integer or Infinity, never coerced, and own labels name steps as before', () => {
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
