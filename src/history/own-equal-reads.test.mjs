// sameOwnData reads own data only, with built-ins taken at load: a replaced built-in or a polluted prototype never
// changes an answer, a getter never runs, each object is described once per call however often it is met, a hostile
// or revoked proxy equals nothing, and a value inside itself or nested past any real point is unequal, never a throw.
import assert from 'node:assert/strict';
import test from 'node:test';
import { sameOwnData } from './own-equal.js';

/** Runs `check` with `target[key]` replaced by `value`, and always puts the original back.
 * @param {any} target @param {PropertyKey} key @param {unknown} value @param {() => void} check */
function replaced(target, key, value, check) {
  const saved = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { value, configurable: true, writable: true });
  try { check(); } finally {
    if (saved) Object.defineProperty(target, key, saved);
    else delete target[key];
  }
  assert.deepEqual(Object.getOwnPropertyDescriptor(target, key), saved);
}

/** The valid pairs every check below must still answer as before. */
function asBefore() {
  const holes = [1, , 3];
  assert.equal(sameOwnData({ a: 1, b: [1, { c: 'x' }] }, { b: [1, { c: 'x' }], a: 1 }), true);
  assert.equal(sameOwnData({ a: 1 }, { a: 2 }), false);
  assert.equal(sameOwnData({ a: 1 }, { a: 1, b: 2 }), false);
  assert.equal(sameOwnData([1, 2], [1, 2]), true);
  assert.equal(sameOwnData([1, 2], [2, 1]), false);
  assert.equal(sameOwnData(holes, [1, , 3]), true);
  assert.equal(sameOwnData(holes, [1, undefined, 3]), false);
  assert.equal(sameOwnData(Object.assign(Object.create(null), { a: 1 }), { a: 1 }), true);
  assert.equal(sameOwnData([], {}), false);
  assert.equal(sameOwnData(new Date(0), new Date(1)), false);
  assert.equal(sameOwnData(NaN, NaN), false);
  assert.equal(sameOwnData('a', 'a'), true);
  assert.equal(sameOwnData(null, null), true);
  assert.equal(sameOwnData(null, {}), false);
  const fn = () => {};
  assert.equal(sameOwnData(fn, fn), false);
}

test('a built-in replaced after load changes no answer', () => {
  asBefore();
  replaced(Object, 'keys', () => [], asBefore);
  replaced(Array.prototype, 'every', () => true, asBefore);
  replaced(Reflect, 'ownKeys', () => [], asBefore);
  replaced(Reflect, 'getOwnPropertyDescriptor', () => undefined, asBefore);
  replaced(Object, 'getPrototypeOf', () => Object.prototype, asBefore);
  replaced(Object, 'hasOwn', () => true, asBefore);
  replaced(Array, 'isArray', () => false, asBefore);
  replaced(Number, 'isSafeInteger', () => true, asBefore);
  replaced(RegExp.prototype, 'test', () => true, asBefore);
  replaced(Map.prototype, 'get', () => undefined, asBefore);
  replaced(Map.prototype, 'set', () => { throw new Error('Map.prototype.set ran'); }, asBefore);
});

test('a polluted prototype supplies no key, item or iteration', () => {
  replaced(Array.prototype, Symbol.iterator, function* () {}, asBefore);
  replaced(Array.prototype, 1, 2, asBefore);
  replaced(Object.prototype, 'b', 2, () => {
    asBefore();
    assert.equal(sameOwnData({ a: 1 }, { a: 1, b: 2 }), false);
    // A list root reads only its own items below its own length: Object.prototype's keys are not its items.
    assert.equal(sameOwnData([], []), true);
  });
  replaced(Object.prototype, 'value', 1, () => {
    // Descriptors in the module carry no prototype, so Object.prototype's `value` never turns a getter into data.
    const getter = Object.defineProperty({}, 'a', /** @type {PropertyDescriptor} */
      ({ __proto__: null, get: () => 1, enumerable: true }));
    assert.equal(sameOwnData(getter, { a: 1 }), false);
    assert.equal(sameOwnData([getter], [{ a: 1 }]), false);
  });
});

test('a getter never runs, and each object is described once per call', () => {
  /** @type {Map<object, Map<PropertyKey, number>>} */ const reads = new Map();
  const count = (/** @type {object} */ target, /** @type {PropertyKey} */ key) => {
    const keys = reads.get(target) ?? new Map();
    reads.set(target, keys);
    keys.set(key, (keys.get(key) ?? 0) + 1);
  };
  const watched = (/** @type {object} */ target) => new Proxy(target, {
    getOwnPropertyDescriptor(t, key) { count(t, key); return Reflect.getOwnPropertyDescriptor(t, key); },
    ownKeys(t) { count(t, '[[ownKeys]]'); return Reflect.ownKeys(t); },
    getPrototypeOf(t) { count(t, '[[proto]]'); return Reflect.getPrototypeOf(t); },
    get() { return assert.fail('a get ran'); },
  });
  const shared = watched({ v: 1, w: [2, 3] }), list = watched([shared, shared]);
  const a = watched({ p: shared, q: shared, r: list }), b = watched({ p: shared, q: shared, r: list });
  for (const [x, y] of [[a, a], [a, b], [list, list], [shared, shared]]) {
    reads.clear();
    assert.equal(sameOwnData(x, y), true);
    for (const keys of reads.values()) for (const [key, times] of keys) assert.equal(times, 1, String(key));
  }
  let ran = 0;
  const getter = Object.defineProperty({}, 'a', { get: () => { ran += 1; return 1; }, enumerable: true });
  const hidden = Object.defineProperty({ a: 1 }, 'b', { get: () => { ran += 1; return 2; } });
  reads.clear();
  assert.equal(sameOwnData(watched(getter), watched(getter)), false);
  assert.equal(sameOwnData(getter, getter), false);
  assert.equal(sameOwnData(hidden, { a: 1 }), false);
  assert.equal(sameOwnData([getter], [getter]), false);
  assert.equal(ran, 0);
});

test('a hostile or revoked proxy, as root, item or list, equals nothing and throws nothing', () => {
  const revoked = () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    return proxy;
  };
  const fail = () => assert.fail('trap ran past a refusal');
  const throwing = new Proxy({}, { getPrototypeOf() { throw new Error('trap'); }, ownKeys: fail });
  const dead = revoked();
  assert.equal(sameOwnData(dead, dead), false);
  assert.equal(sameOwnData(throwing, throwing), false);
  assert.equal(sameOwnData({ a: dead }, { a: dead }), false);
  assert.equal(sameOwnData([dead], [dead]), false);
  // A list whose length is spoofed past any real one, or no number at all, equals nothing, even itself.
  const length = (/** @type {unknown} */ value) => new Proxy([], {
    getOwnPropertyDescriptor: (t, key) => key === 'length'
      ? { value, writable: true, enumerable: false, configurable: false } : Reflect.getOwnPropertyDescriptor(t, key),
  });
  for (const value of [2 ** 32 - 1, 65536, Infinity, -1, 1.5]) {
    const spoofed = length(value);
    assert.equal(sameOwnData(spoofed, spoofed), false, String(value));
    assert.equal(sameOwnData(spoofed, length(value)), false, String(value));
  }
  assert.equal(sameOwnData(length(0), []), true);
});

test('a value inside itself or nested past any real point is unequal, never a throw', () => {
  const loop = /** @type {Record<string, unknown>} */ ({ a: 1 });
  loop.self = loop;
  const other = /** @type {Record<string, unknown>} */ ({ a: 1 });
  other.self = other;
  assert.equal(sameOwnData(loop, loop), false);
  assert.equal(sameOwnData(loop, other), false);
  const ring = /** @type {unknown[]} */ ([]);
  ring.push(ring, ring);
  assert.equal(sameOwnData(ring, ring), false);
  /** @param {number} depth */
  const nested = (depth) => {
    let value = /** @type {unknown} */ ({ end: true });
    for (let i = 0; i < depth; i += 1) value = i % 2 ? { in: value } : [value];
    return value;
  };
  assert.equal(sameOwnData(nested(200), nested(200)), true);
  assert.equal(sameOwnData(nested(300), nested(300)), false);
  assert.equal(sameOwnData(nested(100_000), nested(100_000)), false);
  // A tree that shares one node at every level is compared once per pair and depth, not once per path.
  let shared = /** @type {unknown} */ ({ leaf: 1 });
  for (let i = 0; i < 200; i += 1) shared = { l: shared, r: shared };
  assert.equal(sameOwnData(shared, shared), true);
});
