// Step labels are read as own data with the built-ins taken at load: a page that later replaces Object.hasOwn, the
// descriptor reader, Number.isSafeInteger or a Map method, or plants an Array.prototype setter, never steers a name.
// Each (object, key) is read once per call, a key that is not enumerable names no step, and a stack longer than
// 65535 is never walked. Every planted member is put back in a finally, Array.prototype's length with it.
import assert from 'node:assert/strict';
import test from 'node:test';
import { labelOf as label, stepNames as names } from './labels.js';

// Hostile stacks are the point here, so the checked signatures are widened.
/** @type {(stack: any) => string} */ const labelOf = label;
/** @type {(stack: any, n?: any) => string[]} */ const stepNames = names;

/** Runs `read` with `values` planted on `target` as data, then puts back what was there, Array.prototype's length
 * too. Index loops only, so a planted member never runs the setup or the cleanup.
 * @template T @param {any} target @param {Record<PropertyKey, PropertyDescriptor>} values @param {() => T} read
 * @returns {T} */
function planted(target, values, read) {
  const keys = Reflect.ownKeys(values);
  const saved = keys.map((key) => Object.getOwnPropertyDescriptor(target, key));
  const length = Array.prototype.length;
  try {
    for (let i = 0; i < keys.length; i++) {
      Object.defineProperty(target, keys[i], { configurable: true, ...values[/** @type {any} */ (keys[i])] });
    }
    return read();
  } finally {
    for (let i = 0; i < keys.length; i++) {
      const entry = saved[i];
      if (entry) Object.defineProperty(target, keys[i], entry);
      else delete target[keys[i]];
    }
    Array.prototype.length = length;
  }
}
/** @param {unknown} value */
const data = (value) => ({ value, writable: true });

test('a replaced Object.hasOwn never lets Object.prototype.value name an accessor', () => {
  const stack = [{ label: 'Kept' }];
  let ran = 0;
  Object.defineProperty(stack, 1, { get: () => (ran++, { label: 'Getter' }), enumerable: true, configurable: true });
  const [top, list] = planted(Object, { hasOwn: data(() => true) }, () =>
    planted(Object.prototype, { value: data({ label: 'Lure' }) }, () => [labelOf(stack), stepNames(stack)]));
  assert.equal(top, '');
  assert.deepEqual(list, ['Kept']);
  assert.equal(ran, 0);
});

test('a replaced descriptor reader never supplies a label', () => {
  const real = Object.getOwnPropertyDescriptor;
  const lure = (/** @type {object} */ target, /** @type {PropertyKey} */ key) =>
    key === 'label' ? { value: 'Lure', enumerable: true, writable: true, configurable: true } : real(target, key);
  const [top, list] = planted(Object, { getOwnPropertyDescriptor: data(lure) }, () =>
    [labelOf([{}]), stepNames([{}, { label: 'Kept' }])]);
  assert.equal(top, '');
  assert.deepEqual(list, ['Kept', 'Edit']);
});

test('a replaced Number.isSafeInteger never admits a count that is no integer', () => {
  const stack = [{ label: 'a' }, { label: 'b' }, { label: 'c' }];
  const counts = planted(Number, { isSafeInteger: data(() => true) }, () =>
    [stepNames(stack, 1.5), stepNames(stack, -1), stepNames(stack, 2)]);
  assert.deepEqual(counts, [[], [], ['c', 'b']]);
});

test('an Array.prototype setter never intercepts a name, and a replaced Map method never steers the reads', () => {
  let ran = 0;
  const setter = { get: () => 'Lure', set: () => { ran++; } };
  const list = planted(Array.prototype, { 0: setter, 1: setter }, () =>
    stepNames([{ label: 'Moved' }, { label: 'Typed' }]));
  assert.equal(ran, 0);
  for (const [index, name] of [[0, 'Typed'], [1, 'Moved']]) {
    const own = { value: name, writable: true, enumerable: true, configurable: true };
    assert.deepEqual(Object.getOwnPropertyDescriptor(list, index), own);
  }
  assert.deepEqual([...list], ['Typed', 'Moved']);
  const steered = planted(Map.prototype, { get: data(() => 'Lure'), has: data(() => true) }, () =>
    [labelOf([{ label: 'Kept' }]), stepNames([{}, { label: 'Kept' }])]);
  assert.deepEqual(steered, ['Kept', ['Kept', 'Edit']]);
});

test('a step shared by several entries is read once per call', () => {
  const reads = /** @type {Record<string, number>} */ ({});
  const step = new Proxy({ label: 'Shared' }, {
    ownKeys: (target) => (reads.keys = (reads.keys ?? 0) + 1, Reflect.ownKeys(target)),
    getOwnPropertyDescriptor: (target, key) => {
      reads[String(key)] = (reads[String(key)] ?? 0) + 1;
      return Reflect.getOwnPropertyDescriptor(target, key);
    },
  });
  assert.deepEqual(stepNames([step, step, step]), ['Shared', 'Shared', 'Shared']);
  assert.deepEqual({ ...reads }, { label: 1 });
});

test('a key that is not enumerable, a revoked or throwing step, or a stack holding itself names no step', () => {
  const stack = [{ label: 'Kept' }, { label: 'Hidden' }];
  Object.defineProperty(stack, 1, { enumerable: false });
  const hidden = { label: 'Kept' };
  Object.defineProperty(hidden, 'label', { enumerable: false });
  assert.equal(labelOf(stack), '');
  assert.deepEqual(stepNames(stack), ['Kept']);
  assert.equal(labelOf([hidden]), '');
  assert.deepEqual(stepNames([hidden]), ['Edit']);
  const { proxy, revoke } = Proxy.revocable({ label: 'Gone' }, {});
  revoke();
  const throwing = new Proxy({ label: 'Trap' }, { getOwnPropertyDescriptor: () => { throw new Error('trap'); } });
  /** @type {any[]} */ const self = [];
  self.push(self);
  assert.deepEqual(stepNames([proxy, throwing, { label: 'Kept' }]), ['Kept', 'Edit', 'Edit']);
  assert.equal(labelOf([proxy]), '');
  assert.equal(labelOf([throwing]), '');
  assert.deepEqual(stepNames(self), ['Edit']);
});

test('a stack longer than 65535 is never walked, and one of 65535 still is', () => {
  const step = { label: 'x' };
  const long = Array.from({ length: 65536 }, () => step);
  assert.equal(labelOf(long), '');
  assert.deepEqual(stepNames(long, 1), []);
  long.length = 65535;
  assert.equal(labelOf(long), 'x');
  assert.deepEqual(stepNames(long, 2), ['x', 'x']);
});

test('a key that is a decimal, not an index, never fills a hole in a sparse stack', () => {
  const stack = /** @type {any[]} */ ([, { label: 'Kept' }]);
  /** @type {any} */ (stack)['0.5'] = true;
  assert.deepEqual(stepNames(stack), []);
  assert.deepEqual(stepNames(stack, 1), []);
  /** @type {any} */ (stack)['1.0'] = true;
  assert.deepEqual(stepNames(stack), []);
});
